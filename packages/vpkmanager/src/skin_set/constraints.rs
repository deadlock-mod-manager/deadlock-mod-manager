//! Procedural `CParentConstraint` entries driving each skin's model-only rig.
//!
//! Stock constraints stay in place so original helper and twist bones keep
//! their procedural poses. Our constraints run after them:
//! 1. One `CParentConstraint` per used original bone copies its final
//!    model-space transform onto every skin's flat leaf copy (`<bone>_dmm<k>`).
//! 2. One `CParentConstraint` per skin drives `dmm_holder<k>` from `dmm_gate<k>`.
//!    When active, the holder delta is identity (early exit); when hidden, the
//!    holder propagates the gate's zero-scale drop across every leaf copy in
//!    one pass.
use super::{
    kv::{self, invalid},
    skeleton::Skeletons,
};
use crate::{
    error::Result,
    source2::kv3::wire::{Document, Val},
};
use std::fmt::Write as _;

const LIST_HEAD: &str = "\tBoneConstraintList = \n\t[\n";
const LIST_END: &str = "\n\t]\n";
const STRING_TOKEN_SEED: u32 = 0x3141_5926;

fn murmur2(data: &[u8], seed: u32) -> u32 {
    const M: u32 = 0x5bd1_e995;
    let mut h = seed ^ u32::try_from(data.len()).unwrap_or(u32::MAX);
    let (chunks, rem) = data.as_chunks::<4>();
    for c in chunks {
        let mut k = u32::from_le_bytes(*c);
        k = k.wrapping_mul(M);
        k ^= k >> 24;
        k = k.wrapping_mul(M);
        h = h.wrapping_mul(M);
        h ^= k;
    }
    if rem.len() >= 3 {
        h ^= u32::from(rem[2]) << 16;
    }
    if rem.len() >= 2 {
        h ^= u32::from(rem[1]) << 8;
    }
    if !rem.is_empty() {
        h ^= u32::from(rem[0]);
        h = h.wrapping_mul(M);
    }
    h ^= h >> 13;
    h = h.wrapping_mul(M);
    h ^= h >> 15;
    h
}

/// Source 2 bone hashes are case-insensitive string tokens.
pub(super) fn bone_hash(name: &str) -> u32 {
    murmur2(name.to_lowercase().as_bytes(), STRING_TOKEN_SEED)
}

fn parent_constraint(target: &str, slaves: &[String]) -> String {
    let mut out = String::new();
    let _ = writeln!(out, "\t\t{{");
    let _ = writeln!(out, "\t\t\t_class = \"CParentConstraint\"");
    let _ = writeln!(out, "\t\t\tm_name = \"\"");
    let _ = writeln!(out, "\t\t\tm_vUpVector = [ 0.0, 0.0, 1.0 ]");
    let _ = writeln!(out, "\t\t\tm_slaves = ");
    let _ = writeln!(out, "\t\t\t[");
    for slave in slaves {
        let hash = bone_hash(slave);
        let _ = writeln!(out, "\t\t\t\t{{");
        let _ = writeln!(out, "\t\t\t\t\tm_qBaseOrientation = [ 0.0, 0.0, 0.0, 1.0 ]");
        let _ = writeln!(out, "\t\t\t\t\tm_vBasePosition = [ 0.0, 0.0, 0.0 ]");
        let _ = writeln!(out, "\t\t\t\t\tm_nBoneHash = {hash}");
        let _ = writeln!(out, "\t\t\t\t\tm_flWeight = 1.0");
        let _ = writeln!(out, "\t\t\t\t\tm_sName = \"\"");
        let _ = writeln!(out, "\t\t\t\t}},");
    }
    let _ = writeln!(out, "\t\t\t]");
    let _ = writeln!(out, "\t\t\tm_targets = ");
    let _ = writeln!(out, "\t\t\t[");
    let hash = bone_hash(target);
    let _ = writeln!(out, "\t\t\t\t{{");
    let _ = writeln!(out, "\t\t\t\t\tm_qOffset = [ 0.0, 0.0, 0.0, 1.0 ]");
    let _ = writeln!(out, "\t\t\t\t\tm_vOffset = [ 0.0, 0.0, 0.0 ]");
    let _ = writeln!(out, "\t\t\t\t\tm_nBoneHash = {hash}");
    let _ = writeln!(out, "\t\t\t\t\tm_sName = \"\"");
    let _ = writeln!(out, "\t\t\t\t\tm_flWeight = 1.0");
    let _ = writeln!(out, "\t\t\t\t\tm_bIsAttachment = false");
    let _ = writeln!(out, "\t\t\t\t}},");
    let _ = writeln!(out, "\t\t\t]");
    let _ = write!(out, "\t\t}},");
    out
}

/// Append copy and gate-collapse `CParentConstraint` entries to the model's
/// `BoneConstraintList`, creating the list when the hero has none.
pub(super) fn append_skin_constraints(
    model: &mut Document,
    skeletons: &Skeletons,
) -> Result<usize> {
    let text_node = kv::get_mut(
        kv::get_mut(&mut model.root, "m_modelInfo")?,
        "m_keyValueText",
    )?;
    let Val::String(text) = &text_node.val else {
        return Err(invalid("Model key values are not text"));
    };
    let mut entries = Vec::with_capacity(skeletons.copies_by_source.len() + skeletons.skins.len());
    for (&source, slaves) in &skeletons.copies_by_source {
        if !slaves.is_empty() {
            entries.push(parent_constraint(&skeletons.names[source], slaves));
        }
    }
    for skin in &skeletons.skins {
        entries.push(parent_constraint(
            &skin.gate_name,
            std::slice::from_ref(&skin.holder_name),
        ));
    }
    let count = entries.len();
    text_node.val = Val::String(append_constraint_entries(text, &entries)?);
    Ok(count)
}

pub(super) fn append_constraint_entries(text: &str, entries: &[String]) -> Result<String> {
    if entries.is_empty() {
        return Ok(text.to_owned());
    }
    let body = entries.join("\n");
    if let Some(head) = text.find(LIST_HEAD) {
        let start = head + LIST_HEAD.len();
        let end = text[start..]
            .find(LIST_END)
            .map(|i| i + start)
            .ok_or_else(|| invalid("Unterminated BoneConstraintList"))?;
        let sep = if text[..end].ends_with('\n') {
            ""
        } else {
            "\n"
        };
        return Ok(format!("{}{sep}{body}{}", &text[..end], &text[end..]));
    }
    if let Some(close) = text.rfind('}') {
        let sep = if text[..close].ends_with('\n') {
            ""
        } else {
            "\n"
        };
        return Ok(format!(
            "{}{sep}\tBoneConstraintList = \n\t[\n{body}\n\t]\n{}",
            &text[..close],
            &text[close..]
        ));
    }
    Ok(format!(
        "<!-- kv3 encoding:text:version{{e21c7f3c-8a33-41c5-9977-a76d3a32aa0d}} format:generic:version{{7412167c-06e9-4698-aff2-e63eb59037e7}} -->\n{{\n\tBoneConstraintList = \n\t[\n{body}\n\t]\n}}\n"
    ))
}
