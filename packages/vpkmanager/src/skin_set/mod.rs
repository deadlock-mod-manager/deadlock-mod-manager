//! Live-swappable skin sets: several skins for one hero in a single addon.
//!
//! All skins ship inside the hero model and stay on the vanilla mesh-group
//! bits, because the server owns the mesh mask online. Each skin adds a single
//! animated gate bone plus a model-only holder and flat leaf bone copies driven
//! by `CParentConstraint`s in `BoneConstraintList`. An animation-graph layer
//! (which the client evaluates locally) collapses every gate except the chosen
//! skin's, and the player cycles skins with an in-game trigger; no files change.
mod assets;
mod clips;
mod cloth;
mod constraints;
mod graph;
mod kv;
mod math;
mod model;
mod res;
mod skeleton;
#[cfg(test)]
mod tests;
mod vtex_cap;

use crate::error::Result;
use kv::invalid;
use model::{FoldedMesh, Model};
use skeleton::Skeletons;
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// How the player cycles to the next skin in game.
#[derive(Clone, Debug, PartialEq)]
pub enum Trigger {
    /// Press crouch. Simple, but crouching in a fight swaps too.
    Crouch,
    /// Crouch while looking up past `pitch_degrees`. Combat-safe.
    LookUpCrouch { pitch_degrees: f64 },
}

/// One entry of the in-game skin cycle.
pub enum SkinEntry {
    /// The hero's own model.
    Stock,
    /// A skin mod: its hero model plus the materials and textures it ships.
    Mod {
        label: String,
        files: BTreeMap<String, Vec<u8>>,
    },
}

pub struct SkinSetRequest {
    /// Hero model path inside the game, e.g. `models/heroes_wip/drifter/drifter.vmdl_c`.
    pub model: String,
    /// Cycle order; the first entry shows by default and in menus.
    pub skins: Vec<SkinEntry>,
    pub trigger: Trigger,
    /// Optional maximum texture width/height (e.g. `Some(1024)` or `Some(512)`).
    /// Larger donor `.vtex_c` files have top mip levels stripped with no re-encode.
    pub max_texture_dim: Option<u16>,
}

/// Read-only access to the installed game's files.
pub trait GameFiles {
    fn read(&self, path: &str) -> Option<Vec<u8>>;
    /// Every `.vnmclip_c` entry, so all clips of the hero skeleton get mirrored.
    fn clips(&self) -> Vec<String>;
}

#[derive(Debug, Clone, Default)]
pub struct SkinSetReport {
    pub skins: Vec<SkinReport>,
    pub model_bones: usize,
    pub animation_bones: usize,
    pub clips: usize,
    pub ik_clones: usize,
    pub constraints: usize,
    pub pruned_bytes: usize,
    /// Total bytes of deduplicated (and optionally mip-capped) donor textures.
    pub texture_bytes: usize,
    /// Cloth particles whose vertices now ride a body bone rigidly.
    pub rigid_cloth_bones: usize,
}

#[derive(Debug, Clone, Default)]
pub struct SkinReport {
    pub label: String,
    pub meshes: usize,
    pub folded_bones: usize,
}

pub struct SkinSetBuild {
    /// VPK entry path -> bytes (model, skeleton, clips, graphs, isolated materials).
    pub files: BTreeMap<String, Vec<u8>>,
    /// Content-addressed donor textures (`dmm/t/<hash>/<file>.vtex_c` -> bytes).
    /// Callers may write these as loose files in the shared addon cache or merge
    /// them into the VPK for a standalone archive.
    pub textures: BTreeMap<String, Vec<u8>>,
    pub report: SkinSetReport,
}

/// Upper bound on skins per set (`CNmStateMachineNode` allows 128 states = 64 skins).
pub const MAX_SKINS: usize = 32;

/// The largest animation skeleton Deadlock ships (Rat King). A 388-bone set
/// loaded but never posed its bones (every skin crumpled into the floor), so
/// sets stay within what the engine is known to animate.
pub const MAX_ANIMATION_BONES: usize = 384;

struct Donor {
    model: Model,
    meshes: Vec<(usize, FoldedMesh)>,
}

fn read(game: &dyn GameFiles, path: &str) -> Result<Vec<u8>> {
    game.read(path)
        .ok_or_else(|| invalid(format!("Game file not found: {path}")))
}

fn first_string(node: &crate::source2::kv3::wire::Node) -> Option<String> {
    kv::elements(node).into_iter().find_map(|(_, v)| match v {
        crate::source2::kv3::wire::Val::String(s) => Some(s.clone()),
        _ => None,
    })
}

/// Build every file of a skin set addon.
///
/// # Errors
/// Fails when a skin is not a model of the requested hero, the hero's files
/// cannot be read, or the result would not encode.
pub fn build(game: &dyn GameFiles, request: &SkinSetRequest) -> Result<SkinSetBuild> {
    let stock_in_cycle = request
        .skins
        .iter()
        .filter(|s| matches!(s, SkinEntry::Stock))
        .count();
    if stock_in_cycle > 1 {
        return Err(invalid("The stock skin can only appear once"));
    }
    if request.skins.is_empty() || request.skins.len() > MAX_SKINS {
        return Err(invalid(format!("A skin set needs 1 to {MAX_SKINS} skins")));
    }
    let model_raw = read(game, &request.model)?;
    let mut stock = Model::load(&model_raw)?;
    let skeleton_path = first_string(kv::get(&stock.data.root, "m_vecNmSkeletonRefs")?)
        .ok_or_else(|| invalid("Hero model has no animation skeleton"))?;
    let (graph_path, ui_graph_path) = graph_paths(&stock)?;
    let skeleton_raw = read(game, &format!("{skeleton_path}_c"))?;
    let mut vnmskel = kv::decode(
        res::Blocks::parse(&skeleton_raw)?
            .find(b"DATA")
            .ok_or_else(|| invalid("Skeleton has no DATA"))?,
    )?;

    let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut textures: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut report = SkinSetReport::default();
    let stock_names = stock.bone_names()?;
    let mut donors = Vec::new();
    // Internal skin indices: 0 is stock, then donors in request order.
    let mut cycle = Vec::with_capacity(request.skins.len());
    for entry in &request.skins {
        match entry {
            SkinEntry::Stock => cycle.push(0),
            SkinEntry::Mod {
                label,
                files: donor_files,
            } => {
                let raw = donor_files.get(&request.model).ok_or_else(|| {
                    invalid(format!("{label} does not replace this hero's model"))
                })?;
                let donor = Model::load(raw)?;
                let names = donor.bone_names()?;
                let map = model::bone_map(&stock_names, &names, &donor.bone_parents()?)?;
                grow_bone_spheres(&mut stock, &donor, &map)?;
                let mut meshes = Vec::new();
                for mesh in donor.lod0_meshes()? {
                    meshes.push((
                        mesh,
                        model::fold_donor_mesh(&stock_names, &donor, mesh, &map)?,
                    ));
                }
                let skin_index = donors.len() + 1;
                let mut donor_drawn = Vec::new();
                for (_, folded) in &meshes {
                    for mat in model::drawn_materials(&folded.mdat) {
                        if !donor_drawn.contains(&mat) {
                            donor_drawn.push(mat);
                        }
                    }
                }
                let (mat_remap, pruned) = assets::isolate_donor_materials(
                    &request.model,
                    skin_index,
                    &donor_drawn,
                    donor_files,
                    &|p| game.read(p),
                    request.max_texture_dim,
                    &mut files,
                    &mut textures,
                )?;
                for (_, folded) in &mut meshes {
                    model::remap_materials(&mut folded.mdat, &mat_remap);
                }
                report.pruned_bytes += pruned;
                report.skins.push(SkinReport {
                    label: label.clone(),
                    meshes: meshes.len(),
                    folded_bones: meshes.iter().map(|(_, m)| m.folded).sum(),
                });
                donors.push(Donor {
                    model: donor,
                    meshes,
                });
                cycle.push(skin_index);
            }
        }
    }
    let skin_count = donors.len() + 1;

    // Inspect cloth usage per skin so active cloth skins keep live `FeModel` simulation.
    let mut stock_used = BTreeSet::new();
    for i in 0..stock.mesh_count()? {
        stock_used.extend(
            stock
                .remap_segment(i)?
                .into_iter()
                .filter_map(|b| usize::try_from(b).ok()),
        );
    }
    let donor_used: Vec<BTreeSet<usize>> = donors
        .iter()
        .map(|donor| {
            donor
                .meshes
                .iter()
                .flat_map(|(_, m)| m.palette.iter().filter_map(|b| usize::try_from(*b).ok()))
                .collect()
        })
        .collect();
    let cloth_info = cloth::inspect(stock.blocks.find(b"PHYS"), &stock_names);
    let mut skin_uses_cloth: HashMap<usize, bool> = HashMap::with_capacity(skin_count);
    skin_uses_cloth.insert(
        0,
        stock_used.iter().any(|b| cloth_info.sim_bones.contains(b)),
    );
    for (i, used) in donor_used.iter().enumerate() {
        skin_uses_cloth.insert(i + 1, used.iter().any(|b| cloth_info.sim_bones.contains(b)));
    }
    let live_cloth_list = cloth::select_live_skins(&cloth_info, &cycle, &skin_uses_cloth);
    let live_cloth_set: BTreeSet<usize> = live_cloth_list.iter().copied().collect();

    // Mirrored skeletons: stock first so its copies take the lowest indices.
    let mut skeletons = Skeletons::new(
        &stock.data,
        stock.blocks.find(b"PHYS"),
        &vnmskel,
        cycle[0],
        cloth_info,
        live_cloth_set.clone(),
    )?;
    skeletons.add_skin(
        &mut stock.data,
        &mut vnmskel,
        0,
        &stock_used.iter().copied().collect::<Vec<_>>(),
    )?;
    for (i, used) in donor_used.iter().enumerate() {
        skeletons.add_skin(
            &mut stock.data,
            &mut vnmskel,
            i + 1,
            &used.iter().copied().collect::<Vec<_>>(),
        )?;
    }
    let animation_bones = skeletons.n_vnm_original + skeletons.new_vnm.len();
    if animation_bones > MAX_ANIMATION_BONES {
        let per_skin = skeletons.new_vnm.len() / skin_count.max(1);
        let fits = (MAX_ANIMATION_BONES - skeletons.n_vnm_original.min(MAX_ANIMATION_BONES))
            / per_skin.max(1);
        return Err(invalid(format!(
            "This set needs {animation_bones} animation bones, but Deadlock animates at most \
             {MAX_ANIMATION_BONES} per hero. Each skin of this hero adds about {per_skin}, so \
             {fits} skins (including the default) fit in one set."
        )));
    }
    skeletons.finish(&mut vnmskel)?;
    let mut rigid = BTreeSet::new();
    for &skin in &cycle {
        if live_cloth_set.contains(&skin) {
            continue;
        }
        let used = if skin == 0 {
            &stock_used
        } else {
            &donor_used[skin - 1]
        };
        for &b in used {
            if skeletons.is_cloth(b) {
                rigid.insert(b);
            }
        }
    }
    report.rigid_cloth_bones = rigid.len();
    report.constraints = constraints::append_skin_constraints(&mut stock.data, &skeletons)?;

    let mut drawn = graft_meshes(&mut stock, &skeletons, &donors)?;
    if !live_cloth_list.is_empty()
        && let Some(phys_index) = stock
            .blocks
            .items
            .iter()
            .position(|(kind, _)| kind == b"PHYS")
    {
        let phys_raw = &stock.blocks.items[phys_index].1;
        let updated_phys = cloth::build_phys(phys_raw, &stock_names, &live_cloth_list)?;
        drawn.replaced.insert(phys_index, updated_phys);
    }
    let model_bytes = stock.assemble_with(&drawn.new_blocks, drawn.after, &drawn.replaced)?;
    files.insert(
        request.model.clone(),
        res::add_references(&model_bytes, &drawn.materials)?,
    );
    files.insert(
        format!("{skeleton_path}_c"),
        res::with_data(&skeleton_raw, kv::encode(&vnmskel)?)?,
    );
    report.model_bones = kv::len(kv::get(
        kv::get(&stock.data.root, "m_modelSkeleton")?,
        "m_boneName",
    )?);
    report.animation_bones = skeletons.n_vnm_original + skeletons.new_vnm.len();

    // Clips.
    let graph_raw = read(game, &format!("{graph_path}_c"))?;
    let all_clips = game.clips();
    let (template_path, template) = template_clip(game, &all_clips, &skeleton_path)?;
    let skeleton_marker = skeleton_path.as_bytes();
    for clip in all_clips {
        let Some(raw) = game.read(&clip) else {
            continue;
        };
        if !raw
            .windows(skeleton_marker.len())
            .take(16_384)
            .any(|w| w == skeleton_marker)
        {
            continue;
        }
        if clips::skeleton_of(&raw)? != skeleton_path {
            continue;
        }
        files.insert(clip, clips::pad_gates(&raw, &template, &skeletons)?);
        report.clips += 1;
    }
    let template_raw = read(game, &template_path)?;
    let clip_dir = template_path
        .rsplit_once('/')
        .map_or("", |(d, _)| d)
        .to_owned();
    let mut cycle_clips = Vec::with_capacity(cycle.len());
    for &skin in &cycle {
        let path = format!("{clip_dir}/dmm_skinset_skin{skin}.vnmclip");
        files.insert(
            format!("{path}_c"),
            clips::select(&template_raw, &template, &skeletons, skin)?,
        );
        cycle_clips.push(path);
    }

    // Graphs: keep custom skin-cycle clips in an appended child graph so
    // stock SerializationContext clip indices remain unshifted for remote pawns.
    let cycle_graph_path = format!("{clip_dir}/dmm_skinset_cycle.vnmgraph");
    files.insert(
        format!("{cycle_graph_path}_c"),
        graph::GraphEdit::build_cycle_child(&graph_raw, &cycle_clips, &request.trigger)?,
    );
    let mut hero_graph = graph::GraphEdit::new(&graph_raw)?;
    hero_graph.attach_cycle_child(&cycle_graph_path)?;
    files.insert(format!("{graph_path}_c"), hero_graph.finish()?);
    if let Some(ui) = ui_graph_path {
        let mut ui_graph = graph::GraphEdit::new(&read(game, &format!("{ui}_c"))?)?;
        ui_graph.default_skin(&cycle_clips[0])?;
        files.insert(format!("{ui}_c"), ui_graph.finish()?);
    }

    report.texture_bytes = textures.values().map(Vec::len).sum();
    Ok(SkinSetBuild {
        files,
        textures,
        report,
    })
}

fn graph_paths(stock: &Model) -> Result<(String, Option<String>)> {
    let refs = kv::get(&stock.data.root, "m_animGraph2Refs")?;
    let mut main = None;
    let mut ui = None;
    for (_, entry) in kv::elements(refs) {
        let id = kv::val_get(entry, "m_sIdentifier")
            .and_then(|n| kv::as_str(n).ok())
            .unwrap_or("");
        let Some(Ok(path)) = kv::val_get(entry, "m_hGraph").map(kv::as_str) else {
            continue;
        };
        match id {
            "" => main = Some(path.to_owned()),
            "ui" => ui = Some(path.to_owned()),
            _ => {}
        }
    }
    Ok((
        main.ok_or_else(|| invalid("Hero model has no animation graph"))?,
        ui,
    ))
}

/// A hero clip whose root track is a static identity, preferring
/// `aim_item_idle` (proven in game).
fn template_clip(
    game: &dyn GameFiles,
    clips: &[String],
    skeleton: &str,
) -> Result<(String, crate::source2::kv3::wire::Node)> {
    let folder = skeleton.rsplit_once('/').map_or("", |(d, _)| d);
    let mut candidates: Vec<&String> = clips.iter().filter(|p| p.starts_with(folder)).collect();
    candidates.sort_by_key(|p| !p.ends_with("/aim_item_idle.vnmclip_c"));
    for path in candidates {
        let Some(raw) = game.read(path) else { continue };
        if clips::skeleton_of(&raw).ok().as_deref() != Some(skeleton) {
            continue;
        }
        if let Ok(track) = clips::template_track(&raw) {
            return Ok((path.clone(), track));
        }
    }
    Err(invalid("No usable template clip for the hero skeleton"))
}

fn grow_bone_spheres(stock: &mut Model, donor: &Model, map: &[(usize, bool)]) -> Result<()> {
    let donor_spheres = kv::floats(kv::get(donor.skeleton()?, "m_boneSphere")?)?;
    if donor_spheres.len() > map.len() {
        return Err(invalid(format!(
            "Donor m_boneSphere count ({}) exceeds skeleton bone count ({})",
            donor_spheres.len(),
            map.len()
        )));
    }
    let spheres = kv::get_mut(
        kv::get_mut(&mut stock.data.root, "m_modelSkeleton")?,
        "m_boneSphere",
    )?;
    let mut current = kv::floats(spheres)?;
    for (bi, radius) in donor_spheres.iter().enumerate() {
        let target = map[bi].0;
        let Some(existing) = current.get(target).copied() else {
            return Err(invalid(format!(
                "Mapped stock bone {target} is out of bounds for m_boneSphere ({})",
                current.len()
            )));
        };
        if *radius > existing {
            current[target] = *radius;
            kv::set_element_f64(spheres, target, *radius)?;
        }
    }
    Ok(())
}

struct Grafted {
    replaced: BTreeMap<usize, Vec<u8>>,
    new_blocks: Vec<([u8; 4], Vec<u8>)>,
    after: usize,
    materials: Vec<String>,
}

/// Retarget stock meshes to skin 0's copies and append every donor mesh on the
/// vanilla body bit at all LODs, retargeted to its skin's copies.
fn graft_meshes(stock: &mut Model, skeletons: &Skeletons, donors: &[Donor]) -> Result<Grafted> {
    let mesh_count = stock.mesh_count()?;
    let mut replaced = BTreeMap::new();
    let mut after = 0;
    for i in 0..mesh_count {
        let mesh = stock.mesh(i)?;
        after = after.max(model::mesh_blocks(&mesh)?.into_iter().max().unwrap_or(0));
        let data_index = usize::try_from(kv::as_int(kv::get(&mesh, "m_nDataBlock")?)?)
            .map_err(|_| invalid("Mesh has no data"))?;
        let palette = stock.remap_segment(i)?;
        let mut mdat = kv::decode(&stock.block(data_index)?.1)?;
        let retargeted = skeletons.retarget(&stock.data, &mut mdat, &palette, 0)?;
        set_remap_segment(stock, i, &retargeted)?;
        replaced.insert(data_index, kv::encode(&mdat)?);
    }

    let body_mask = kv::element(kv::get(&stock.data.root, "m_refMeshGroupMasks")?, 0)
        .unwrap_or_else(|_| kv::int(1));
    let lods = kv::len(kv::get(&stock.data.root, "m_lodGroupSwitchDistances")?).max(1);
    let all_lods = (1i64 << lods) - 1;
    let mut new_blocks = Vec::new();
    let mut new_meshes = Vec::new();
    let mut materials = Vec::new();
    for (d, donor) in donors.iter().enumerate() {
        let skin = d + 1;
        for (mesh_index, folded) in &donor.meshes {
            let mut mdat = folded.mdat.clone();
            let retargeted = skeletons.retarget(&stock.data, &mut mdat, &folded.palette, skin)?;
            for m in model::drawn_materials(&mdat) {
                if !materials.contains(&m) {
                    materials.push(m);
                }
            }
            let mesh = donor.model.mesh(*mesh_index)?;
            let data_index = usize::try_from(kv::as_int(kv::get(&mesh, "m_nDataBlock")?)?)
                .map_err(|_| invalid("Mesh has no data"))?;
            let mut block_map = BTreeMap::new();
            for block in model::mesh_blocks(&mesh)? {
                block_map.insert(block, after + 1 + new_blocks.len());
                let (kind, payload) = donor.model.block(block)?;
                new_blocks.push((
                    *kind,
                    if block == data_index {
                        kv::encode(&mdat)?
                    } else {
                        payload.clone()
                    },
                ));
            }
            let mut entry = mesh.clone();
            let name = kv::as_str(kv::get(&entry, "m_Name")?)?.to_owned();
            kv::get_mut(&mut entry, "m_Name")?.val =
                crate::source2::kv3::wire::Val::String(format!("dmm_skinset_{skin}_{name}"));
            kv::set_int(
                kv::get_mut(&mut entry, "m_nMeshIndex")?,
                (mesh_count + new_meshes.len()) as i64,
            );
            kv::set_int(
                kv::get_mut(&mut entry, "m_nDataBlock")?,
                block_map[&data_index] as i64,
            );
            for key in ["m_nMorphBlock", "m_nVBIBBlock", "m_nToolsVBBlock"] {
                if let Some(index) = kv::val_get_mut(&mut entry.val, key)
                    && let Some(&to) = usize::try_from(kv::as_int(index)?)
                        .ok()
                        .and_then(|b| block_map.get(&b))
                {
                    kv::set_int(index, to as i64);
                }
            }
            for key in ["m_vertexBuffers", "m_indexBuffers", "m_toolsBuffers"] {
                if let Some(buffers) = kv::val_get_mut(&mut entry.val, key) {
                    for (_, buffer) in kv::elements_mut(buffers) {
                        if let Some(index) = kv::val_get_mut(buffer, "m_nBlockIndex")
                            && let Some(&to) = usize::try_from(kv::as_int(index)?)
                                .ok()
                                .and_then(|b| block_map.get(&b))
                        {
                            kv::set_int(index, to as i64);
                        }
                    }
                }
            }
            new_meshes.push(entry);
            append_mesh_arrays(stock, all_lods, body_mask.clone(), &retargeted)?;
        }
    }
    model::renumber_blocks(&mut stock.ctrl.root, after as i64, new_blocks.len() as i64);
    let meshes = kv::get_mut(&mut stock.ctrl.root, "embedded_meshes")?;
    for entry in new_meshes {
        kv::push(meshes, entry)?;
    }
    Ok(Grafted {
        replaced,
        new_blocks,
        after,
        materials,
    })
}

fn set_remap_segment(stock: &mut Model, mesh: usize, values: &[i64]) -> Result<()> {
    let start =
        usize::try_from(kv::ints(kv::get(&stock.data.root, "m_remappingTableStarts")?)?[mesh])
            .map_err(|_| invalid("Negative remap start"))?;
    let table = kv::get_mut(&mut stock.data.root, "m_remappingTable")?;
    for (j, v) in values.iter().enumerate() {
        kv::set_element_int(table, start + j, *v)?;
    }
    Ok(())
}

fn append_mesh_arrays(
    stock: &mut Model,
    lods: i64,
    groups: crate::source2::kv3::wire::Node,
    palette: &[i64],
) -> Result<()> {
    let root = &mut stock.data.root;
    let start = kv::len(kv::get(root, "m_remappingTable")?) as i64;
    kv::push_int(kv::get_mut(root, "m_refLODGroupMasks")?, lods)?;
    kv::push(kv::get_mut(root, "m_refMeshGroupMasks")?, groups)?;
    kv::push_int(kv::get_mut(root, "m_remappingTableStarts")?, start)?;
    let table = kv::get_mut(root, "m_remappingTable")?;
    for &bone in palette {
        kv::push_int(table, bone)?;
    }
    Ok(())
}
