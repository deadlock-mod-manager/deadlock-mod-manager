//! Per-skin constraint-driven rigs.
//!
//! Each skin adds only a single animated gate bone (`dmm_gate<k>`) to `vnmskel`,
//! plus a model-only holder bone (`dmm_holder<k>`) and flat model-only copies
//! (`<bone>_dmm<k>`) parented under that holder. `BoneConstraintList` drives
//! each copy from its original bone (after animation, IK, look-at, and stock
//! twist/helper constraints), and a final `CParentConstraint` per skin drives
//! `dmm_holder<k>` from `dmm_gate<k>`.
//!
//! When a skin is active, its gate matches `root_motion` so the holder delta is
//! identity and every copy stays at its original bone's world pose. When hidden,
//! the gate collapses to scale 0 far below the map and the holder propagates
//! that zero-scale delta across every copy in one point — zero slivers, and
//! only 1 animation bone per skin.
//!
//! Cloth particles are simulated in place of animation, so vertices skinned to
//! cloth are re-anchored rigidly to the nearest animated body bone.
use super::{
    cloth::ClothInfo,
    kv::{self, invalid},
    math::{Transform, distance},
};
use crate::{
    error::Result,
    source2::kv3::wire::{Document, Node, Val},
};
use std::collections::{BTreeMap, BTreeSet, HashMap};

pub(super) const ROOT: &str = "root_motion";
pub(super) const GATES_MASK: &str = "DMM_SkinGates";
const CLOTH_PREFIX: &str = "$cloth";
/// Mesh + vertex LOD0-3 usage. The engine skips bones (and their subtrees)
/// without it.
const VERTEX_FLAGS: i64 = 0x3C80;
/// Cloth/physics usage flag present on `$cloth_*` and simulated jiggle bones.
const CLOTH_FLAG: i64 = 0x08;
/// Animated and constraint-driven bits.
const ANIMATED_FLAG: i64 = 0x40;
const CONSTRAINT_FLAG: i64 = 0x40_0000;
const KEEP_FLAGS: i64 = ANIMATED_FLAG | CONSTRAINT_FLAG;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum NewBone {
    Gate { skin: usize },
}

pub(super) fn gate_pose(skin: usize, selected: usize) -> Transform {
    if skin == selected {
        return Transform::IDENTITY;
    }
    Transform {
        pos: [0., 0., -50_000.],
        scale: 0.,
        ..Transform::IDENTITY
    }
}

pub(super) struct SkinRig {
    pub gate_name: String,
    pub holder_name: String,
}

pub(super) struct Skeletons {
    pub names: Vec<String>,
    pub parents: Vec<i64>,
    root_model: usize,
    root_vnm: usize,
    nm_ms: Vec<Transform>,
    pub default_skin: usize,
    rest: Vec<Transform>,
    /// Cloth particle -> body bone its vertices ride when not live-simulated.
    cloth_anchor: HashMap<usize, usize>,
    /// Stock `PHYS` (`m_pFeModel`) driver/simulated bone classification.
    cloth_info: ClothInfo,
    /// Skins whose cloth/jiggle bones are driven live by `PHYS` (`m_pFeModel`).
    live_cloth_skins: BTreeSet<usize>,
    pub n_vnm_original: usize,
    /// (skin, original model bone) -> model bone index of the copy.
    pub copies: HashMap<(usize, usize), usize>,
    /// Original model bone -> every skin copy name that mirrors it.
    pub copies_by_source: BTreeMap<usize, Vec<String>>,
    pub skins: Vec<SkinRig>,
    /// Added vnmskel bones in skeleton (and clip track) order (one gate per skin).
    pub new_vnm: Vec<NewBone>,
}

fn pose(values: &[f64]) -> Result<Transform> {
    let &[x, y, z, scale, qx, qy, qz, qw] = values else {
        return Err(invalid("Skeleton pose is not 8 numbers"));
    };
    Ok(Transform {
        pos: [x, y, z],
        scale,
        rot: [qx, qy, qz, qw],
    })
}

fn nm_pose(transform: Transform) -> [f64; 8] {
    let [x, y, z] = transform.pos;
    let [qx, qy, qz, qw] = transform.rot;
    [x, y, z, transform.scale, qx, qy, qz, qw]
}

fn local_of(ms: &Node, b: usize) -> Result<Transform> {
    Ok(Transform {
        pos: kv::floats(&kv::element(kv::get(ms, "m_bonePosParent")?, b)?)?
            .try_into()
            .map_err(|_| invalid("Expected a 3-vector"))?,
        rot: kv::floats(&kv::element(kv::get(ms, "m_boneRotParent")?, b)?)?
            .try_into()
            .map_err(|_| invalid("Expected a quaternion"))?,
        scale: kv::floats(kv::get(ms, "m_boneScaleParent")?)?[b],
    })
}

/// Whether a bone name belongs to a limb extremity, appendage, or secondary
/// prop that cloth / unmatched donor bones should avoid anchoring to when a
/// core torso/pelvis/thigh bone is available.
pub(super) fn is_non_core_bone(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [
        "arm_",
        "forearm",
        "elbow",
        "wrist",
        "hand",
        "finger",
        "thumb",
        "pinky",
        "index_",
        "middle_",
        "ring_",
        "weapon",
        "gun",
        "book",
        "leg_lower",
        "knee",
        "shin",
        "calf",
        "ankle",
        "foot",
        "toe",
        "tail",
        "tie",
        "hair",
        "pony",
        "braid",
        "cape",
        "coat",
        "skirt",
        "scarf",
        "ribbon",
        "strap",
        "chain",
        "tassel",
        "pouch",
        "holster",
    ]
    .iter()
    .any(|token| lower.contains(token))
}

impl Skeletons {
    pub fn new(
        model: &Document,
        phys: Option<&[u8]>,
        vnmskel: &Document,
        default_skin: usize,
        cloth_info: ClothInfo,
        live_cloth_skins: BTreeSet<usize>,
    ) -> Result<Self> {
        let ms = kv::get(&model.root, "m_modelSkeleton")?;
        let names = kv::texts(kv::get(ms, "m_boneName")?)?;
        let parents = kv::ints(kv::get(ms, "m_nParent")?)?;
        let mut rest: Vec<Transform> = Vec::with_capacity(names.len());
        for (b, &parent) in parents.iter().enumerate() {
            let local = local_of(ms, b)?;
            let world = match usize::try_from(parent) {
                Ok(p) => rest
                    .get(p)
                    .ok_or_else(|| invalid("A bone precedes its parent"))?
                    .then(&local),
                Err(_) => local,
            };
            rest.push(world);
        }
        let k = &vnmskel.root;
        let vnm_names = kv::texts(kv::get(k, "m_boneIDs")?)?;
        let poses = kv::get(k, "m_modelSpaceReferencePose")?;
        let nm_ms = (0..vnm_names.len())
            .map(|i| pose(&kv::floats(&kv::element(poses, i)?)?))
            .collect::<Result<_>>()?;
        let vnm_index: HashMap<String, usize> = vnm_names
            .iter()
            .enumerate()
            .map(|(i, n)| (n.clone(), i))
            .collect();
        let root_model = names
            .iter()
            .position(|n| n == ROOT)
            .ok_or_else(|| invalid("Model has no root_motion bone"))?;
        let root_vnm = *vnm_index
            .get(ROOT)
            .ok_or_else(|| invalid("Animation skeleton has no root_motion"))?;
        let cloth_anchor = cloth_anchors(&names, &parents, &rest, &vnm_index, phys);
        Ok(Self {
            n_vnm_original: vnm_names.len(),
            nm_ms,
            default_skin,
            names,
            parents,
            root_model,
            root_vnm,
            rest,
            cloth_anchor,
            cloth_info,
            live_cloth_skins,
            copies: HashMap::new(),
            copies_by_source: BTreeMap::new(),
            skins: Vec::new(),
            new_vnm: Vec::new(),
        })
    }

    /// The bone a mesh vertex skinned to `bone` follows when not live-simulated.
    pub fn anchor(&self, bone: usize) -> usize {
        self.cloth_anchor.get(&bone).copied().unwrap_or(bone)
    }

    pub fn is_cloth(&self, bone: usize) -> bool {
        self.cloth_anchor.contains_key(&bone)
    }

    fn is_live_sim(&self, skin: usize, bone: usize) -> bool {
        self.live_cloth_skins.contains(&skin) && self.cloth_info.sim_bones.contains(&bone)
    }

    /// Add skin `skin`'s animated gate, model-only holder, and flat model-only
    /// copies of `used` bones under that holder.
    pub fn add_skin(
        &mut self,
        model: &mut Document,
        vnmskel: &mut Document,
        skin: usize,
        used: &[usize],
    ) -> Result<()> {
        if self.skins.len() != skin {
            return Err(invalid("Skins must be added in order"));
        }
        let gate_name = format!("dmm_gate{skin}");
        let holder_name = format!("dmm_holder{skin}");
        let root = self.root_model;
        let root_vnm = self.root_vnm;

        // A remote pose can omit the client-only gate tracks. Both skeletons
        // must then show the same single skin as the default clip.
        let gate = gate_pose(skin, self.default_skin);
        add_model_bone(
            model,
            &gate_name,
            root as i64,
            root,
            ANIMATED_FLAG | VERTEX_FLAGS,
            &gate,
        )?;
        self.add_vnm_bone(
            vnmskel,
            &gate_name,
            root_vnm as i64,
            nm_pose(gate),
            nm_pose(self.nm_ms[root_vnm].then(&gate)),
            NewBone::Gate { skin },
        )?;

        let holder = add_model_bone(
            model,
            &holder_name,
            root as i64,
            root,
            VERTEX_FLAGS | CONSTRAINT_FLAG,
            &Transform::IDENTITY,
        )?;
        self.skins.push(SkinRig {
            gate_name,
            holder_name,
        });

        let live_cloth = self.live_cloth_skins.contains(&skin);
        let mut needed: BTreeSet<usize> = BTreeSet::new();
        for &b in used {
            if live_cloth && self.cloth_info.sim_bones.contains(&b) {
                continue;
            }
            needed.insert(self.anchor(b));
        }
        if live_cloth {
            // Every static FeModel driver/collider bone must exist on this skin
            // so `vphysics2` drives and hides its cloth with `dmm_holder<skin>`.
            needed.extend(&self.cloth_info.driver_bones);
        }
        self.ensure_vertex_flags(model, &needed)?;

        let flags = kv::ints(kv::get(
            kv::get(&model.root, "m_modelSkeleton")?,
            "m_nFlag",
        )?)?;
        let root_inv = self.rest[root].inverse();
        for b in needed {
            let name = format!("{}_dmm{skin}", self.names[b]);
            let flag = (flags[b] & KEEP_FLAGS) | VERTEX_FLAGS | CONSTRAINT_FLAG;
            // Rest pose relative to root_motion so bind poses stay identical to the original.
            let local = root_inv.then(&self.rest[b]);
            let new = add_model_bone(model, &name, holder as i64, b, flag, &local)?;
            self.copies.insert((skin, b), new);
            self.copies_by_source.entry(b).or_default().push(name);
        }
        if live_cloth {
            // Simulated cloth/jiggle bones sit under `dmm_holder<skin>` with no
            // `CParentConstraint`: static previews hide inactive skins via the
            // holder, while `vphysics2` writes live simulated poses directly.
            for &b in &self.cloth_info.sim_bones {
                if self.copies.contains_key(&(skin, b)) {
                    continue;
                }
                let name = format!("{}_dmm{skin}", self.names[b]);
                let flag =
                    (flags[b] & !ANIMATED_FLAG) | VERTEX_FLAGS | CLOTH_FLAG | CONSTRAINT_FLAG;
                let local = root_inv.then(&self.rest[b]);
                let new = add_model_bone(model, &name, holder as i64, b, flag, &local)?;
                self.copies.insert((skin, b), new);
            }
        }
        Ok(())
    }

    /// Ensure every original bone targeted by a copy constraint (and its
    /// ancestors) keeps vertex-usage flags so the engine always evaluates it.
    fn ensure_vertex_flags(&self, model: &mut Document, targets: &BTreeSet<usize>) -> Result<()> {
        let mut to_mark = BTreeSet::new();
        for &target in targets {
            let mut cursor = Some(target);
            while let Some(b) = cursor {
                if !to_mark.insert(b) {
                    break;
                }
                cursor = usize::try_from(self.parents[b]).ok();
            }
        }
        let flag_node = kv::get_mut(kv::get_mut(&mut model.root, "m_modelSkeleton")?, "m_nFlag")?;
        let current = kv::ints(flag_node)?;
        for b in to_mark {
            let updated = current[b] | VERTEX_FLAGS;
            if updated != current[b] {
                kv::set_element_int(flag_node, b, updated)?;
            }
        }
        Ok(())
    }

    fn add_vnm_bone(
        &mut self,
        vnmskel: &mut Document,
        name: &str,
        parent: i64,
        parent_space: [f64; 8],
        model_space: [f64; 8],
        kind: NewBone,
    ) -> Result<usize> {
        let k = &mut vnmskel.root;
        let index = kv::push_str(kv::get_mut(k, "m_boneIDs")?, name)?;
        kv::push_int(kv::get_mut(k, "m_parentIndices")?, parent)?;
        kv::push(
            kv::get_mut(k, "m_parentSpaceReferencePose")?,
            kv::doubles(&parent_space),
        )?;
        kv::push(
            kv::get_mut(k, "m_modelSpaceReferencePose")?,
            kv::doubles(&model_space),
        )?;
        self.new_vnm.push(kind);
        Ok(index)
    }

    /// Sample every bone at low LOD and append the gates bone mask.
    pub fn finish(&self, vnmskel: &mut Document) -> Result<()> {
        let k = &mut vnmskel.root;
        let total = kv::len(kv::get(k, "m_boneIDs")?) as i64;
        kv::set_int(kv::get_mut(k, "m_numBonesToSampleAtLowLOD")?, total);
        let masks = kv::get_mut(k, "m_maskDefinitions")?;
        let mut gates = kv::element(masks, 0)?;
        kv::get_mut(&mut gates, "m_ID")?.val = Val::String(GATES_MASK.into());
        {
            let list = kv::get_mut(&mut gates, "m_primaryWeightList")?;
            replace_typed(
                kv::get_mut(list, "m_boneIDs")?,
                self.skins
                    .iter()
                    .map(|s| Val::String(s.gate_name.clone()))
                    .collect(),
            );
            let one = weight_one(kv::get(list, "m_weights")?);
            replace_typed(kv::get_mut(list, "m_weights")?, vec![one; self.skins.len()]);
        }
        if let Some(secondary) = kv::val_get_mut(&mut gates.val, "m_secondaryWeightLists") {
            *secondary = kv::empty_array();
        }
        kv::push(masks, gates)?;
        Ok(())
    }

    /// Point a mesh at a skin's copies: palette entries and MDAT bone names.
    /// Copies rest where their originals do, so bind poses stay valid; cloth
    /// entries take their anchor's bind pose.
    pub fn retarget(
        &self,
        model: &Document,
        mdat: &mut Document,
        palette: &[i64],
        skin: usize,
    ) -> Result<Vec<i64>> {
        let ms = kv::get(&model.root, "m_modelSkeleton")?;
        let all_names = kv::texts(kv::get(ms, "m_boneName")?)?;
        let all_parents = kv::ints(kv::get(ms, "m_nParent")?)?;
        let anchors: Vec<usize> = palette
            .iter()
            .map(|&b| {
                usize::try_from(b)
                    .map(|b| {
                        if self.is_live_sim(skin, b) {
                            b
                        } else {
                            self.anchor(b)
                        }
                    })
                    .map_err(|_| invalid("Negative palette entry"))
            })
            .collect::<Result<_>>()?;
        let out: Vec<i64> = anchors
            .iter()
            .map(|a| {
                self.copies
                    .get(&(skin, *a))
                    .map(|&c| c as i64)
                    .ok_or_else(|| invalid("A mesh uses a bone with no skin copy"))
            })
            .collect::<Result<_>>()?;
        let bones = kv::get_mut(kv::get_mut(&mut mdat.root, "m_skeleton")?, "m_bones")?;
        for (j, (_, bone)) in kv::elements_mut(bones)
            .into_iter()
            .enumerate()
            .take(out.len())
        {
            let target = out[j] as usize;
            if let Some(n) = kv::val_get_mut(bone, "m_boneName") {
                n.val = Val::String(all_names[target].clone());
            }
            if let Some(n) = kv::val_get_mut(bone, "m_parentName")
                && matches!(&n.val, Val::String(s) if !s.is_empty())
            {
                let parent = all_parents[target];
                n.val = Val::String(
                    usize::try_from(parent)
                        .map(|p| all_names[p].clone())
                        .unwrap_or_default(),
                );
            }
            if usize::try_from(palette[j])
                .is_ok_and(|b| self.is_cloth(b) && !self.is_live_sim(skin, b))
                && let Some(bind) = kv::val_get_mut(bone, "m_invBindPose")
            {
                for (i, value) in self.rest[anchors[j]].inverse_bind().into_iter().enumerate() {
                    kv::set_element_f64(bind, i, value)?;
                }
            }
        }
        Ok(out)
    }
}

/// Walk `m_pFeModel` inside the stock `PHYS` block to map each dynamic `$cloth`
/// particle to the static body bone it is actually pinned to via `m_Rods` or
/// `m_SkelParents`.
fn phys_cloth_anchors(
    names: &[String],
    vnm: &HashMap<String, usize>,
    phys: &[u8],
) -> HashMap<usize, usize> {
    let Ok(doc) = kv::decode(phys) else {
        return HashMap::new();
    };
    let Some(fe) = kv::val_get(&doc.root.val, "m_pFeModel") else {
        return HashMap::new();
    };
    let Ok(node_count) = kv::val_get(&fe.val, "m_nNodeCount")
        .and_then(|n| kv::as_int(n).ok())
        .and_then(|n| usize::try_from(n).ok())
        .ok_or(())
    else {
        return HashMap::new();
    };
    if node_count == 0 {
        return HashMap::new();
    }
    let static_count = kv::val_get(&fe.val, "m_nStaticNodes")
        .and_then(|n| kv::as_int(n).ok())
        .and_then(|n| usize::try_from(n).ok())
        .unwrap_or(0);
    let Some(ctrl_node) = kv::val_get(&fe.val, "m_CtrlName") else {
        return HashMap::new();
    };
    let ctrl_names: Vec<String> = kv::elements(ctrl_node)
        .into_iter()
        .map(|(_, val)| match val {
            Val::String(s) => s.clone(),
            Val::Blob(bytes) => {
                let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
                String::from_utf8_lossy(&bytes[..end]).into_owned()
            }
            _ => String::new(),
        })
        .collect();
    if ctrl_names.len() < node_count {
        return HashMap::new();
    }
    let inv_masses = kv::val_get(&fe.val, "m_NodeInvMasses")
        .and_then(|n| kv::floats(n).ok())
        .unwrap_or_default();
    let skel_parents = kv::val_get(&fe.val, "m_SkelParents")
        .and_then(|n| kv::ints(n).ok())
        .unwrap_or_default();

    let model_index: HashMap<&str, usize> = names
        .iter()
        .enumerate()
        .map(|(i, name)| (name.as_str(), i))
        .collect();

    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); node_count];
    if let Some(rods) = kv::val_get(&fe.val, "m_Rods") {
        for (_, rod) in kv::elements(rods) {
            let Some(pair) = kv::val_get(rod, "nNode").and_then(|n| kv::ints(n).ok()) else {
                continue;
            };
            if let [a, b] = pair.as_slice()
                && let (Ok(au), Ok(bu)) = (usize::try_from(*a), usize::try_from(*b))
                && au < node_count
                && bu < node_count
            {
                adj[au].push(bu);
                adj[bu].push(au);
            }
        }
    }
    for (node, &parent) in skel_parents.iter().enumerate().take(node_count) {
        if let Ok(pu) = usize::try_from(parent)
            && pu < node_count
            && pu != node
        {
            adj[node].push(pu);
            adj[pu].push(node);
        }
    }

    // Seed BFS from core static body bones first so coats/capes never weld onto
    // secondary limbs/appendages; only use remaining static nodes for cloth
    // components that have no path to any core bone (e.g. a wristband tassel).
    let mut owner: Vec<Option<usize>> = vec![None; node_count];
    let mut run_bfs = |only_core: bool| {
        let mut queue = std::collections::VecDeque::new();
        for i in 0..node_count {
            if owner[i].is_some() {
                continue;
            }
            let is_static = i < static_count || inv_masses.get(i).copied().unwrap_or(0.0) <= 0.0;
            if !is_static {
                continue;
            }
            let bone_name = ctrl_names[i].as_str();
            if only_core && is_non_core_bone(bone_name) {
                continue;
            }
            if vnm.contains_key(bone_name)
                && let Some(&bone_idx) = model_index.get(bone_name)
            {
                owner[i] = Some(bone_idx);
                queue.push_back(i);
            }
        }
        while let Some(cur) = queue.pop_front() {
            let anchor = owner[cur];
            for &next in &adj[cur] {
                if owner[next].is_none() {
                    owner[next] = anchor;
                    queue.push_back(next);
                }
            }
        }
    };
    run_bfs(true);
    run_bfs(false);

    let mut out = HashMap::new();
    for (i, anchor) in owner.into_iter().enumerate() {
        let Some(anchor) = anchor else {
            continue;
        };
        if let Some(&bone_idx) = model_index.get(ctrl_names[i].as_str())
            && ctrl_names[i].starts_with(CLOTH_PREFIX)
        {
            out.insert(bone_idx, anchor);
        }
    }
    out
}

/// Each cloth particle (a root, simulated rather than animated) maps to the
/// static animated bone it is pinned to in `PHYS` (`m_pFeModel`), falling back
/// to the nearest core body bone (excluding arms/hands/weapons/lower legs so
/// coats and capes never weld onto swinging limbs).
fn cloth_anchors(
    names: &[String],
    parents: &[i64],
    rest: &[Transform],
    vnm: &HashMap<String, usize>,
    phys: Option<&[u8]>,
) -> HashMap<usize, usize> {
    let mut anchors = phys
        .map(|bytes| phys_cloth_anchors(names, vnm, bytes))
        .unwrap_or_default();

    let under_pelvis = |mut b: i64| {
        while b >= 0 {
            if names[b as usize] == "pelvis" {
                return true;
            }
            b = parents[b as usize];
        }
        false
    };
    let has_non_core_ancestor = |mut b: i64| {
        while b >= 0 {
            if is_non_core_bone(&names[b as usize]) {
                return true;
            }
            b = parents[b as usize];
        }
        false
    };
    let body: Vec<usize> = (0..names.len())
        .filter(|&b| vnm.contains_key(&names[b]) && under_pelvis(b as i64))
        .collect();
    let core_body: Vec<usize> = body
        .iter()
        .copied()
        .filter(|&b| !has_non_core_ancestor(b as i64))
        .collect();
    let fallback_pool = if core_body.is_empty() {
        &body
    } else {
        &core_body
    };

    for b in 0..names.len() {
        if parents[b] < 0 && names[b].starts_with(CLOTH_PREFIX) && !anchors.contains_key(&b) {
            if let Some(&anchor) = fallback_pool.iter().min_by(|x, y| {
                distance(rest[**x].pos, rest[b].pos)
                    .total_cmp(&distance(rest[**y].pos, rest[b].pos))
            }) {
                anchors.insert(b, anchor);
            }
        }
    }
    anchors
}

fn weight_one(weights: &Node) -> Val {
    match &weights.val {
        Val::Typed { sub, .. } if *sub == crate::source2::kv3::node::FLOAT => Val::F32(1.0),
        _ => Val::F64(1.0),
    }
}

fn replace_typed(array: &mut Node, items: Vec<Val>) {
    if let Val::Typed { items: current, .. } = &mut array.val {
        *current = items;
    }
    kv::fix_framing(array);
}

/// Append a model-skeleton bone, borrowing element framing from `proto`.
fn add_model_bone(
    model: &mut Document,
    name: &str,
    parent: i64,
    proto: usize,
    flag: i64,
    local: &Transform,
) -> Result<usize> {
    let ms = kv::get_mut(&mut model.root, "m_modelSkeleton")?;
    let index = kv::push_str(kv::get_mut(ms, "m_boneName")?, name)?;
    kv::push_int(kv::get_mut(ms, "m_nParent")?, parent)?;
    let sphere = kv::element(kv::get(ms, "m_boneSphere")?, proto)?;
    kv::push(kv::get_mut(ms, "m_boneSphere")?, sphere)?;
    kv::push_int(kv::get_mut(ms, "m_nFlag")?, flag)?;
    kv::push(kv::get_mut(ms, "m_bonePosParent")?, kv::doubles(&local.pos))?;
    kv::push(kv::get_mut(ms, "m_boneRotParent")?, kv::doubles(&local.rot))?;
    kv::push_f64(kv::get_mut(ms, "m_boneScaleParent")?, local.scale)?;
    Ok(index)
}
