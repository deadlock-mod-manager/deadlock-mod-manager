//! Hero model access and donor mesh grafting.
use super::{
    kv::{self, invalid},
    res::Blocks,
};
use crate::{
    error::Result,
    source2::kv3::wire::{Document, Node, Val},
};

/// CTRL keys holding resource block indices.
const BLOCK_KEYS: [&str; 5] = [
    "m_nBlockIndex",
    "m_nDataBlock",
    "m_nMorphBlock",
    "m_nVBIBBlock",
    "m_nToolsVBBlock",
];

pub(super) struct Model {
    pub blocks: Blocks,
    pub ctrl: Document,
    pub data: Document,
}

impl Model {
    pub fn load(bytes: &[u8]) -> Result<Self> {
        let blocks = Blocks::parse(bytes)?;
        let ctrl = kv::decode(
            blocks
                .find(b"CTRL")
                .ok_or_else(|| invalid("Model has no CTRL block"))?,
        )?;
        let data = kv::decode(
            blocks
                .find(b"DATA")
                .ok_or_else(|| invalid("Model has no DATA block"))?,
        )?;
        let model = Self { blocks, ctrl, data };
        if model.mesh_count()? == 0 {
            return Err(invalid("Model has no meshes"));
        }
        Ok(model)
    }

    pub fn meshes(&self) -> Result<&Node> {
        kv::get(&self.ctrl.root, "embedded_meshes")
    }

    pub fn mesh(&self, index: usize) -> Result<Node> {
        kv::element(self.meshes()?, index)
    }

    pub fn mesh_count(&self) -> Result<usize> {
        Ok(kv::len(self.meshes()?))
    }

    pub fn skeleton(&self) -> Result<&Node> {
        kv::get(&self.data.root, "m_modelSkeleton")
    }

    pub fn bone_names(&self) -> Result<Vec<String>> {
        kv::texts(kv::get(self.skeleton()?, "m_boneName")?)
    }

    pub fn bone_parents(&self) -> Result<Vec<i64>> {
        kv::ints(kv::get(self.skeleton()?, "m_nParent")?)
    }

    pub fn block(&self, index: usize) -> Result<&([u8; 4], Vec<u8>)> {
        self.blocks
            .items
            .get(index)
            .ok_or_else(|| invalid(format!("Missing model block {index}")))
    }

    /// Bone palette (mesh-local index -> model bone) of mesh `index`.
    pub fn remap_segment(&self, index: usize) -> Result<Vec<i64>> {
        let starts = kv::ints(kv::get(&self.data.root, "m_remappingTableStarts")?)?;
        let table = kv::ints(kv::get(&self.data.root, "m_remappingTable")?)?;
        let start = usize::try_from(
            *starts
                .get(index)
                .ok_or_else(|| invalid("Missing remap start"))?,
        )
        .map_err(|_| invalid("Negative remap start"))?;
        let end = match starts.get(index + 1) {
            Some(end) => usize::try_from(*end).map_err(|_| invalid("Negative remap end"))?,
            None => table.len(),
        };
        table
            .get(start..end)
            .map(<[i64]>::to_vec)
            .ok_or_else(|| invalid("Invalid remap segment"))
    }

    pub fn lod0_meshes(&self) -> Result<Vec<usize>> {
        Ok(kv::ints(kv::get(&self.data.root, "m_refLODGroupMasks")?)?
            .into_iter()
            .enumerate()
            .filter(|(_, mask)| mask & 1 != 0)
            .map(|(i, _)| i)
            .collect())
    }
}

/// Vertex, index and tools buffers, then the data block, of a CTRL mesh entry.
pub(super) fn mesh_blocks(mesh: &Node) -> Result<Vec<usize>> {
    let mut out = Vec::new();
    for key in ["m_vertexBuffers", "m_indexBuffers", "m_toolsBuffers"] {
        if let Some(buffers) = kv::val_get(&mesh.val, key) {
            for (_, buffer) in kv::elements(buffers) {
                let index = kv::val_get(buffer, "m_nBlockIndex")
                    .map(kv::as_int)
                    .transpose()?
                    .unwrap_or(-1);
                if let Ok(index) = usize::try_from(index)
                    && !out.contains(&index)
                {
                    out.push(index);
                }
            }
        }
    }
    let data = usize::try_from(kv::as_int(kv::get(mesh, "m_nDataBlock")?)?)
        .map_err(|_| invalid("Mesh has no data block"))?;
    if !out.contains(&data) {
        out.push(data);
    }
    for key in ["m_nMorphBlock", "m_nVBIBBlock", "m_nToolsVBBlock"] {
        if let Some(node) = kv::val_get(&mesh.val, key)
            && let Ok(index) = usize::try_from(kv::as_int(node)?)
            && !out.contains(&index)
        {
            out.push(index);
        }
    }
    Ok(out)
}

/// Shift every CTRL block reference past `after` by `count`.
pub(super) fn renumber_blocks(node: &mut Node, after: i64, count: i64) {
    fn walk(val: &mut Val, after: i64, count: i64) {
        match val {
            Val::Object(members) => {
                for (key, child) in members {
                    walk(&mut child.val, after, count);
                    let is_block = BLOCK_KEYS.contains(&key.as_str()) || key.ends_with("_block");
                    if let Some(v) = kv::as_int(child).ok().filter(|v| is_block && *v > after) {
                        kv::set_int(child, v + count);
                    }
                }
            }
            Val::Array(items) => items
                .iter_mut()
                .for_each(|child| walk(&mut child.val, after, count)),
            Val::Typed { items, .. } => items.iter_mut().for_each(|item| walk(item, after, count)),
            _ => {}
        }
    }
    walk(&mut node.val, after, count);
}

/// Verify `parents` matches `names`, every parent is `-1` or in bounds, and no
/// bone parent chain forms a cycle.
pub(super) fn validate_skeleton(names: &[String], parents: &[i64]) -> Result<()> {
    if names.len() != parents.len() {
        return Err(invalid(format!(
            "Donor skeleton bone count ({}) does not match parent count ({})",
            names.len(),
            parents.len()
        )));
    }
    let count = names.len();
    // 0 = unvisited, 1 = visiting, 2 = verified acyclic.
    let mut state = vec![0u8; count];
    for start in 0..count {
        if state[start] == 2 {
            continue;
        }
        let mut cur = start;
        let mut path = Vec::new();
        loop {
            state[cur] = 1;
            path.push(cur);
            let parent = parents[cur];
            if parent == -1 {
                break;
            }
            let Ok(parent_idx) = usize::try_from(parent) else {
                return Err(invalid(format!(
                    "Donor bone {cur} has invalid negative parent {parent}"
                )));
            };
            if parent_idx >= count {
                return Err(invalid(format!(
                    "Donor bone {cur} parent {parent_idx} is out of bounds ({count} bones)"
                )));
            }
            match state[parent_idx] {
                1 => {
                    return Err(invalid(format!(
                        "Donor skeleton has a cyclic parent chain at bone {parent_idx}"
                    )));
                }
                2 => break,
                _ => cur = parent_idx,
            }
        }
        for node in path {
            state[node] = 2;
        }
    }
    Ok(())
}

/// Donor bone -> (stock bone, exact name match). Missing bones map to their
/// nearest ancestor the stock skeleton has.
pub(super) fn bone_map(
    stock: &[String],
    donor: &[String],
    donor_parents: &[i64],
) -> Result<Vec<(usize, bool)>> {
    validate_skeleton(donor, donor_parents)?;
    let index: std::collections::HashMap<&str, usize> = stock
        .iter()
        .enumerate()
        .map(|(i, n)| (n.as_str(), i))
        .collect();
    let fallback = index.get("root_motion").copied().unwrap_or(0);
    Ok((0..donor.len())
        .map(|i| {
            let mut j = i as i64;
            while j >= 0 {
                let ju = j as usize;
                if let Some(&a) = index.get(donor[ju].as_str()) {
                    return (a, ju == i);
                }
                j = donor_parents[ju];
            }
            (fallback, false)
        })
        .collect())
}

fn bind_position(bone: &Val) -> Result<[f64; 3]> {
    let m = kv::floats(
        kv::val_get(bone, "m_invBindPose").ok_or_else(|| invalid("Bone has no bind pose"))?,
    )?;
    if m.len() < 12 {
        return Err(invalid("Bind pose is not a 3x4 matrix"));
    }
    let r = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]];
    let t = [m[3], m[7], m[11]];
    Ok([0, 1, 2].map(|c| -(r[0][c] * t[0] + r[1][c] * t[1] + r[2][c] * t[2])))
}

pub(super) struct FoldedMesh {
    pub mdat: Document,
    /// Stock model bone per mesh-local palette entry.
    pub palette: Vec<i64>,
    pub folded: usize,
}

/// Re-target donor mesh `mesh_index` onto the stock skeleton: donor-only bones
/// fold onto their nearest shared ancestor (or the nearest body bone in bind
/// space), and donor attachments/hitboxes/constraints are dropped so the stock
/// model stays authoritative for gameplay.
pub(super) fn fold_donor_mesh(
    stock_names: &[String],
    donor: &Model,
    mesh_index: usize,
    map: &[(usize, bool)],
) -> Result<FoldedMesh> {
    let names = donor.bone_names()?;
    let parents = donor.bone_parents()?;
    validate_skeleton(&names, &parents)?;
    if map.len() != names.len() {
        return Err(invalid("Donor bone map does not match skeleton length"));
    }
    let segment = donor.remap_segment(mesh_index)?;
    let validated_segment: Vec<usize> = segment
        .iter()
        .map(|&bi| {
            let idx = usize::try_from(bi)
                .map_err(|_| invalid(format!("Donor mesh palette has negative bone index {bi}")))?;
            if idx >= map.len() {
                return Err(invalid(format!(
                    "Donor mesh palette bone index {idx} is out of bounds ({} bones)",
                    map.len()
                )));
            }
            Ok(idx)
        })
        .collect::<Result<_>>()?;
    let mesh = donor.mesh(mesh_index)?;
    let data_index = usize::try_from(kv::as_int(kv::get(&mesh, "m_nDataBlock")?)?)
        .map_err(|_| invalid("Mesh has no data"))?;
    let mut mdat = kv::decode(&donor.block(data_index)?.1)?;
    let under_pelvis = |mut k: i64| {
        while k >= 0 {
            if names[k as usize] == "pelvis" {
                return true;
            }
            k = parents[k as usize];
        }
        false
    };
    let has_non_core_ancestor = |mut k: i64| {
        while k >= 0 {
            if super::skeleton::is_non_core_bone(&names[k as usize]) {
                return true;
            }
            k = parents[k as usize];
        }
        false
    };
    let bones_node = kv::get_mut(kv::get_mut(&mut mdat.root, "m_skeleton")?, "m_bones")?;
    let original: Vec<Val> = kv::elements(bones_node)
        .into_iter()
        .map(|(_, v)| v.clone())
        .collect();
    let local: std::collections::HashMap<String, usize> = original
        .iter()
        .enumerate()
        .filter_map(|(j, b)| {
            kv::val_get(b, "m_boneName")
                .and_then(|n| kv::as_str(n).ok())
                .map(|n| (n.to_owned(), j))
        })
        .collect();
    let mut all_body = Vec::new();
    let mut core_body = Vec::new();
    for j in 0..original.len().min(validated_segment.len()) {
        let bi = validated_segment[j];
        if map[bi].1 && under_pelvis(bi as i64) {
            let entry = (j, bind_position(&original[j])?);
            if !has_non_core_ancestor(bi as i64) {
                core_body.push(entry);
            }
            all_body.push(entry);
        }
    }
    let body = if core_body.is_empty() {
        all_body
    } else {
        core_body
    };
    let mut palette = Vec::with_capacity(validated_segment.len());
    let mut folded = 0;
    let mut elements = kv::elements_mut(bones_node);
    for (j, &bi) in validated_segment.iter().enumerate() {
        let (mut target, exact) = map[bi];
        if !exact && j < elements.len() {
            let mut k = bi as i64;
            while k >= 0 && !(map[k as usize].1 && local.contains_key(&names[k as usize])) {
                k = parents[k as usize];
            }
            let source = if k >= 0 {
                let k = k as usize;
                target = map[k].0;
                Some((local[&names[k]], names[k].clone()))
            } else if !body.is_empty() {
                let pos = bind_position(&original[j])?;
                let (jj, _) = body
                    .iter()
                    .min_by(|a, b| distance(&a.1, &pos).total_cmp(&distance(&b.1, &pos)))
                    .copied()
                    .unwrap_or(body[0]);
                let donor_bone = validated_segment[jj];
                target = map[donor_bone].0;
                Some((jj, names[donor_bone].clone()))
            } else {
                None
            };
            if let Some((from, name)) = source {
                let bind = kv::val_get(&original[from], "m_invBindPose").cloned();
                let slot = &mut elements[j].1;
                if let Some(n) = kv::val_get_mut(slot, "m_boneName") {
                    n.val = Val::String(name);
                }
                if let (Some(dst), Some(bind)) = (kv::val_get_mut(slot, "m_invBindPose"), bind) {
                    *dst = bind;
                }
                folded += 1;
            }
        }
        let _ = stock_names;
        palette.push(target as i64);
    }
    drop(elements);
    for key in ["m_attachments", "m_hitboxsets", "m_constraints"] {
        if let Some(n) = kv::val_get_mut(&mut mdat.root.val, key)
            && kv::len(n) > 0
        {
            *n = kv::empty_array();
        }
    }
    Ok(FoldedMesh {
        mdat,
        palette,
        folded,
    })
}

fn distance(a: &[f64; 3], b: &[f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

/// Materials drawn by an MDAT.
pub(super) fn drawn_materials(mdat: &Document) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(objects) = kv::val_get(&mdat.root.val, "m_sceneObjects") {
        for (_, object) in kv::elements(objects) {
            if let Some(calls) = kv::val_get(object, "m_drawCalls") {
                for (_, call) in kv::elements(calls) {
                    let mat = kv::val_get(call, "m_material")
                        .or_else(|| kv::val_get(call, "m_pMaterial"));
                    if let Some(Ok(m)) = mat.map(kv::as_str)
                        && !out.iter().any(|x: &String| x == m)
                    {
                        out.push(m.to_owned());
                    }
                }
            }
        }
    }
    out
}

/// Rewrite drawn material paths in an MDAT using `remap`.
pub(super) fn remap_materials(
    mdat: &mut Document,
    remap: &std::collections::HashMap<String, String>,
) {
    if remap.is_empty() {
        return;
    }
    if let Some(objects) = kv::val_get_mut(&mut mdat.root.val, "m_sceneObjects") {
        for (_, object) in kv::elements_mut(objects) {
            if let Some(calls) = kv::val_get_mut(object, "m_drawCalls") {
                for (_, call) in kv::elements_mut(calls) {
                    let slot = if kv::val_get(call, "m_material").is_some() {
                        kv::val_get_mut(call, "m_material")
                    } else {
                        kv::val_get_mut(call, "m_pMaterial")
                    };
                    if let Some(node) = slot
                        && let Val::String(current) = &node.val
                        && let Some(next) = remap.get(current)
                    {
                        node.val = Val::String(next.clone());
                    }
                }
            }
        }
    }
}

impl Model {
    /// Reassemble with `replaced` block payloads, `inserted` blocks after block
    /// `after`, and the edited CTRL/DATA documents.
    pub fn assemble_with(
        &self,
        inserted: &[([u8; 4], Vec<u8>)],
        after: usize,
        replaced: &std::collections::BTreeMap<usize, Vec<u8>>,
    ) -> Result<Vec<u8>> {
        let mut items = Vec::with_capacity(self.blocks.items.len() + inserted.len());
        for (i, (kind, payload)) in self.blocks.items.iter().enumerate() {
            let payload = match kind {
                b"CTRL" => kv::encode(&self.ctrl)?,
                b"DATA" => kv::encode(&self.data)?,
                _ => replaced.get(&i).cloned().unwrap_or_else(|| payload.clone()),
            };
            items.push((*kind, payload));
            if i == after {
                items.extend(inserted.iter().cloned());
            }
        }
        Blocks {
            version: self.blocks.version,
            items,
        }
        .assemble()
    }
}
