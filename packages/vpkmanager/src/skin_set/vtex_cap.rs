//! Lossless top-mip stripping for Source 2 `.vtex_c` textures.
//!
//! Source 2 stores mip levels smallest-first in the pixel tail after the `DATA`
//! block, so `mip 0` (the largest level) sits at the very end of the file.
//! Capping a 4096px or 2048px modder texture down to 1024px or 512px therefore
//! only truncates the top mip bytes off the end and updates the `DATA` header
//! dimensions/mip count — no BC7 re-encode and 75%–94% less disk + GPU VRAM.
use crate::source2::{
    resource::Resource,
    texture::{
        face_size_bytes,
        format::{TextureFlags, TextureFormat},
        mip_dims, parse_texture_header,
    },
};

const TEXTURE_HEADER_SIZE: usize = 40;
const EXTRA_DATA_FILL_TO_POWER_OF_TWO: u32 = 3;
const EXTRA_DATA_COMPRESSED_MIP_SIZE: u32 = 4;

fn is_inline(format: TextureFormat) -> bool {
    matches!(
        format,
        TextureFormat::PngRgba8888
            | TextureFormat::PngDxt5
            | TextureFormat::JpegDxt5
            | TextureFormat::Unknown
    )
}

fn read_u16(buf: &[u8], off: usize) -> Option<u16> {
    buf.get(off..off + 2)
        .map(|b| u16::from_le_bytes([b[0], b[1]]))
}

fn read_u32(buf: &[u8], off: usize) -> Option<u32> {
    buf.get(off..off + 4)
        .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

/// Return `(table_base, entry_count)` when the extra-data table fits inside `data`,
/// or `None` when the header declares a table outside the DATA block.
fn extra_data_table(data: &[u8]) -> Option<(usize, usize)> {
    let (Some(extra_offset), Some(extra_count)) = (read_u32(data, 32), read_u32(data, 36)) else {
        return None;
    };
    let count = extra_count as usize;
    if count == 0 {
        return Some((0, 0));
    }
    let base = 32usize.checked_add(extra_offset as usize)?;
    let table_bytes = count.checked_mul(12)?;
    let end = base.checked_add(table_bytes)?;
    (end <= data.len()).then_some((base, count))
}

/// Whether the texture's extra-data table declares LZ4-compressed mips (or is
/// malformed, in which case the caller should leave the texture untouched).
fn has_compressed_mips(data: &[u8]) -> bool {
    let Some((base, count)) = extra_data_table(data) else {
        return true;
    };
    for i in 0..count {
        let entry = base + i * 12;
        if read_u32(data, entry) != Some(EXTRA_DATA_COMPRESSED_MIP_SIZE) {
            continue;
        }
        // Layout (matches source2-model::vtex): payload starts with u32 compressed flag.
        let Some(rel) = read_u32(data, entry + 4) else {
            return true;
        };
        let Some(payload) = entry.checked_add(4).and_then(|o| o.checked_add(rel as usize)) else {
            return true;
        };
        match read_u32(data, payload) {
            Some(0) => {}
            _ => return true,
        }
    }
    false
}

/// Strip top mip levels from a `.vtex_c` until `max(width, height) <= max_dim`.
///
/// Textures that are already small enough, inline PNG/JPEG, 3D volumes,
/// single-mip, or use LZ4-compressed mips are returned unchanged.
pub(super) fn cap_texture(raw: &[u8], max_dim: Option<u16>) -> Vec<u8> {
    let Some(max_dim) = max_dim else {
        return raw.to_vec();
    };
    if max_dim < 4 {
        return raw.to_vec();
    }
    let Ok(resource) = Resource::parse(raw) else {
        return raw.to_vec();
    };
    let Ok(data_meta) = resource.data_block_meta() else {
        return raw.to_vec();
    };
    let data_start = data_meta.offset as usize;
    let data_len = data_meta.size as usize;
    let Some(data_end) = data_start.checked_add(data_len) else {
        return raw.to_vec();
    };
    let Some(data) = raw.get(data_start..data_end) else {
        return raw.to_vec();
    };
    if data.len() < TEXTURE_HEADER_SIZE || has_compressed_mips(data) {
        return raw.to_vec();
    }
    let Ok(info) = parse_texture_header(data) else {
        return raw.to_vec();
    };
    if is_inline(info.format)
        || info.depth != 1
        || info.mip_count <= 1
        || info.width.max(info.height) <= max_dim
    {
        return raw.to_vec();
    }

    let mut drop_mips: u8 = 0;
    let mut w = info.width;
    let mut h = info.height;
    while w.max(h) > max_dim && (info.mip_count - drop_mips) > 1 {
        w = (w >> 1).max(1);
        h = (h >> 1).max(1);
        drop_mips += 1;
    }
    if drop_mips == 0 {
        return raw.to_vec();
    }

    let face_count: usize = if info.flags.contains(TextureFlags::CUBE_TEXTURE) {
        6
    } else {
        1
    };
    let mut cut_bytes = 0usize;
    for mip in 0..drop_mips {
        let (mw, mh) = mip_dims(info.width, info.height, mip);
        let Ok(face_sz) = face_size_bytes(info.format, mw, mh) else {
            return raw.to_vec();
        };
        let Some(total) = face_sz.checked_mul(face_count) else {
            return raw.to_vec();
        };
        let Some(next) = cut_bytes.checked_add(total) else {
            return raw.to_vec();
        };
        cut_bytes = next;
    }
    let tail_len = raw.len().saturating_sub(data_end);
    if cut_bytes >= tail_len {
        return raw.to_vec();
    }

    let mut out = raw[..raw.len() - cut_bytes].to_vec();
    let header = &mut out[data_start..data_end];
    header[20..22].copy_from_slice(&w.to_le_bytes());
    header[22..24].copy_from_slice(&h.to_le_bytes());
    header[27] = info.mip_count - drop_mips;
    if let Some(picmip0) = read_u32(header, 28)
        && picmip0 > 0
    {
        let next = (picmip0 >> u32::from(drop_mips)).max(1);
        header[28..32].copy_from_slice(&next.to_le_bytes());
    }
    if let Some((base, count)) = extra_data_table(header) {
        for i in 0..count {
            let entry = base + i * 12;
            if read_u32(header, entry) != Some(EXTRA_DATA_FILL_TO_POWER_OF_TWO) {
                continue;
            }
            let Some(rel) = read_u32(header, entry + 4) else {
                continue;
            };
            let Some(payload) = entry
                .checked_add(4)
                .and_then(|o| o.checked_add(rel as usize))
            else {
                continue;
            };
            if let (Some(aw), Some(ah)) =
                (read_u16(header, payload + 2), read_u16(header, payload + 4))
            {
                let nw = (aw >> drop_mips).max(1);
                let nh = (ah >> drop_mips).max(1);
                header[payload + 2..payload + 4].copy_from_slice(&nw.to_le_bytes());
                header[payload + 4..payload + 6].copy_from_slice(&nh.to_le_bytes());
            }
        }
    }
    out
}
