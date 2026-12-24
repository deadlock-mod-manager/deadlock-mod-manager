//! Source 2 resource containers: ordered blocks in, ordered blocks out.
use super::kv::invalid;
use crate::{
    error::Result,
    material_repair,
    resource_id::resource_id,
    source2::resource::{Resource, build_resource_with_tail},
};

/// A resource split into its blocks, ready to be edited and reassembled.
#[derive(Clone)]
pub(super) struct Blocks {
    pub version: u16,
    pub items: Vec<([u8; 4], Vec<u8>)>,
}

impl Blocks {
    pub fn parse(bytes: &[u8]) -> Result<Self> {
        let resource = Resource::parse(bytes)?;
        let version = bytes
            .get(6..8)
            .map(|b| u16::from_le_bytes([b[0], b[1]]))
            .ok_or_else(|| invalid("Resource header is truncated"))?;
        let mut items = Vec::with_capacity(resource.blocks().len());
        for (i, block) in resource.blocks().iter().enumerate() {
            let payload = resource
                .get_block_by_index(i)
                .ok_or_else(|| invalid("Resource block is out of bounds"))?;
            items.push((block.kind, payload.to_vec()));
        }
        Ok(Self { version, items })
    }

    pub fn find(&self, kind: &[u8; 4]) -> Option<&[u8]> {
        self.items
            .iter()
            .find(|(k, _)| k == kind)
            .map(|(_, b)| b.as_slice())
    }

    pub fn replace(&mut self, kind: &[u8; 4], payload: Vec<u8>) -> Result<()> {
        let slot = self
            .items
            .iter_mut()
            .find(|(k, _)| k == kind)
            .ok_or_else(|| invalid(format!("Missing {} block", String::from_utf8_lossy(kind))))?;
        slot.1 = payload;
        Ok(())
    }

    pub fn assemble(&self) -> Result<Vec<u8>> {
        let refs: Vec<([u8; 4], &[u8])> =
            self.items.iter().map(|(k, b)| (*k, b.as_slice())).collect();
        Ok(build_resource_with_tail(&refs, &[], self.version)?)
    }
}

/// Rebuild `bytes` with `DATA` replaced.
pub(super) fn with_data(bytes: &[u8], data: Vec<u8>) -> Result<Vec<u8>> {
    let mut blocks = Blocks::parse(bytes)?;
    blocks.replace(b"DATA", data)?;
    blocks.assemble()
}

/// Add external references (materials, clips) the engine must precache.
pub(super) fn add_references(bytes: &[u8], paths: &[String]) -> Result<Vec<u8>> {
    let have: std::collections::HashSet<String> =
        references(bytes)?.into_iter().map(|(_, p)| p).collect();
    let mut additions = Vec::new();
    for path in paths {
        if !have.contains(path) && !additions.iter().any(|(_, p): &(u64, String)| p == path) {
            additions.push((resource_id(path)?, path.clone()));
        }
    }
    if additions.is_empty() {
        return Ok(bytes.to_vec());
    }
    material_repair::add_references(bytes, &additions).map_err(|e| invalid(e.to_string()))
}

/// External references (path, id) a resource declares.
pub(super) fn references(bytes: &[u8]) -> Result<Vec<(u64, String)>> {
    material_repair::references(bytes).map_err(|e| invalid(e.to_string()))
}

/// Rewrite matching external reference paths (matched case-insensitively) in
/// the resource's `RERL` block, recomputing their Source 2 resource IDs.
pub(super) fn replace_references(
    bytes: &[u8],
    replacements: &std::collections::HashMap<String, String>,
) -> Result<Vec<u8>> {
    if replacements.is_empty() {
        return Ok(bytes.to_vec());
    }
    let existing = references(bytes)?;
    let mut entries = Vec::with_capacity(existing.len());
    let mut changed = false;
    for (id, path) in existing {
        let key = path.replace('\\', "/").to_lowercase();
        let entry = match replacements.get(&key) {
            Some(next) => {
                changed = true;
                (resource_id(next)?, next.clone())
            }
            None => (id, path),
        };
        if !entries.iter().any(|(_, p): &(u64, String)| p == &entry.1) {
            entries.push(entry);
        }
    }
    if !changed {
        return Ok(bytes.to_vec());
    }
    write_references(bytes, &entries)
}

/// Replace the entire `RERL` block with `paths` (deduplicated, preserving order).
pub(super) fn set_references(bytes: &[u8], paths: &[String]) -> Result<Vec<u8>> {
    let mut entries: Vec<(u64, String)> = Vec::with_capacity(paths.len());
    for path in paths {
        if !entries.iter().any(|(_, existing)| existing == path) {
            entries.push((resource_id(path)?, path.clone()));
        }
    }
    write_references(bytes, &entries)
}

fn write_references(bytes: &[u8], entries: &[(u64, String)]) -> Result<Vec<u8>> {
    let count = u32::try_from(entries.len()).map_err(|_| invalid("Too many RERL entries"))?;
    let mut data = vec![0u8; 8 + entries.len() * 16];
    data[..4].copy_from_slice(&8u32.to_le_bytes());
    data[4..8].copy_from_slice(&count.to_le_bytes());
    for (index, (id, path)) in entries.iter().enumerate() {
        let offset = 8 + index * 16;
        let relative = i64::try_from(data.len() - (offset + 8))
            .map_err(|_| invalid("RERL string offset overflow"))?;
        data[offset..offset + 8].copy_from_slice(&id.to_le_bytes());
        data[offset + 8..offset + 16].copy_from_slice(&relative.to_le_bytes());
        data.extend_from_slice(path.as_bytes());
        data.push(0);
    }
    let mut blocks = Blocks::parse(bytes)?;
    blocks.replace(b"RERL", data)?;
    blocks.assemble()
}
