//! Live `PHYS` (`m_pFeModel`) cloth simulation across skins in a skin set.
//!
//! Each skin that uses simulated cloth or jiggle bones receives its own copy of
//! the model's `FeModel` (up to [`MAX_CLOTH_NODES`]):
//! - Static skeleton driver bones (`pelvis`, `spine_0`, ...) are bound to that
//!   skin's constrained `<bone>_dmm<k>` copies, so when the skin is hidden
//!   (`dmm_holder<k>` drops to `z = -50_000`), `vphysics2` moves its cloth out
//!   of view cleanly while the active skin simulates at full fidelity.
//! - Dynamic output bones (`$cloth_*`, `tail_3`, `tie_1`, `chain_*`, ...) are
//!   bound to un-constrained `<bone>_dmm<k>` bones parented under
//!   `dmm_holder<k>`, so static previews hide inactive skins and `vphysics2`
//!   writes live simulated poses directly to them in game.
use super::{
    constraints::bone_hash,
    kv::{self, invalid},
};
use crate::{
    error::Result,
    source2::kv3::{
        node,
        wire::{Node, Val},
    },
};
use std::collections::{BTreeSet, HashMap};

/// Soft cap on merged `FeModel` node count to keep CPU cloth simulation fast.
/// Heroes beyond this cap keep live cloth for the highest-priority skins in
/// cycle order and fall back to rigid `PHYS`-guided anchoring for the rest.
pub(super) const MAX_CLOTH_NODES: usize = 1536;

const SENTINEL_U16: usize = u16::MAX as usize;
const CLOTH_PREFIX: &str = "$cloth";

/// Metadata extracted from stock `PHYS` (`m_pFeModel`) before rewriting.
#[derive(Debug, Clone, Default)]
pub(super) struct ClothInfo {
    pub node_count: usize,
    /// Model skeleton bone indices read as static drivers/colliders by `FeModel`.
    pub driver_bones: BTreeSet<usize>,
    /// Model skeleton bone indices written as simulated cloth/jiggle outputs.
    pub sim_bones: BTreeSet<usize>,
    /// Whether `m_pFeModel` contains raw/opaque tables that only support single-skin
    /// live cloth (no multi-skin merge).
    pub can_merge: bool,
}

fn ctrl_name_str(val: &Val) -> String {
    match val {
        Val::String(s) => s.clone(),
        Val::Blob(bytes) => {
            let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
            String::from_utf8_lossy(&bytes[..end]).into_owned()
        }
        _ => String::new(),
    }
}

fn read_ctrl_names(fe: &Node) -> Vec<String> {
    let Some(ctrl) = kv::val_get(&fe.val, "m_CtrlName") else {
        return Vec::new();
    };
    kv::elements(ctrl)
        .into_iter()
        .map(|(_, val)| ctrl_name_str(val))
        .collect()
}

fn read_offset_children(fe: &Node) -> BTreeSet<usize> {
    let mut out = BTreeSet::new();
    let Some(offsets) = kv::val_get(&fe.val, "m_CtrlOffsets") else {
        return out;
    };
    for (_, entry) in kv::elements(offsets) {
        if let Some(child) = kv::val_get(entry, "nCtrlChild")
            && let Ok(idx) = kv::as_int(child)
            && let Ok(u) = usize::try_from(idx)
        {
            out.insert(u);
        }
    }
    out
}

fn field_non_empty(fe: &Node, key: &str) -> bool {
    kv::val_get(&fe.val, key).is_some_and(|n| kv::len(n) > 0)
}

/// Inspect stock `PHYS` (`m_pFeModel`) to classify skeleton driver bones vs
/// simulated cloth/jiggle output bones.
pub(super) fn inspect(phys: Option<&[u8]>, bone_names: &[String]) -> ClothInfo {
    let Some(bytes) = phys else {
        return ClothInfo::default();
    };
    let Ok(doc) = kv::decode(bytes) else {
        return ClothInfo::default();
    };
    let Some(fe) = kv::val_get(&doc.root.val, "m_pFeModel") else {
        return ClothInfo::default();
    };
    let node_count = kv::val_get(&fe.val, "m_nNodeCount")
        .and_then(|n| kv::as_int(n).ok())
        .and_then(|n| usize::try_from(n).ok())
        .unwrap_or(0);
    let static_count = kv::val_get(&fe.val, "m_nStaticNodes")
        .and_then(|n| kv::as_int(n).ok())
        .and_then(|n| usize::try_from(n).ok())
        .unwrap_or(0);
    if node_count == 0 || static_count >= node_count {
        return ClothInfo::default();
    }
    let ctrl_names = read_ctrl_names(fe);
    if ctrl_names.len() < node_count {
        return ClothInfo::default();
    }
    let offset_children = read_offset_children(fe);
    let model_index: HashMap<&str, usize> = bone_names
        .iter()
        .enumerate()
        .map(|(i, name)| (name.as_str(), i))
        .collect();

    let mut driver_bones = BTreeSet::new();
    let mut sim_bones = BTreeSet::new();
    for (i, name) in ctrl_names.iter().enumerate().take(node_count) {
        let Some(&bone_idx) = model_index.get(name.as_str()) else {
            continue;
        };
        if i < static_count && !name.starts_with(CLOTH_PREFIX) && !offset_children.contains(&i) {
            driver_bones.insert(bone_idx);
        } else {
            sim_bones.insert(bone_idx);
        }
    }

    // Raw bytecode / vertex-map / morph-layer tables use opaque internal indices;
    // keep those heroes on single-skin live cloth rather than guessing their offsets.
    let has_opaque_tables = [
        "m_AntiTunnelBytecode",
        "m_AntiTunnelProbes",
        "m_AntiTunnelTargetNodes",
        "m_VertexMaps",
        "m_VertexMapValues",
        "m_MorphLayers",
        "m_MorphSetData",
        "m_SelfCollisionLayers",
    ]
    .iter()
    .any(|key| field_non_empty(fe, key));

    let dyn_count = node_count - static_count;
    let tree_ok = kv::val_get(&fe.val, "m_TreeChildren")
        .is_none_or(|n| kv::len(n) == 0 || kv::len(n) + 1 == dyn_count);

    ClothInfo {
        node_count,
        driver_bones,
        sim_bones,
        can_merge: !has_opaque_tables && tree_ok,
    }
}

/// Choose which skins (in priority order, e.g. `cycle`) receive live `FeModel`
/// simulation within [`MAX_CLOTH_NODES`].
pub(super) fn select_live_skins(
    info: &ClothInfo,
    cycle: &[usize],
    skin_uses_cloth: &HashMap<usize, bool>,
) -> Vec<usize> {
    if info.node_count == 0 || info.sim_bones.is_empty() {
        return Vec::new();
    }
    let mut selected = Vec::new();
    for &skin in cycle {
        if !skin_uses_cloth.get(&skin).copied().unwrap_or(false) {
            continue;
        }
        if !selected.is_empty()
            && (!info.can_merge || (selected.len() + 1) * info.node_count > MAX_CLOTH_NODES)
        {
            break;
        }
        selected.push(skin);
    }
    selected
}

/// Rewrite stock `PHYS` (`m_pFeModel`) so every skin in `live_skins` runs live
/// cloth simulation against its own `<bone>_dmm<k>` driver and output bones.
pub(super) fn build_phys(
    phys_raw: &[u8],
    bone_names: &[String],
    live_skins: &[usize],
) -> Result<Vec<u8>> {
    if live_skins.is_empty() {
        return Ok(phys_raw.to_vec());
    }
    let mut doc = kv::decode(phys_raw)?;
    let fe = kv::get_mut(&mut doc.root, "m_pFeModel")?;
    let skel_set: BTreeSet<&str> = bone_names.iter().map(String::as_str).collect();
    if live_skins.len() == 1 {
        rebind_single_skin(fe, &skel_set, live_skins[0])?;
    } else {
        merge_skins(fe, live_skins)?;
    }
    kv::encode(&doc)
}

/// Zero-structural-change single-skin rebind: rename only the skeleton-bound
/// `m_CtrlName` entries to `<name>_dmm<skin>` and recompute their `m_CtrlHash`.
fn rebind_single_skin(fe: &mut Node, skel_set: &BTreeSet<&str>, skin: usize) -> Result<()> {
    let names = read_ctrl_names(fe);
    let ctrl_names = kv::get_mut(fe, "m_CtrlName")?;
    let mut updated_hashes: Vec<(usize, u32)> = Vec::new();
    for (i, (_, val)) in kv::elements_mut(ctrl_names).into_iter().enumerate() {
        let Some(old) = names.get(i) else {
            break;
        };
        if !skel_set.contains(old.as_str()) {
            continue;
        }
        let next = format!("{old}_dmm{skin}");
        updated_hashes.push((i, bone_hash(&next)));
        match val {
            Val::String(s) => *s = next,
            Val::Blob(b) => {
                let mut bytes = next.into_bytes();
                bytes.push(0);
                *b = bytes;
            }
            _ => {}
        }
    }
    if let Some(hashes) = kv::val_get_mut(&mut fe.val, "m_CtrlHash") {
        for (i, hash) in updated_hashes {
            kv::set_element_int(hashes, i, i64::from(hash))?;
        }
    }
    Ok(())
}

/// Band layout for merging `M` copies of a `PhysFeModelDesc_t` while keeping
/// `[rot_lock_static | other_static | normal_dyn | pos_driven_dyn]` contiguous.
struct MergeLayout {
    copies: usize,
    n: usize,
    r: usize,
    s: usize,
    p: usize,
    d: usize,
}

impl MergeLayout {
    fn remap(&self, copy: usize, old: usize) -> usize {
        if old >= self.n {
            return old;
        }
        if old < self.r {
            copy * self.r + old
        } else if old < self.s {
            self.copies * self.r + copy * (self.s - self.r) + (old - self.r)
        } else if old < self.p {
            self.copies * self.s + copy * (self.p - self.s) + (old - self.s)
        } else {
            self.copies * self.p + copy * (self.n - self.p) + (old - self.p)
        }
    }

    fn dyn_remap(&self, copy: usize, old_dyn: usize) -> usize {
        self.remap(copy, self.s + old_dyn) - self.copies * self.s
    }

    fn bands(&self) -> [std::ops::Range<usize>; 4] {
        [0..self.r, self.r..self.s, self.s..self.p, self.p..self.n]
    }
}

/// Merge `live_skins.len()` copies of stock `m_pFeModel` into one valid
/// `PhysFeModelDesc_t`, remapping every scalar, SIMD, collider, and BVH index.
fn merge_skins(fe: &mut Node, live_skins: &[usize]) -> Result<()> {
    let m = live_skins.len();
    let n = usize::try_from(kv::as_int(kv::get(fe, "m_nNodeCount")?)?)
        .map_err(|_| invalid("Invalid m_nNodeCount"))?;
    let s = usize::try_from(kv::as_int(kv::get(fe, "m_nStaticNodes")?)?)
        .map_err(|_| invalid("Invalid m_nStaticNodes"))?;
    let r = kv::val_get(&fe.val, "m_nRotLockStaticNodes")
        .and_then(|v| kv::as_int(v).ok())
        .and_then(|v| usize::try_from(v).ok())
        .unwrap_or(0)
        .min(s);
    let p = kv::val_get(&fe.val, "m_nFirstPositionDrivenNode")
        .and_then(|v| kv::as_int(v).ok())
        .and_then(|v| usize::try_from(v).ok())
        .unwrap_or(n)
        .clamp(s, n);
    if n * m > SENTINEL_U16 {
        return Err(invalid("Merged cloth node count exceeds u16 limit"));
    }
    let layout = MergeLayout {
        copies: m,
        n,
        r,
        s,
        p,
        d: n - s,
    };

    // Snapshot original array lengths needed for secondary index shifts.
    let orig_fit_weights = kv::val_get(&fe.val, "m_FitWeights").map_or(0, kv::len);
    if orig_fit_weights > SENTINEL_U16 / m {
        return Err(invalid("Merged cloth fit weight count exceeds u16 limit"));
    }
    let orig_world_nodes = kv::val_get(&fe.val, "m_WorldCollisionNodes").map_or(0, kv::len);
    let orig_capsules = kv::val_get(&fe.val, "m_TaperedCapsuleRigids").map_or(0, kv::len);
    let orig_spheres = kv::val_get(&fe.val, "m_SphereRigids").map_or(0, kv::len);
    let orig_boxes = kv::val_get(&fe.val, "m_BoxRigids").map_or(0, kv::len);
    let orig_sdfs = kv::val_get(&fe.val, "m_SDFRigids").map_or(0, kv::len);
    let orig_planes = kv::val_get(&fe.val, "m_CollisionPlanes").map_or(0, kv::len);

    // 1. Update scalar node counts.
    set_scaled_uint(fe, "m_nNodeCount", n * m);
    set_scaled_uint(fe, "m_nStaticNodes", s * m);
    if kv::val_get(&fe.val, "m_nRotLockStaticNodes").is_some() {
        set_scaled_uint(fe, "m_nRotLockStaticNodes", r * m);
    }
    if kv::val_get(&fe.val, "m_nFirstPositionDrivenNode").is_some() {
        set_scaled_uint(fe, "m_nFirstPositionDrivenNode", p * m);
    }
    if let Some(node) = kv::val_get_mut(&mut fe.val, "m_nRopeCount")
        && let Ok(v) = kv::as_int(node)
        && v > 0
    {
        kv::set_int(node, v * m as i64);
    }

    // 2. Per-node arrays (reordered by the 4 static/dynamic bands).
    let src_names = read_ctrl_names(fe);
    let mut merged_names = Vec::with_capacity(n * m);
    let mut merged_hashes = Vec::with_capacity(n * m);
    for band in layout.bands() {
        for &skin in live_skins {
            for u in band.clone() {
                let next = format!("{}_dmm{skin}", src_names[u]);
                merged_hashes.push(bone_hash(&next));
                merged_names.push(next);
            }
        }
    }
    replace_strings(kv::get_mut(fe, "m_CtrlName")?, merged_names)?;
    if let Some(hashes) = kv::val_get_mut(&mut fe.val, "m_CtrlHash") {
        replace_ints(hashes, merged_hashes.into_iter().map(i64::from).collect())?;
    }
    for key in ["m_InitPose", "m_NodeInvMasses", "m_NodeIntegrator"] {
        if let Some(arr) = kv::val_get_mut(&mut fe.val, key)
            && kv::len(arr) == n
        {
            expand_by_bands(arr, &layout.bands(), m)?;
        }
    }
    if let Some(parents) = kv::val_get_mut(&mut fe.val, "m_SkelParents")
        && kv::len(parents) == n
    {
        let orig = kv::ints(parents)?;
        let mut out = Vec::with_capacity(n * m);
        for band in layout.bands() {
            for copy in 0..m {
                for u in band.clone() {
                    let parent = orig[u];
                    let mapped = usize::try_from(parent)
                        .ok()
                        .filter(|&pu| pu < n)
                        .map_or(parent, |pu| layout.remap(copy, pu) as i64);
                    out.push(mapped);
                }
            }
        }
        replace_ints(parents, out)?;
    }

    // 3. Per-dynamic-node arrays (`len == d`, partitioned into Band 2 + Band 3).
    let dyn_bands = [0..(p - s), (p - s)..(n - s)];
    for key in [
        "m_NodeCollisionRadii",
        "m_DynNodeFriction",
        "m_DynNodeVertexSet",
    ] {
        if let Some(arr) = kv::val_get_mut(&mut fe.val, key)
            && kv::len(arr) == layout.d
        {
            expand_by_bands(arr, &dyn_bands, m)?;
        }
    }
    if let Some(wind) = kv::val_get_mut(&mut fe.val, "m_DynNodeWindBases")
        && kv::len(wind) == layout.d
    {
        let orig = clone_array_items(wind);
        let mut out = Vec::with_capacity(layout.d * m);
        for band in &dyn_bands {
            for copy in 0..m {
                for u in band.clone() {
                    let mut item = orig[u].clone();
                    remap_node_fields(&mut item, &layout, copy)?;
                    out.push(item);
                }
            }
        }
        replace_array_items(wind, out)?;
    }

    // 4. Plain node-index arrays (`Vec<u16>`).
    for key in [
        "m_Ropes",
        "m_WorldCollisionNodes",
        "m_FreeNodes",
        "m_LockToGoal",
    ] {
        if let Some(arr) = kv::val_get_mut(&mut fe.val, key)
            && kv::len(arr) > 0
        {
            let orig = kv::ints(arr)?;
            let mut out = Vec::with_capacity(orig.len() * m);
            for copy in 0..m {
                for &v in &orig {
                    let mapped = usize::try_from(v).map_or(v, |u| layout.remap(copy, u) as i64);
                    out.push(mapped);
                }
            }
            replace_ints(arr, out)?;
        }
    }

    if let Some(elements) = kv::val_get_mut(&mut fe.val, "m_SourceElems")
        && kv::len(elements) > 0
    {
        merge_source_elements(elements, &layout)?;
    }

    // 5. Partitioned triangle/quad constraint arrays (`Count1` + `Count2` + rest).
    for (array_key, c1_key, c2_key) in [
        ("m_Quads", "m_nQuadCount1", "m_nQuadCount2"),
        ("m_SimdQuads", "m_nSimdQuadCount1", "m_nSimdQuadCount2"),
        ("m_Tris", "m_nTriCount1", "m_nTriCount2"),
        ("m_SimdTris", "m_nSimdTriCount1", "m_nSimdTriCount2"),
    ] {
        merge_partitioned_constraints(fe, array_key, c1_key, c2_key, &layout)?;
    }

    // 6. Standard constraint & collider struct arrays.
    for key in [
        "m_NodeBases",
        "m_SimdNodeBases",
        "m_Rods",
        "m_SimdRods",
        "m_SimdRodsAnim",
        "m_Prisms",
        "m_SimdPrisms",
        "m_PrismVolumes",
        "m_SimdPrismVolumes",
        "m_Twists",
        "m_HingeLimits",
        "m_KelagerBends",
        "m_CtrlOffsets",
        "m_CtrlSoftOffsets",
        "m_CtrlOsOffsets",
        "m_LockToParent",
        "m_ReverseOffsets",
        "m_AnimStrayRadii",
        "m_SimdAnimStrayRadii",
        "m_TaperedCapsuleRigids",
        "m_SphereRigids",
        "m_BoxRigids",
        "m_TaperedCapsuleStretches",
        "m_SDFRigids",
        "m_CollisionPlanes",
        "m_FollowNodes",
        "m_SpringIntegrator",
        "m_SimdSpringIntegrator",
        "m_LegacyStretchForce",
        "m_GoalDampedSpringIntegrators",
        "m_LocalForce",
        "m_LocalRotation",
        "m_AxialEdges",
        "m_NodeStrayBoxes",
        "m_JiggleBones",
        "m_DynKinLinks",
        "m_BoneMergeLinks",
        "m_FitMatrices",
        "m_FitWeights",
    ] {
        if let Some(arr) = kv::val_get_mut(&mut fe.val, key)
            && kv::len(arr) > 0
        {
            let orig = clone_array_items(arr);
            let mut out = Vec::with_capacity(orig.len() * m);
            for copy in 0..m {
                for src in &orig {
                    let mut item = src.clone();
                    remap_node_fields(&mut item, &layout, copy)?;
                    if key == "m_FitMatrices" {
                        // Both boundaries are absolute offsets into the shared weight table.
                        for field in ["nBeginDynamic", "nEnd"] {
                            let offset = kv::get_mut(&mut item, field)?;
                            let value = usize::try_from(kv::as_int(offset)?)
                                .ok()
                                .filter(|&v| v <= orig_fit_weights)
                                .ok_or_else(|| invalid("Invalid cloth fit weight offset"))?;
                            kv::set_int(offset, (value + copy * orig_fit_weights) as i64);
                        }
                    }
                    out.push(item);
                }
            }
            replace_array_items(arr, out)?;
        }
    }

    // 7. Special offset tables.
    if let Some(params) = kv::val_get_mut(&mut fe.val, "m_WorldCollisionParams")
        && kv::len(params) > 0
    {
        let orig = clone_array_items(params);
        let mut out = Vec::with_capacity(orig.len() * m);
        for copy in 0..m {
            let delta = (copy * orig_world_nodes) as i64;
            for src in &orig {
                let mut item = src.clone();
                for field in ["nListBegin", "nListEnd"] {
                    if let Some(node) = kv::val_get_mut(&mut item.val, field)
                        && let Ok(v) = kv::as_int(node)
                    {
                        kv::set_int(node, v + delta);
                    }
                }
                out.push(item);
            }
        }
        replace_array_items(params, out)?;
    }

    if let Some(priorities) = kv::val_get_mut(&mut fe.val, "m_RigidColliderPriorities")
        && kv::len(priorities) > 0
    {
        let orig = clone_array_items(priorities);
        let mut out = Vec::with_capacity(orig.len() * m);
        for copy in 0..m {
            for src in &orig {
                let mut item = src.clone();
                for (field, stride) in [
                    ("m_nTaperedCapsuleRigidIndex", orig_capsules),
                    ("m_nSphereRigidIndex", orig_spheres),
                    ("m_nBoxRigidIndex", orig_boxes),
                    ("m_nSDFRigidIndex", orig_sdfs),
                    ("m_nCollisionPlaneIndex", orig_planes),
                ] {
                    if let Some(node) = kv::val_get_mut(&mut item.val, field)
                        && let Ok(v) = kv::as_int(node)
                        && (v as usize) < stride
                    {
                        kv::set_int(node, v + (copy * stride) as i64);
                    }
                }
                out.push(item);
            }
        }
        replace_array_items(priorities, out)?;
    }

    // 8. Rebuild the merged binary BVH tree over all `M * d` dynamic nodes.
    merge_bvh_tree(fe, &layout)?;
    Ok(())
}

// Four counts precede the node lists, grouped by the number of nodes per element.
fn merge_source_elements(elements: &mut Node, layout: &MergeLayout) -> Result<()> {
    let source = kv::ints(elements)?;
    let (counts, mut payload) = source
        .split_at_checked(4)
        .ok_or_else(|| invalid("Truncated cloth source element header"))?;
    let mut merged = Vec::with_capacity(4 + payload.len() * layout.copies);
    for &count in counts {
        let scaled = count
            .checked_mul(layout.copies as i64)
            .and_then(|v| u16::try_from(v).ok())
            .ok_or_else(|| invalid("Invalid cloth source element count"))?;
        merged.push(i64::from(scaled));
    }
    for (index, &count) in counts.iter().enumerate() {
        let (group, rest) = payload
            .split_at_checked((index + 1) * count as usize)
            .ok_or_else(|| invalid("Truncated cloth source element list"))?;
        for copy in 0..layout.copies {
            for &node in group {
                let node = usize::try_from(node)
                    .ok()
                    .filter(|&v| v < layout.n)
                    .ok_or_else(|| invalid("Invalid cloth source element node"))?;
                merged.push(layout.remap(copy, node) as i64);
            }
        }
        payload = rest;
    }
    if !payload.is_empty() {
        return Err(invalid("Unexpected trailing cloth source elements"));
    }
    replace_ints(elements, merged)
}

fn merge_partitioned_constraints(
    fe: &mut Node,
    array_key: &str,
    c1_key: &str,
    c2_key: &str,
    layout: &MergeLayout,
) -> Result<()> {
    let len = kv::val_get(&fe.val, array_key).map_or(0, kv::len);
    if len == 0 {
        return Ok(());
    }
    let c1 = kv::val_get(&fe.val, c1_key)
        .and_then(|v| kv::as_int(v).ok())
        .and_then(|v| usize::try_from(v).ok())
        .unwrap_or(0)
        .min(len);
    let c2 = kv::val_get(&fe.val, c2_key)
        .and_then(|v| kv::as_int(v).ok())
        .and_then(|v| usize::try_from(v).ok())
        .unwrap_or(0)
        .min(len - c1);
    let sections = [0..c1, c1..(c1 + c2), (c1 + c2)..len];
    let arr = kv::get_mut(fe, array_key)?;
    let orig = clone_array_items(arr);
    let mut out = Vec::with_capacity(len * layout.copies);
    for section in sections {
        for copy in 0..layout.copies {
            for i in section.clone() {
                let mut item = orig[i].clone();
                remap_node_fields(&mut item, layout, copy)?;
                out.push(item);
            }
        }
    }
    replace_array_items(arr, out)?;
    if c1 > 0 {
        set_scaled_uint(fe, c1_key, c1 * layout.copies);
    }
    if c2 > 0 {
        set_scaled_uint(fe, c2_key, c2 * layout.copies);
    }
    Ok(())
}

/// Union `M` identical dynamic-node BVH subtrees into one balanced binary tree.
fn merge_bvh_tree(fe: &mut Node, layout: &MergeLayout) -> Result<()> {
    let Some(children_node) = kv::val_get(&fe.val, "m_TreeChildren") else {
        return Ok(());
    };
    let orig_internal = kv::len(children_node);
    if layout.d == 0 || (orig_internal == 0 && layout.d != 1) {
        return Ok(());
    }
    let orig_children = clone_array_items(children_node);
    let orig_masks = kv::val_get(&fe.val, "m_TreeCollisionMasks")
        .and_then(|n| kv::ints(n).ok())
        .unwrap_or_default();
    let d = layout.d;
    let d_total = d * layout.copies;
    let total_internal = d_total - 1;
    let total_tree = d_total + total_internal;

    let tree_remap = |copy: usize, old_idx: usize| -> usize {
        if old_idx < d {
            layout.dyn_remap(copy, old_idx)
        } else {
            d_total + copy * orig_internal + (old_idx - d)
        }
    };

    let mut new_children: Vec<Node> = Vec::with_capacity(total_internal);
    let mut new_masks: Vec<i64> = vec![0xFFFF; total_tree];
    // Populate leaf collision masks.
    if orig_masks.len() >= d {
        for copy in 0..layout.copies {
            for leaf in 0..d {
                new_masks[layout.dyn_remap(copy, leaf)] = orig_masks[leaf];
            }
        }
    }
    // Remap each copy's internal nodes.
    let mut subtree_roots: Vec<usize> = Vec::with_capacity(layout.copies);
    for copy in 0..layout.copies {
        for (j, src) in orig_children.iter().enumerate() {
            let mut item = src.clone();
            let pair = kv::ints(kv::get(&item, "nChild")?)?;
            if pair.len() != 2 {
                return Err(invalid("FeModel m_TreeChildren entry is not a pair"));
            }
            let c0 = tree_remap(copy, pair[0] as usize);
            let c1 = tree_remap(copy, pair[1] as usize);
            let child_arr = kv::get_mut(&mut item, "nChild")?;
            kv::set_element_int(child_arr, 0, c0 as i64)?;
            kv::set_element_int(child_arr, 1, c1 as i64)?;
            let my_tree_idx = d_total + copy * orig_internal + j;
            new_masks[my_tree_idx] = new_masks[c0] | new_masks[c1];
            new_children.push(item);
        }
        let root = if orig_internal == 0 {
            layout.dyn_remap(copy, 0)
        } else {
            d_total + copy * orig_internal + (orig_internal - 1)
        };
        subtree_roots.push(root);
    }

    // Join the `M` subtree roots pairwise into a single balanced root.
    // A one-leaf tree has no internal node to use as a template.
    let template = orig_children.first().cloned().unwrap_or_else(|| {
        kv::object(vec![(
            "nChild",
            Node {
                tag: node::ARRAY_TYPE_AUXILIARY_BUFFER,
                flag: None,
                val: Val::Typed {
                    sub: node::UINT32,
                    sub_flag: None,
                    items: vec![Val::UInt(0), Val::UInt(0)],
                },
            },
        )])
    });
    let mut level = subtree_roots;
    let mut extra_depth = 0usize;
    while level.len() > 1 {
        let mut next_level = Vec::with_capacity(level.len().div_ceil(2));
        let mut i = 0;
        while i + 1 < level.len() {
            let c0 = level[i];
            let c1 = level[i + 1];
            let my_tree_idx = d_total + new_children.len();
            let mut entry = template.clone();
            let child_arr = kv::get_mut(&mut entry, "nChild")?;
            kv::set_element_int(child_arr, 0, c0 as i64)?;
            kv::set_element_int(child_arr, 1, c1 as i64)?;
            new_masks[my_tree_idx] = new_masks[c0] | new_masks[c1];
            new_children.push(entry);
            next_level.push(my_tree_idx);
            i += 2;
        }
        if i < level.len() {
            next_level.push(level[i]);
        }
        level = next_level;
        extra_depth += 1;
    }

    // Derive `m_TreeParents` directly from `new_children`.
    let mut new_parents: Vec<i64> = vec![SENTINEL_U16 as i64; total_tree];
    for (j, entry) in new_children.iter().enumerate() {
        let parent_id = (d_total + j) as i64;
        let pair = kv::ints(kv::get(entry, "nChild")?)?;
        new_parents[pair[0] as usize] = parent_id;
        new_parents[pair[1] as usize] = parent_id;
    }

    replace_array_items(kv::get_mut(fe, "m_TreeChildren")?, new_children)?;
    if let Some(parents) = kv::val_get_mut(&mut fe.val, "m_TreeParents") {
        replace_ints(parents, new_parents)?;
    }
    if let Some(masks) = kv::val_get_mut(&mut fe.val, "m_TreeCollisionMasks") {
        replace_ints(masks, new_masks)?;
    }
    if let Some(depth) = kv::val_get_mut(&mut fe.val, "m_nTreeDepth")
        && let Ok(v) = kv::as_int(depth)
    {
        kv::set_int(depth, v + extra_depth as i64);
    }
    Ok(())
}

/// Remap every FeModel node-index field inside a constraint/collider KV3 object.
fn remap_node_fields(item: &mut Node, layout: &MergeLayout, copy: usize) -> Result<()> {
    const NODE_FIELDS: &[&str] = &[
        "nNode",
        "nNodeX0",
        "nNodeX1",
        "nNodeY0",
        "nNodeY1",
        "nNodeOrient",
        "nNodeEnd",
        "nCtrlParent",
        "nCtrlChild",
        "nParentNode",
        "nChildNode",
        "nBoneCtrl",
        "nTargetNode",
        "nParent",
        "nChild",
    ];
    let Val::Object(members) = &mut item.val else {
        return Ok(());
    };
    for (key, value) in members {
        if NODE_FIELDS.contains(&key.as_str()) {
            remap_index_tree(value, layout, copy)?;
        }
    }
    Ok(())
}

/// Remap either a single integer node index or an arbitrarily nested array of
/// node indices (covering both scalar `[u16; 2]` and SIMD `[[u16; 4]; 2]`).
fn remap_index_tree(node: &mut Node, layout: &MergeLayout, copy: usize) -> Result<()> {
    match &mut node.val {
        Val::Array(items) => {
            for child in items {
                remap_index_tree(child, layout, copy)?;
            }
        }
        Val::Typed { sub, items, .. } => {
            let sub = *sub;
            for item in items {
                remap_typed_val(sub, item, layout, copy)?;
            }
        }
        _ => {
            if let Ok(v) = kv::as_int(node)
                && let Ok(u) = usize::try_from(v)
                && u < layout.n
            {
                kv::set_int(node, layout.remap(copy, u) as i64);
            }
        }
    }
    Ok(())
}

fn remap_typed_val(sub: u8, val: &mut Val, layout: &MergeLayout, copy: usize) -> Result<()> {
    match val {
        Val::Array(items) => {
            for child in items {
                remap_index_tree(child, layout, copy)?;
            }
        }
        Val::Typed {
            sub: inner_sub,
            items,
            ..
        } => {
            let inner_sub = *inner_sub;
            for item in items {
                remap_typed_val(inner_sub, item, layout, copy)?;
            }
        }
        _ => {
            if let Some(v) = kv::tag_int(sub, val)
                && let Ok(u) = usize::try_from(v)
                && u < layout.n
            {
                kv::set_typed_int(sub, val, layout.remap(copy, u) as i64);
            }
        }
    }
    Ok(())
}

fn set_scaled_uint(fe: &mut Node, key: &str, value: usize) {
    if let Some(node) = kv::val_get_mut(&mut fe.val, key) {
        kv::set_int(node, value as i64);
    }
}

fn clone_array_items(array: &Node) -> Vec<Node> {
    (0..kv::len(array))
        .filter_map(|i| kv::element(array, i).ok())
        .collect()
}

fn replace_array_items(array: &mut Node, items: Vec<Node>) -> Result<()> {
    match &mut array.val {
        Val::Array(current) => *current = items,
        Val::Typed { items: current, .. } => {
            *current = items.into_iter().map(|n| n.val).collect();
        }
        _ => return Err(invalid("Expected array in m_pFeModel")),
    }
    kv::fix_framing(array);
    Ok(())
}

fn replace_strings(array: &mut Node, values: Vec<String>) -> Result<()> {
    match &mut array.val {
        Val::Array(current) => {
            *current = values.into_iter().map(|s| kv::string(&s)).collect();
        }
        Val::Typed {
            sub,
            items: current,
            ..
        } => {
            if *sub == node::BINARY_BLOB {
                *current = values
                    .into_iter()
                    .map(|s| {
                        let mut b = s.into_bytes();
                        b.push(0);
                        Val::Blob(b)
                    })
                    .collect();
            } else {
                *current = values.into_iter().map(Val::String).collect();
            }
        }
        _ => return Err(invalid("Expected string array in m_pFeModel")),
    }
    kv::fix_framing(array);
    Ok(())
}

fn replace_ints(array: &mut Node, values: Vec<i64>) -> Result<()> {
    match &mut array.val {
        Val::Array(current) => {
            *current = values.into_iter().map(kv::int).collect();
        }
        Val::Typed {
            sub,
            items: current,
            ..
        } => {
            let sub = *sub;
            *current = values
                .into_iter()
                .map(|v| {
                    let mut val = Val::Int(0);
                    kv::set_typed_int(sub, &mut val, v);
                    val
                })
                .collect();
        }
        _ => return Err(invalid("Expected integer array in m_pFeModel")),
    }
    kv::fix_framing(array);
    Ok(())
}

fn expand_by_bands(
    array: &mut Node,
    bands: &[std::ops::Range<usize>],
    copies: usize,
) -> Result<()> {
    let orig = clone_array_items(array);
    let mut out = Vec::with_capacity(orig.len() * copies);
    for band in bands {
        for _ in 0..copies {
            for u in band.clone() {
                out.push(orig[u].clone());
            }
        }
    }
    replace_array_items(array, out)
}
