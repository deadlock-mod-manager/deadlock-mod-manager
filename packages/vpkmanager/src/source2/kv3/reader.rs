// SPDX-FileCopyrightText: 2026 esoc
// SPDX-FileCopyrightText: 2015 ValveResourceFormat Contributors
// SPDX-License-Identifier: MIT

//! Binary KV3 reader, ported from `ValveResourceFormat`'s `BinaryKV3` (MIT).
//!
//! Handles versions 1..=5. Real Deadlock files (e.g. `.vsndevts_c`) are v5 with
//! LZ4-compressed buffers; our own encoder emits v4 uncompressed. Both paths are
//! exercised by the round-trip test.
//!
//! The semantic [`Value`](super::Value) tree widens numeric values, while the
//! parallel [`Encoding`](super::Encoding) tree retains flags, numeric widths,
//! and typed-array structure for callers that need an engine-faithful rebuild.
//!
//! One simplification vs the reference, not reached by soundevents data:
//! - Binary blobs (`countBlocks > 0`) decode for v5 and for uncompressed v4
//!   (our own writer's output); other blob-bearing combinations are rejected.

// The KV3 wire format reinterprets the same bytes as signed/unsigned of various
// widths; these casts are the intended bit-for-bit reinterpretations.
#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_possible_wrap,
    clippy::cast_sign_loss
)]

use super::EncodingStats;
use super::node;
use super::types::{Encoding, EncodingChildren, Value};
use crate::source2::error::DecodeError;

/// Legacy pre-versioned VKV3 magic (0x03 'V' 'K' 'V'). Unsupported.
const MAGIC_LEGACY: u32 = 0x0356_4B56;
/// High 24 bits shared by all versioned magics: 'V' 'K' '3' little-endian with
/// the version in the low byte (`05 33 56 4B` = v5).
const MAGIC_BASE: u32 = 0x4B56_3300;
const TRAILER: u32 = 0xFFEE_DD00;
const LZ4_FRAME_SIZE: u16 = 16384;
const MAX_NESTING_DEPTH: usize = 64;
const MAX_INITIAL_CAPACITY: usize = 4096;
const MAX_DECODED_VALUES: usize = 16_000_000;

/// Decode a binary KV3 DATA payload into a [`Value`] tree.
pub(super) fn decode(data: &[u8]) -> Result<Value, DecodeError> {
    decode_with(data, true, |ctx| {
        ctx.consume_value_budget(1)?;
        let (root_type, _) = read_type(ctx)?;
        read_value_only(ctx, root_type, 0)
    })
}

/// Decode a binary KV3 DATA payload into a [`Value`] tree without decompressing
/// `BINARY_BLOB` payloads (emitting empty `Value::Binary` entries instead).
pub(super) fn decode_without_blobs(data: &[u8]) -> Result<Value, DecodeError> {
    decode_with(data, false, |ctx| {
        ctx.consume_value_budget(1)?;
        let (root_type, _) = read_type(ctx)?;
        read_value_only(ctx, root_type, 0)
    })
}

pub(super) fn decode_preserving(data: &[u8]) -> Result<(Value, Encoding), DecodeError> {
    decode_with(data, true, |ctx| {
        ctx.consume_value_budget(1)?;
        let (root_type, root_flag) = read_type(ctx)?;
        read_value(ctx, root_type, root_flag, 0)
    })
}

pub(super) fn encoding_stats(data: &[u8]) -> Result<EncodingStats, DecodeError> {
    decode_with(data, false, |ctx| {
        let (root_type, _) = read_type(ctx)?;
        walk_value_stats(ctx, root_type, 0)?;
        Ok(ctx.stats)
    })
}

#[allow(clippy::too_many_lines)]
fn decode_with<T>(
    data: &[u8],
    load_blobs: bool,
    visit: impl FnOnce(&mut Ctx<'_>) -> Result<T, DecodeError>,
) -> Result<T, DecodeError> {
    let mut h = Cursor::new(data);
    let magic = h.u32()?;
    if magic == MAGIC_LEGACY {
        return Err(DecodeError::UnsupportedKv3(magic));
    }
    let version = magic & 0xFF;
    if magic & 0xFFFF_FF00 != MAGIC_BASE || !(1..=5).contains(&version) {
        return Err(DecodeError::UnsupportedKv3(magic));
    }

    let _format_guid = h.bytes(16)?;
    let compression = h.u32()?;

    // Header counts. Field presence is version-gated exactly as in VRF.
    let (mut count_b1, mut count_b4, mut count_b8);
    let mut count_types = 0i64;
    let mut count_blocks = 0i64;
    // Binary-blob section sizing (model `ANIM` blocks ship blobs; soundevents
    // does not). `frame` doubles as the LZ4 frame size that chunks the blobs.
    let mut frame = 0u16;
    let mut size_blobs = 0i64;
    let mut size_block_compressed = 0i64;
    let size_unc_total: i64;
    let size_comp_total: i64;

    if version == 1 {
        count_b1 = h.i32()?;
        count_b4 = h.i32()?;
        count_b8 = h.i32()?;
        size_unc_total = h.i32()?;
        size_comp_total = (data.len() - h.pos) as i64;
    } else {
        let _dict = h.u16()?;
        frame = h.u16()?;
        if compression == 1 && frame != LZ4_FRAME_SIZE {
            return Err(DecodeError::Kv3("unexpected LZ4 frame size"));
        }
        count_b1 = h.i32()?;
        count_b4 = h.i32()?;
        count_b8 = h.i32()?;
        count_types = h.i32()?;
        let _count_objects = h.u16()?;
        let _count_arrays = h.u16()?;
        size_unc_total = h.i32()?;
        size_comp_total = h.i32()?;
        count_blocks = h.i32()?;
        size_blobs = h.i32()?;
    }

    let mut count_b2 = 0i64;
    if version >= 4 {
        count_b2 = h.i32()?;
        size_block_compressed = h.i32()?;
    }

    // v5 splits everything into two buffers: an auxiliary buffer (strings +
    // primitive arrays) and a main buffer (object lengths, scalars, types).
    let mut size_unc_buf2 = 0i64;
    let mut size_comp_buf2 = 0i64;
    let mut aux_counts = SubCounts::default();
    let mut main_obj_count = 0i64;
    let (size_unc_buf1, size_comp_buf1);

    if version >= 5 {
        size_unc_buf1 = h.i32()?;
        size_comp_buf1 = h.i32()?;
        size_unc_buf2 = h.i32()?;
        size_comp_buf2 = h.i32()?;
        // The header's first count block describes the auxiliary buffer in v5.
        aux_counts = SubCounts {
            b1: count_b1,
            b2: count_b2,
            b4: count_b4,
            b8: count_b8,
        };
        let main_b1 = h.i32()?;
        let main_b2 = h.i32()?;
        let main_b4 = h.i32()?;
        let main_b8 = h.i32()?;
        let _unk13 = h.i32()?;
        main_obj_count = h.i32()?;
        let _count_arrays2 = h.i32()?;
        let _unk16 = h.i32()?;
        // After the header, count_b* now mean the main buffer's counts.
        count_b1 = main_b1;
        count_b2 = main_b2;
        count_b4 = main_b4;
        count_b8 = main_b8;
    } else {
        size_unc_buf1 = size_unc_total;
        size_comp_buf1 = size_comp_total;
    }

    // Binary blobs ship in v5 (model `ANIM` / `.vnmclip_c`) and in v4 (the
    // uncompressed `.vpost_c`, and morphic's own re-encoded clips / materials
    // carrying dynamic expressions). v1-v3 blobs are unsupported; the unified
    // `read_blobs` path below handles both v4 and v5.
    if count_blocks > 0 && version < 4 {
        return Err(DecodeError::Kv3("binary blobs require KV3 v4+"));
    }

    // Decompress the buffers off the stream, in order.
    let buf1 = read_buffer(&mut h, compression, size_unc_buf1, size_comp_buf1)?;
    let buf2 = if version >= 5 {
        read_buffer(&mut h, compression, size_unc_buf2, size_comp_buf2)?
    } else {
        Vec::new()
    };

    // Carve the sub-buffers out of the decompressed bytes.
    let mut ctx = if version >= 5 {
        let (aux, strings) = layout_aux_v5(&buf1, &aux_counts)?;
        let main = SubCounts {
            b1: count_b1,
            b2: count_b2,
            b4: count_b4,
            b8: count_b8,
        };
        let (main_buffers, object_lengths, types, after_types) =
            layout_main_v5(&buf2, &main, main_obj_count, count_types, count_blocks)?;
        // The blob region (per-blob lengths + trailer + frame table) sits at the
        // buf2 tail after the type stream; the compressed frames follow buf2 in
        // the stream. `h` is positioned right after buf2.
        let (blobs, blob_count) = if count_blocks > 0 {
            if load_blobs {
                let blobs = read_blobs(
                    &mut h,
                    &buf2,
                    after_types,
                    compression,
                    usize::from(frame),
                    count_blocks,
                    size_blobs,
                    size_block_compressed,
                )?;
                let count = blobs.len();
                (blobs, count)
            } else {
                let (lengths, _) =
                    read_blob_lengths(&buf2, after_types, count_blocks, size_blobs)?;
                (Vec::new(), lengths.len())
            }
        } else {
            (Vec::new(), 0)
        };
        Ctx {
            version,
            stats: EncodingStats {
                version,
                ..EncodingStats::default()
            },
            strings,
            types: Cursor::new(types),
            object_lengths: Cursor::new(object_lengths),
            main: main_buffers,
            aux,
            blobs,
            blob_count,
            next_blob: 0,
            decoded_values: 0,
        }
    } else {
        // v1/v4: a single buffer. Binary blobs (v4 `.vpost_c`, and morphic's own
        // re-encoded `.vnmclip_c`) sit after the type stream as a length table +
        // trailer, with the blob bytes following the buffer in the stream -- the
        // same shape `read_blobs` reads for v5.
        let (mut ctx, after_types) = layout_single(
            &buf1,
            version,
            count_b1,
            count_b2,
            count_b4,
            count_b8,
            count_types,
            size_unc_total,
            count_blocks,
        )?;
        if count_blocks > 0 {
            if load_blobs {
                ctx.blobs = read_blobs(
                    &mut h,
                    &buf1,
                    after_types,
                    compression,
                    usize::from(frame),
                    count_blocks,
                    size_blobs,
                    size_block_compressed,
                )?;
                ctx.blob_count = ctx.blobs.len();
            } else {
                let (lengths, _) =
                    read_blob_lengths(&buf1, after_types, count_blocks, size_blobs)?;
                ctx.blob_count = lengths.len();
            }
        }
        ctx
    };

    visit(&mut ctx)
}

#[derive(Default, Clone, Copy)]
struct SubCounts {
    b1: i64,
    b2: i64,
    b4: i64,
    b8: i64,
}

/// Four typed sub-buffers (1/2/4/8-byte lanes) the value tree pulls from.
struct Buffers<'a> {
    b1: Cursor<'a>,
    b2: Cursor<'a>,
    b4: Cursor<'a>,
    b8: Cursor<'a>,
}

struct Ctx<'a> {
    version: u32,
    stats: EncodingStats,
    strings: Vec<String>,
    types: Cursor<'a>,
    /// v5 only: per-OBJECT member counts. Empty for v<5 (counts come from b4).
    object_lengths: Cursor<'a>,
    main: Buffers<'a>,
    aux: Buffers<'a>,
    /// Decoded binary blobs in document order; each `BINARY_BLOB` node consumes
    /// the next. Empty unless the payload carries a blob section (model `ANIM`).
    blobs: Vec<Vec<u8>>,
    blob_count: usize,
    next_blob: usize,
    decoded_values: usize,
}

impl Ctx<'_> {
    fn consume_value_budget(&mut self, count: usize) -> Result<(), DecodeError> {
        self.decoded_values = self
            .decoded_values
            .checked_add(count)
            .filter(|&total| total <= MAX_DECODED_VALUES)
            .ok_or(DecodeError::Kv3("decoded value limit exceeded"))?;
        Ok(())
    }
}

fn check_depth(depth: usize) -> Result<usize, DecodeError> {
    if depth >= MAX_NESTING_DEPTH {
        return Err(DecodeError::Kv3("nesting depth exceeded"));
    }
    Ok(depth + 1)
}

fn is_zero_payload_node(datatype: u8) -> bool {
    use node::*;
    matches!(
        datatype,
        NULL | BOOLEAN_TRUE
            | BOOLEAN_FALSE
            | INT64_ZERO
            | INT64_ONE
            | DOUBLE_ZERO
            | DOUBLE_ONE
            | UINT32_ZERO
            | UINT32_ONE
    )
}

fn read_buffer(
    h: &mut Cursor,
    compression: u32,
    size_unc: i64,
    size_comp: i64,
) -> Result<Vec<u8>, DecodeError> {
    let unc = usize::try_from(size_unc).map_err(|_| DecodeError::Kv3("negative buffer size"))?;
    match compression {
        0 => {
            let raw = h.bytes(unc)?;
            Ok(raw.to_vec())
        }
        1 => {
            let comp =
                usize::try_from(size_comp).map_err(|_| DecodeError::Kv3("negative comp size"))?;
            let input = h.bytes(comp)?;
            let mut out = vec![0u8; unc];
            let n = lz4_flex::block::decompress_into(input, &mut out)
                .map_err(|e| DecodeError::Kv3Lz4(e.to_string()))?;
            if n != unc {
                return Err(DecodeError::Kv3Lz4(format!(
                    "expected {unc} bytes, got {n}"
                )));
            }
            Ok(out)
        }
        2 => {
            let comp =
                usize::try_from(size_comp).map_err(|_| DecodeError::Kv3("negative comp size"))?;
            let input = h.bytes(comp)?;
            zstd_decompress(input, unc)
        }
        other => Err(DecodeError::Kv3Compression(other)),
    }
}

/// Decompresses a single ZSTD frame (pure-Rust `ruzstd`) to a known length.
/// Larger model blocks like `ANIM` choose ZSTD over LZ4 for their buffers and
/// blob region.
fn zstd_decompress(input: &[u8], size_unc: usize) -> Result<Vec<u8>, DecodeError> {
    use std::io::Read;
    let mut dec = ruzstd::decoding::StreamingDecoder::new(input)
        .map_err(|_| DecodeError::Kv3("ZSTD init failed"))?;
    let mut out = vec![0u8; size_unc];
    dec.read_exact(&mut out)
        .map_err(|_| DecodeError::Kv3("ZSTD decompress failed"))?;
    Ok(out)
}

/// Reads the per-blob uncompressed lengths (i32 each) and checks the document
/// trailer behind them. Returns the lengths, which fit in `size_blobs`, and the
/// offset of the frame table that follows.
fn read_blob_lengths(
    buf: &[u8],
    after_types: usize,
    count_blocks: i64,
    size_blobs: i64,
) -> Result<(Vec<usize>, usize), DecodeError> {
    let lengths_len = usize_of(count_blocks)?
        .checked_mul(4)
        .ok_or(DecodeError::Kv3("blob length table overflow"))?;
    let lengths: Vec<usize> = slice(buf, after_types, lengths_len)?
        .chunks_exact(4)
        .map(|b| usize_of(i64::from(i32::from_le_bytes([b[0], b[1], b[2], b[3]]))))
        .collect::<Result<_, _>>()?;
    let trailer = after_types + lengths_len;
    check_trailer(buf, trailer)?;
    let total = lengths
        .iter()
        .try_fold(0usize, |total, len| total.checked_add(*len))
        .ok_or(DecodeError::Kv3("blob slice overflow"))?;
    if total > usize_of(size_blobs)? {
        return Err(DecodeError::Kv3("blob region underrun"));
    }
    Ok((lengths, trailer + 4))
}

/// Reads the v5 binary-blob section. `after_types` is the offset into the
/// decompressed `buf2` just past the type stream: there sit the per-blob
/// uncompressed lengths, the trailer, then (for LZ4) the per-frame
/// compressed-size table. The compressed frames follow buf2 in the stream `h`.
/// Returns each blob in document order.
#[allow(clippy::too_many_arguments)]
fn read_blobs(
    h: &mut Cursor,
    buf2: &[u8],
    after_types: usize,
    compression: u32,
    frame_size: usize,
    count_blocks: i64,
    size_blobs: i64,
    size_block_compressed: i64,
) -> Result<Vec<Vec<u8>>, DecodeError> {
    let (lengths, off) = read_blob_lengths(buf2, after_types, count_blocks, size_blobs)?;
    let size_blobs = usize_of(size_blobs)?;

    // Decompress the whole blob region into one buffer, then carve per blob.
    let blob_buf = match compression {
        0 => h.bytes(size_blobs)?.to_vec(),
        1 => {
            let table = slice(buf2, off, usize_of(size_block_compressed)?)?;
            decompress_blob_frames(h, table, frame_size, size_blobs)?
        }
        // v5 ZSTD: one frame for the whole region (no per-frame table).
        2 => zstd_decompress(h.rest(), size_blobs)?,
        other => return Err(DecodeError::Kv3Compression(other)),
    };

    let mut blobs = Vec::with_capacity(lengths.len());
    let mut p = 0usize;
    for len in lengths {
        blobs.push(slice(&blob_buf, p, len)?.to_vec());
        p += len;
    }
    Ok(blobs)
}

/// Decompresses the chained-LZ4 blob frames. Each frame decodes against all
/// previously decoded blob bytes as its dictionary (LZ4 match offsets reach
/// back at most 64 KB, a subset of the prior output). `table` is the `u16`
/// compressed-size-per-frame list.
fn decompress_blob_frames(
    h: &mut Cursor,
    table: &[u8],
    frame_size: usize,
    size_blobs: usize,
) -> Result<Vec<u8>, DecodeError> {
    if frame_size == 0 {
        return Err(DecodeError::Kv3("zero blob frame size"));
    }
    let mut out = vec![0u8; size_blobs];
    let mut done = 0usize;
    for fs in table.chunks_exact(2) {
        if done >= size_blobs {
            break;
        }
        let comp = usize::from(u16::from_le_bytes([fs[0], fs[1]]));
        let input = h.bytes(comp)?;
        let (dict, rest) = out.split_at_mut(done);
        // A frame decompresses to AT MOST `frame_size` bytes, but may be shorter:
        // when several blobs each fit in a frame they are framed one-per-blob, not
        // concatenated into frame_size chunks (e.g. a 2-blob material is two 6-byte
        // frames, not one 12-byte frame). So decode into the remaining buffer capped
        // at frame_size and take however many bytes the frame actually yields,
        // rather than assuming it fills the cap. The total is validated below.
        let cap = frame_size.min(rest.len());
        let n = lz4_flex::block::decompress_into_with_dict(input, &mut rest[..cap], dict)
            .map_err(|e| DecodeError::Kv3Lz4(e.to_string()))?;
        if n == 0 {
            return Err(DecodeError::Kv3("empty blob frame (no progress)"));
        }
        done += n;
    }
    if done != size_blobs {
        return Err(DecodeError::Kv3("blob size mismatch"));
    }
    Ok(out)
}

/// v5 auxiliary buffer: `[b1][align2 b2][align4 b4][align8 b8]`, where the
/// string table is the null-terminated run at the front of b1, and the string
/// count is the first int of b4.
fn layout_aux_v5<'a>(
    buf: &'a [u8],
    counts: &SubCounts,
) -> Result<(Buffers<'a>, Vec<String>), DecodeError> {
    let mut off = 0usize;
    let b1_start = off;
    off += usize_of(counts.b1)?;
    let (b2_start, b2_len) = lane(&mut off, counts.b2, 2)?;
    let (b4_start, b4_len) = lane(&mut off, counts.b4, 4)?;
    let (b8_start, b8_len) = lane(&mut off, counts.b8, 8)?;

    // String count is the first int of b4.
    let count = usize_of(i64::from(read_i32_at(buf, b4_start)?))?;
    let mut sp = b1_start;
    let mut strings = Vec::with_capacity(count.min(MAX_INITIAL_CAPACITY));
    for _ in 0..count {
        strings.push(read_cstr(buf, &mut sp)?);
    }

    let aux = Buffers {
        b1: Cursor::new(slice(buf, sp, b1_start + usize_of(counts.b1)? - sp)?),
        b2: Cursor::new(slice(buf, b2_start, b2_len)?),
        // b4 starts after the consumed string count.
        b4: Cursor::new(slice(buf, b4_start + 4, b4_len.saturating_sub(4))?),
        b8: Cursor::new(slice(buf, b8_start, b8_len)?),
    };
    Ok((aux, strings))
}

/// What [`layout_main_v5`] carves from buffer 2: the four scalar sub-buffers,
/// the object-length table, the type stream, and the offset just past `types`
/// (where the trailer or the blob section begins).
type MainLayout<'a> = (Buffers<'a>, &'a [u8], &'a [u8], usize);

/// v5 main buffer: `[object_lengths][b1][align2 b2][align4 b4][align8 b8][types][trailer]`.
/// Returns the offset just past `types`: the document trailer sits there when
/// there are no blobs (and is checked), or the blob length/trailer/frame table
/// when `count_blocks > 0` (read by the caller).
fn layout_main_v5<'a>(
    buf: &'a [u8],
    counts: &SubCounts,
    obj_count: i64,
    count_types: i64,
    count_blocks: i64,
) -> Result<MainLayout<'a>, DecodeError> {
    let mut off = 0usize;
    let ol_start = off;
    let ol_len = usize_of(obj_count)? * 4;
    off += ol_len;
    let b1_start = off;
    off += usize_of(counts.b1)?;
    let (b2_start, b2_len) = lane(&mut off, counts.b2, 2)?;
    let (b4_start, b4_len) = lane(&mut off, counts.b4, 4)?;
    let (b8_start, b8_len) = lane(&mut off, counts.b8, 8)?;
    let types_start = off;
    let types_len = usize_of(count_types)?;
    off += types_len;
    if count_blocks == 0 {
        check_trailer(buf, off)?;
    }

    let buffers = Buffers {
        b1: Cursor::new(slice(buf, b1_start, usize_of(counts.b1)?)?),
        b2: Cursor::new(slice(buf, b2_start, b2_len)?),
        b4: Cursor::new(slice(buf, b4_start, b4_len)?),
        b8: Cursor::new(slice(buf, b8_start, b8_len)?),
    };
    let object_lengths = slice(buf, ol_start, ol_len)?;
    let types = slice(buf, types_start, types_len)?;
    Ok((buffers, object_lengths, types, off))
}

/// v1..=4 single buffer: `[b1][align2 b2][align4 b4][align8 b8][strings][types][trailer]`.
/// Strings and types are inline regions (not sub-buffers); object lengths come
/// from b4 at read time.
#[allow(clippy::too_many_arguments)]
fn layout_single(
    buf: &[u8],
    version: u32,
    count_b1: i64,
    count_b2: i64,
    count_b4: i64,
    count_b8: i64,
    count_types: i64,
    size_unc_total: i64,
    count_blocks: i64,
) -> Result<(Ctx<'_>, usize), DecodeError> {
    let mut off = 0usize;
    let b1_start = off;
    off += usize_of(count_b1)?;
    let (b2_start, b2_len) = lane(&mut off, count_b2, 2)?;
    let (b4_start, b4_len) = lane(&mut off, count_b4, 4)?;
    let (b8_start, b8_len) = if count_b8 > 0 {
        lane(&mut off, count_b8, 8)?
    } else {
        align(&mut off, 8);
        (off, 0)
    };

    let count = usize_of(i64::from(read_i32_at(buf, b4_start)?))?;
    let strings_start = off;
    let mut sp = off;
    let mut strings = Vec::with_capacity(count.min(MAX_INITIAL_CAPACITY));
    for _ in 0..count {
        strings.push(read_cstr(buf, &mut sp)?);
    }
    off = sp;

    let types_len = if version == 1 {
        usize_of(size_unc_total)?
            .saturating_sub(off)
            .saturating_sub(4)
    } else {
        // count_types stores (string bytes + type bytes); subtract the string
        // bytes consumed so far to recover the type-byte count.
        usize_of(count_types)?.saturating_sub(off - strings_start)
    };
    let types = slice(buf, off, types_len)?;
    off += types_len;
    // No-blob: the document trailer is right after the types. With blobs, the
    // per-blob length table + trailer follow instead, read by `read_blobs` from
    // this `after_types` offset.
    let after_types = off;
    if count_blocks == 0 {
        check_trailer(buf, off)?;
    }

    let main = Buffers {
        b1: Cursor::new(slice(buf, b1_start, usize_of(count_b1)?)?),
        b2: Cursor::new(slice(buf, b2_start, b2_len)?),
        // Skip the leading string count.
        b4: Cursor::new(slice(buf, b4_start + 4, b4_len.saturating_sub(4))?),
        b8: Cursor::new(slice(buf, b8_start, b8_len)?),
    };
    let ctx = Ctx {
        version,
        stats: EncodingStats {
            version,
            ..EncodingStats::default()
        },
        strings,
        types: Cursor::new(types),
        object_lengths: Cursor::new(&[]),
        main,
        aux: Buffers {
            b1: Cursor::new(&[]),
            b2: Cursor::new(&[]),
            b4: Cursor::new(&[]),
            b8: Cursor::new(&[]),
        },
        blobs: Vec::new(),
        blob_count: 0,
        next_blob: 0,
        decoded_values: 0,
    };
    Ok((ctx, after_types))
}

fn read_type(ctx: &mut Ctx) -> Result<(u8, u8), DecodeError> {
    let mut databyte = ctx.types.u8()?;
    let mut flag = 0u8;
    if databyte & 0x80 != 0 {
        // v>=3 masks 0x3F, older versions 0x7F; node ids are < 0x3F so the
        // result is identical for every type we model.
        databyte &= if ctx.version >= 3 { 0x3F } else { 0x7F };
        flag = ctx.types.u8()?;
    }
    ctx.stats.nodes += 1;
    ctx.stats.unsupported_v4_types += usize::from(databyte > node::ARRAY_TYPE_BYTE_LENGTH);
    ctx.stats.flagged_nodes += usize::from(flag != 0);
    ctx.stats.typed_arrays += usize::from(matches!(
        databyte,
        node::ARRAY_TYPED | node::ARRAY_TYPE_BYTE_LENGTH | node::ARRAY_TYPE_AUXILIARY_BUFFER
    ));
    ctx.stats.auxiliary_arrays += usize::from(databyte == node::ARRAY_TYPE_AUXILIARY_BUFFER);
    ctx.stats.narrow_numbers += usize::from(matches!(
        databyte,
        node::INT32 | node::UINT32 | node::FLOAT | node::INT16 | node::UINT16 | node::INT32_AS_BYTE
    ));
    Ok((databyte, flag))
}

#[allow(clippy::wildcard_imports)]
fn read_value(
    ctx: &mut Ctx,
    datatype: u8,
    flag: u8,
    depth: usize,
) -> Result<(Value, Encoding), DecodeError> {
    use node::*;
    let leaf = |value| {
        Ok((
            value,
            Encoding {
                datatype,
                flag,
                children: EncodingChildren::None,
            },
        ))
    };
    match datatype {
        NULL => leaf(Value::Null),
        BOOLEAN_TRUE => leaf(Value::Bool(true)),
        BOOLEAN_FALSE => leaf(Value::Bool(false)),
        INT64_ZERO => leaf(Value::Int(0)),
        INT64_ONE => leaf(Value::Int(1)),
        DOUBLE_ZERO => leaf(Value::Double(0.0)),
        DOUBLE_ONE => leaf(Value::Double(1.0)),
        UINT32_ZERO => leaf(Value::UInt(0)),
        UINT32_ONE => leaf(Value::UInt(1)),
        INT8 => leaf(Value::Int(i64::from(i8::from_ne_bytes([ctx
            .main
            .b1
            .u8()?])))),
        BOOLEAN => leaf(Value::Bool(ctx.main.b1.u8()? == 1)),
        INT32_AS_BYTE => leaf(Value::Int(i64::from(ctx.main.b1.u8()?))),
        INT16 => leaf(Value::Int(i64::from(ctx.main.b2.u16()? as i16))),
        UINT16 => leaf(Value::UInt(u64::from(ctx.main.b2.u16()?))),
        INT32 => leaf(Value::Int(i64::from(ctx.main.b4.u32()? as i32))),
        UINT32 => leaf(Value::UInt(u64::from(ctx.main.b4.u32()?))),
        FLOAT => leaf(Value::Double(f64::from(f32::from_bits(ctx.main.b4.u32()?)))),
        INT64 => leaf(Value::Int(ctx.main.b8.u64()? as i64)),
        UINT64 => leaf(Value::UInt(ctx.main.b8.u64()?)),
        DOUBLE => leaf(Value::Double(f64::from_bits(ctx.main.b8.u64()?))),
        STRING => {
            let id = ctx.main.b4.u32()? as i32;
            leaf(Value::String(lookup_string(ctx, id)?))
        }
        ARRAY => {
            let next_depth = check_depth(depth)?;
            let n = ctx.main.b4.u32()? as usize;
            ctx.consume_value_budget(n)?;
            let cap = n.min(MAX_INITIAL_CAPACITY);
            let mut items = Vec::with_capacity(cap);
            let mut encodings = Vec::with_capacity(cap);
            for _ in 0..n {
                let (item_type, item_flag) = read_type(ctx)?;
                let (value, encoding) = read_value(ctx, item_type, item_flag, next_depth)?;
                items.push(value);
                encodings.push(encoding);
            }
            Ok((
                Value::Array(items),
                Encoding {
                    datatype,
                    flag,
                    children: EncodingChildren::Array(encodings),
                },
            ))
        }
        ARRAY_TYPED | ARRAY_TYPE_BYTE_LENGTH => {
            let next_depth = check_depth(depth)?;
            let n = if datatype == ARRAY_TYPE_BYTE_LENGTH {
                usize::from(ctx.main.b1.u8()?)
            } else {
                ctx.main.b4.u32()? as usize
            };
            ctx.consume_value_budget(n)?;
            let (sub, sub_flag) = read_type(ctx)?;
            let cap = n.min(MAX_INITIAL_CAPACITY);
            let mut items = Vec::with_capacity(cap);
            let mut encodings = Vec::with_capacity(cap);
            for _ in 0..n {
                let (value, encoding) = read_value(ctx, sub, sub_flag, next_depth)?;
                items.push(value);
                encodings.push(encoding);
            }
            Ok((
                Value::Array(items),
                Encoding {
                    datatype,
                    flag,
                    children: EncodingChildren::Array(encodings),
                },
            ))
        }
        ARRAY_TYPE_AUXILIARY_BUFFER => {
            let next_depth = check_depth(depth)?;
            let n = usize::from(ctx.main.b1.u8()?);
            ctx.consume_value_budget(n)?;
            let (sub, sub_flag) = read_type(ctx)?;
            std::mem::swap(&mut ctx.main, &mut ctx.aux);
            let cap = n.min(MAX_INITIAL_CAPACITY);
            let mut items = Vec::with_capacity(cap);
            let mut encodings = Vec::with_capacity(cap);
            let mut err = None;
            for _ in 0..n {
                match read_value(ctx, sub, sub_flag, next_depth) {
                    Ok((value, encoding)) => {
                        items.push(value);
                        encodings.push(encoding);
                    }
                    Err(e) => {
                        err = Some(e);
                        break;
                    }
                }
            }
            std::mem::swap(&mut ctx.main, &mut ctx.aux);
            if let Some(e) = err {
                return Err(e);
            }
            Ok((
                Value::Array(items),
                Encoding {
                    datatype,
                    flag,
                    children: EncodingChildren::Array(encodings),
                },
            ))
        }
        OBJECT => {
            let next_depth = check_depth(depth)?;
            let n = if ctx.version >= 5 {
                ctx.object_lengths.u32()? as usize
            } else {
                ctx.main.b4.u32()? as usize
            };
            ctx.consume_value_budget(n)?;
            let cap = n.min(MAX_INITIAL_CAPACITY);
            let mut pairs = Vec::with_capacity(cap);
            let mut encodings = Vec::with_capacity(cap);
            for _ in 0..n {
                let (value_type, value_flag) = read_type(ctx)?;
                let id = ctx.main.b4.u32()? as i32;
                let name = lookup_string(ctx, id)?;
                let (value, encoding) = read_value(ctx, value_type, value_flag, next_depth)?;
                encodings.push((name.clone(), encoding));
                pairs.push((name, value));
            }
            Ok((
                Value::Object(pairs),
                Encoding {
                    datatype,
                    flag,
                    children: EncodingChildren::Object(encodings),
                },
            ))
        }
        BINARY_BLOB => {
            let blob = ctx
                .blobs
                .get_mut(ctx.next_blob)
                .map(std::mem::take)
                .ok_or(DecodeError::Kv3("blob index out of range"))?;
            ctx.next_blob += 1;
            leaf(Value::Binary(blob))
        }
        other => Err(DecodeError::Kv3NodeType(other)),
    }
}

#[allow(clippy::wildcard_imports)]
fn read_value_only(ctx: &mut Ctx, datatype: u8, depth: usize) -> Result<Value, DecodeError> {
    use node::*;
    match datatype {
        NULL => Ok(Value::Null),
        BOOLEAN_TRUE => Ok(Value::Bool(true)),
        BOOLEAN_FALSE => Ok(Value::Bool(false)),
        INT64_ZERO => Ok(Value::Int(0)),
        INT64_ONE => Ok(Value::Int(1)),
        DOUBLE_ZERO => Ok(Value::Double(0.0)),
        DOUBLE_ONE => Ok(Value::Double(1.0)),
        UINT32_ZERO => Ok(Value::UInt(0)),
        UINT32_ONE => Ok(Value::UInt(1)),
        INT8 => Ok(Value::Int(i64::from(i8::from_ne_bytes([ctx
            .main
            .b1
            .u8()?])))),
        BOOLEAN => Ok(Value::Bool(ctx.main.b1.u8()? == 1)),
        INT32_AS_BYTE => Ok(Value::Int(i64::from(ctx.main.b1.u8()?))),
        INT16 => Ok(Value::Int(i64::from(ctx.main.b2.u16()? as i16))),
        UINT16 => Ok(Value::UInt(u64::from(ctx.main.b2.u16()?))),
        INT32 => Ok(Value::Int(i64::from(ctx.main.b4.u32()? as i32))),
        UINT32 => Ok(Value::UInt(u64::from(ctx.main.b4.u32()?))),
        FLOAT => Ok(Value::Double(f64::from(f32::from_bits(ctx.main.b4.u32()?)))),
        INT64 => Ok(Value::Int(ctx.main.b8.u64()? as i64)),
        UINT64 => Ok(Value::UInt(ctx.main.b8.u64()?)),
        DOUBLE => Ok(Value::Double(f64::from_bits(ctx.main.b8.u64()?))),
        STRING => {
            let id = ctx.main.b4.u32()? as i32;
            Ok(Value::String(lookup_string(ctx, id)?))
        }
        ARRAY => {
            let next_depth = check_depth(depth)?;
            let n = ctx.main.b4.u32()? as usize;
            ctx.consume_value_budget(n)?;
            let mut items = Vec::with_capacity(n.min(MAX_INITIAL_CAPACITY));
            for _ in 0..n {
                let (item_type, _) = read_type(ctx)?;
                items.push(read_value_only(ctx, item_type, next_depth)?);
            }
            Ok(Value::Array(items))
        }
        ARRAY_TYPED | ARRAY_TYPE_BYTE_LENGTH => {
            let next_depth = check_depth(depth)?;
            let n = if datatype == ARRAY_TYPE_BYTE_LENGTH {
                usize::from(ctx.main.b1.u8()?)
            } else {
                ctx.main.b4.u32()? as usize
            };
            ctx.consume_value_budget(n)?;
            let (sub, _) = read_type(ctx)?;
            let mut items = Vec::with_capacity(n.min(MAX_INITIAL_CAPACITY));
            for _ in 0..n {
                items.push(read_value_only(ctx, sub, next_depth)?);
            }
            Ok(Value::Array(items))
        }
        ARRAY_TYPE_AUXILIARY_BUFFER => {
            let next_depth = check_depth(depth)?;
            let n = usize::from(ctx.main.b1.u8()?);
            ctx.consume_value_budget(n)?;
            let (sub, _) = read_type(ctx)?;
            std::mem::swap(&mut ctx.main, &mut ctx.aux);
            let mut items = Vec::with_capacity(n.min(MAX_INITIAL_CAPACITY));
            let mut err = None;
            for _ in 0..n {
                match read_value_only(ctx, sub, next_depth) {
                    Ok(value) => items.push(value),
                    Err(e) => {
                        err = Some(e);
                        break;
                    }
                }
            }
            std::mem::swap(&mut ctx.main, &mut ctx.aux);
            if let Some(e) = err {
                return Err(e);
            }
            Ok(Value::Array(items))
        }
        OBJECT => {
            let next_depth = check_depth(depth)?;
            let n = if ctx.version >= 5 {
                ctx.object_lengths.u32()? as usize
            } else {
                ctx.main.b4.u32()? as usize
            };
            ctx.consume_value_budget(n)?;
            let mut pairs = Vec::with_capacity(n.min(MAX_INITIAL_CAPACITY));
            for _ in 0..n {
                let (value_type, _) = read_type(ctx)?;
                let id = ctx.main.b4.u32()? as i32;
                let name = lookup_string(ctx, id)?;
                let value = read_value_only(ctx, value_type, next_depth)?;
                pairs.push((name, value));
            }
            Ok(Value::Object(pairs))
        }
        BINARY_BLOB => {
            if ctx.next_blob >= ctx.blob_count {
                return Err(DecodeError::Kv3("blob index out of range"));
            }
            let blob = ctx
                .blobs
                .get_mut(ctx.next_blob)
                .map(std::mem::take)
                .unwrap_or_default();
            ctx.next_blob += 1;
            Ok(Value::Binary(blob))
        }
        other => Err(DecodeError::Kv3NodeType(other)),
    }
}

#[allow(clippy::wildcard_imports)]
fn walk_value_stats(ctx: &mut Ctx, datatype: u8, depth: usize) -> Result<(), DecodeError> {
    use node::*;
    match datatype {
        NULL | BOOLEAN_TRUE | BOOLEAN_FALSE | INT64_ZERO | INT64_ONE | DOUBLE_ZERO
        | DOUBLE_ONE | UINT32_ZERO | UINT32_ONE => Ok(()),
        INT8 | BOOLEAN | INT32_AS_BYTE => {
            ctx.main.b1.u8()?;
            Ok(())
        }
        INT16 | UINT16 => {
            ctx.main.b2.u16()?;
            Ok(())
        }
        INT32 | UINT32 | FLOAT => {
            ctx.main.b4.u32()?;
            Ok(())
        }
        INT64 | UINT64 | DOUBLE => {
            ctx.main.b8.u64()?;
            Ok(())
        }
        STRING => {
            let id = ctx.main.b4.u32()? as i32;
            validate_string_id(ctx, id)
        }
        ARRAY => {
            let next_depth = check_depth(depth)?;
            let n = ctx.main.b4.u32()?;
            for _ in 0..n {
                let (item_type, _) = read_type(ctx)?;
                walk_value_stats(ctx, item_type, next_depth)?;
            }
            Ok(())
        }
        ARRAY_TYPED | ARRAY_TYPE_BYTE_LENGTH => {
            let next_depth = check_depth(depth)?;
            let n = if datatype == ARRAY_TYPE_BYTE_LENGTH {
                u32::from(ctx.main.b1.u8()?)
            } else {
                ctx.main.b4.u32()?
            };
            let (sub, _) = read_type(ctx)?;
            if is_zero_payload_node(sub) {
                return Ok(());
            }
            for _ in 0..n {
                walk_value_stats(ctx, sub, next_depth)?;
            }
            Ok(())
        }
        ARRAY_TYPE_AUXILIARY_BUFFER => {
            let next_depth = check_depth(depth)?;
            let n = u32::from(ctx.main.b1.u8()?);
            let (sub, _) = read_type(ctx)?;
            if is_zero_payload_node(sub) {
                return Ok(());
            }
            std::mem::swap(&mut ctx.main, &mut ctx.aux);
            let mut err = None;
            for _ in 0..n {
                if let Err(e) = walk_value_stats(ctx, sub, next_depth) {
                    err = Some(e);
                    break;
                }
            }
            std::mem::swap(&mut ctx.main, &mut ctx.aux);
            if let Some(e) = err {
                return Err(e);
            }
            Ok(())
        }
        OBJECT => {
            let next_depth = check_depth(depth)?;
            let n = if ctx.version >= 5 {
                ctx.object_lengths.u32()?
            } else {
                ctx.main.b4.u32()?
            };
            for _ in 0..n {
                let (value_type, _) = read_type(ctx)?;
                let id = ctx.main.b4.u32()? as i32;
                validate_string_id(ctx, id)?;
                walk_value_stats(ctx, value_type, next_depth)?;
            }
            Ok(())
        }
        BINARY_BLOB => {
            if ctx.next_blob >= ctx.blob_count {
                return Err(DecodeError::Kv3("blob index out of range"));
            }
            ctx.next_blob += 1;
            Ok(())
        }
        other => Err(DecodeError::Kv3NodeType(other)),
    }
}

fn validate_string_id(ctx: &Ctx, id: i32) -> Result<(), DecodeError> {
    if id == -1 {
        return Ok(());
    }
    usize::try_from(id)
        .ok()
        .filter(|&index| index < ctx.strings.len())
        .map(|_| ())
        .ok_or(DecodeError::Kv3("string index out of range"))
}

fn lookup_string(ctx: &Ctx, id: i32) -> Result<String, DecodeError> {
    if id == -1 {
        return Ok(String::new());
    }
    ctx.strings
        .get(id as usize)
        .cloned()
        .ok_or(DecodeError::Kv3("string id out of range"))
}

// --- byte-slice helpers ---------------------------------------------------

struct Cursor<'a> {
    data: &'a [u8],
    pos: usize,
}

#[allow(clippy::needless_lifetimes)]
impl<'a> Cursor<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }

    fn take(&mut self, n: usize) -> Result<&'a [u8], DecodeError> {
        let end = self
            .pos
            .checked_add(n)
            .ok_or(DecodeError::Kv3("overflow"))?;
        if end > self.data.len() {
            return Err(DecodeError::Truncated {
                offset: self.pos as u64,
                needed: n,
                had: self.data.len().saturating_sub(self.pos),
            });
        }
        let out = &self.data[self.pos..end];
        self.pos = end;
        Ok(out)
    }

    fn bytes(&mut self, n: usize) -> Result<&'a [u8], DecodeError> {
        self.take(n)
    }

    /// The unread remainder (the trailing ZSTD blob frame lives here, after both
    /// compressed buffers).
    fn rest(&self) -> &'a [u8] {
        &self.data[self.pos..]
    }

    fn u8(&mut self) -> Result<u8, DecodeError> {
        Ok(self.take(1)?[0])
    }
    fn u16(&mut self) -> Result<u16, DecodeError> {
        let b = self.take(2)?;
        Ok(u16::from_le_bytes([b[0], b[1]]))
    }
    fn u32(&mut self) -> Result<u32, DecodeError> {
        let b = self.take(4)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }
    fn i32(&mut self) -> Result<i64, DecodeError> {
        Ok(i64::from(self.u32()? as i32))
    }
    fn u64(&mut self) -> Result<u64, DecodeError> {
        let b = self.take(8)?;
        Ok(u64::from_le_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }
}

fn align(off: &mut usize, alignment: usize) {
    let a = alignment - 1;
    *off = (*off + a) & !a;
}

/// Advance `off` past an aligned typed lane of `count` items of `elem` bytes,
/// returning `(start, byte_len)`.
fn lane(off: &mut usize, count: i64, elem: usize) -> Result<(usize, usize), DecodeError> {
    if count <= 0 {
        return Ok((*off, 0));
    }
    align(off, elem);
    let start = *off;
    let len = usize_of(count)? * elem;
    *off += len;
    Ok((start, len))
}

fn slice(buf: &[u8], start: usize, len: usize) -> Result<&[u8], DecodeError> {
    let end = start.checked_add(len).ok_or(DecodeError::Kv3("overflow"))?;
    buf.get(start..end)
        .ok_or(DecodeError::Kv3("sub-buffer out of range"))
}

fn read_i32_at(buf: &[u8], at: usize) -> Result<i32, DecodeError> {
    let b = slice(buf, at, 4)?;
    Ok(i32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

fn read_cstr(buf: &[u8], pos: &mut usize) -> Result<String, DecodeError> {
    let start = *pos;
    while *pos < buf.len() && buf[*pos] != 0 {
        *pos += 1;
    }
    if *pos >= buf.len() {
        return Err(DecodeError::Kv3("unterminated string"));
    }
    let s = String::from_utf8_lossy(&buf[start..*pos]).into_owned();
    *pos += 1; // skip NUL
    Ok(s)
}

fn check_trailer(buf: &[u8], at: usize) -> Result<(), DecodeError> {
    let t = read_u32_at(buf, at)?;
    if t != TRAILER {
        return Err(DecodeError::Kv3("missing 0xFFEEDD00 trailer"));
    }
    Ok(())
}

fn read_u32_at(buf: &[u8], at: usize) -> Result<u32, DecodeError> {
    let b = slice(buf, at, 4)?;
    Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

fn usize_of(v: i64) -> Result<usize, DecodeError> {
    usize::try_from(v).map_err(|_| DecodeError::Kv3("negative count"))
}

#[cfg(test)]
mod tests {
    use super::super::{Format, encode};
    use super::*;

    #[test]
    fn skipping_blobs_still_rejects_a_damaged_blob_table() {
        let blob = [7u8; 5];
        let value = Value::Object(vec![("pose".into(), Value::Binary(blob.to_vec()))]);
        let data = encode(&value, &Format([0; 16]));
        assert!(decode_without_blobs(&data).is_ok());

        // The body ends with the blob length and a trailer; the blob and a
        // second trailer follow it.
        let trailer = data.len() - 4 - blob.len() - 4;
        let length = trailer - 4;
        assert_eq!(data[length..trailer], 5i32.to_le_bytes());
        let mut wrong_length = data.clone();
        wrong_length[length..trailer].copy_from_slice(&6i32.to_le_bytes());
        assert!(decode_without_blobs(&wrong_length).is_err());
        let mut wrong_trailer = data;
        wrong_trailer[trailer] ^= 0xFF;
        assert!(decode_without_blobs(&wrong_trailer).is_err());
    }

    fn build_uncompressed_v4(b1: &[u8], b4: &[u32], types: &[u8]) -> Vec<u8> {
        let mut body = Vec::new();
        body.extend_from_slice(b1);
        while body.len() % 4 != 0 {
            body.push(0);
        }
        // Leading string count = 0 in b4, followed by caller's u32s.
        body.extend_from_slice(&0i32.to_le_bytes());
        for &v in b4 {
            body.extend_from_slice(&v.to_le_bytes());
        }
        body.extend_from_slice(types);
        body.extend_from_slice(&TRAILER.to_le_bytes());

        let mut out = Vec::new();
        out.extend_from_slice(&(MAGIC_BASE | 4).to_le_bytes());
        out.extend_from_slice(&[0u8; 16]); // format guid
        out.extend_from_slice(&0u32.to_le_bytes()); // compression = none
        out.extend_from_slice(&0u16.to_le_bytes()); // dict
        out.extend_from_slice(&0u16.to_le_bytes()); // frame
        out.extend_from_slice(&(b1.len() as i32).to_le_bytes()); // count_b1
        out.extend_from_slice(&((1 + b4.len()) as i32).to_le_bytes()); // count_b4
        out.extend_from_slice(&0i32.to_le_bytes()); // count_b8
        out.extend_from_slice(&(types.len() as i32).to_le_bytes()); // count_types
        out.extend_from_slice(&0u16.to_le_bytes()); // count_objects
        out.extend_from_slice(&0u16.to_le_bytes()); // count_arrays
        out.extend_from_slice(&(body.len() as i32).to_le_bytes()); // size_unc_total
        out.extend_from_slice(&(body.len() as i32).to_le_bytes()); // size_comp_total
        out.extend_from_slice(&0i32.to_le_bytes()); // count_blocks
        out.extend_from_slice(&0i32.to_le_bytes()); // size_blobs
        out.extend_from_slice(&0i32.to_le_bytes()); // count_b2
        out.extend_from_slice(&0i32.to_le_bytes()); // size_block_compressed
        out.extend_from_slice(&body);
        out
    }

    #[test]
    fn rejects_excessive_typed_array_and_short_circuits_zero_payload_stats() {
        let data = build_uncompressed_v4(&[], &[u32::MAX], &[node::ARRAY_TYPED, node::NULL]);
        assert!(decode(&data).is_err());
        assert!(decode_preserving(&data).is_err());
        assert!(encoding_stats(&data).is_ok());
    }

    #[test]
    fn rejects_excessive_nesting_depth_across_all_readers() {
        let depth = MAX_NESTING_DEPTH + 4;
        let b1 = vec![1u8; depth];
        let mut types = vec![node::ARRAY_TYPE_BYTE_LENGTH; depth];
        types.push(node::NULL);
        let data = build_uncompressed_v4(&b1, &[], &types);
        assert!(decode(&data).is_err());
        assert!(decode_preserving(&data).is_err());
        assert!(encoding_stats(&data).is_err());
    }
}
