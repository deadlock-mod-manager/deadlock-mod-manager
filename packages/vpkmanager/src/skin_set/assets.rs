//! Donor materials and textures shipped with a skin set, isolated per skin so
//! donors never overwrite stock materials/textures or clobber one another.
use super::{kv, res, vtex_cap};
use crate::{error::Result, source2::kv3::wire::Val};
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// Whether a donor file is a material or texture a skin set should carry.
pub(super) fn is_skin_asset(path: &str) -> bool {
    (path.ends_with(".vmat_c") || path.ends_with(".vtex_c")) && !path.starts_with("panorama/")
}

fn norm(path: &str) -> String {
    path.replace('\\', "/").to_lowercase()
}

/// Deterministic 64-bit FNV-1a hash of texture bytes for content-addressed paths.
fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

fn isolated_texture_path(original: &str, bytes: &[u8]) -> String {
    let clean = original.replace('\\', "/");
    let file = clean.rsplit('/').next().unwrap_or(&clean);
    let hash = fnv1a_64(bytes);
    format!("dmm/t/{hash:016x}/{file}")
}

fn isolated_material_path(model_scope: &str, skin: usize, original: &str) -> String {
    let clean = original.replace('\\', "/");
    let trimmed = clean.trim_start_matches('/');
    let scope = fnv1a_64(norm(model_scope).as_bytes()) as u32;
    format!("dmm/m{scope:08x}/s{skin}/{trimmed}")
}

/// Isolate every material drawn by donor `skin` that either ships in the donor
/// or references a texture shipped by the donor.
///
/// Rewritten materials live in `out_materials` at `dmm/m<hero-hash>/s<skin>/<orig>.vmat_c`
/// (namespaced by hero model so two different-hero skin sets never collide on a shared
/// material path) and rewritten textures live in `out_textures` at content-addressed
/// `dmm/t/<hash>/<file>.vtex_c` (hashed after optional mip capping, so sets with
/// different resolution caps never collide and identical textures deduplicate).
///
/// Returns `(old_material -> new_material, pruned_bytes)`.
#[allow(clippy::too_many_arguments)]
pub(super) fn isolate_donor_materials(
    model_scope: &str,
    skin: usize,
    drawn: &[String],
    donor_files: &BTreeMap<String, Vec<u8>>,
    game: &dyn Fn(&str) -> Option<Vec<u8>>,
    max_texture_dim: Option<u16>,
    out_materials: &mut BTreeMap<String, Vec<u8>>,
    out_textures: &mut BTreeMap<String, Vec<u8>>,
) -> Result<(HashMap<String, String>, usize)> {
    let donor_assets: HashMap<String, (&String, &Vec<u8>)> = donor_files
        .iter()
        .filter(|(p, _)| is_skin_asset(p))
        .map(|(p, b)| (norm(p), (p, b)))
        .collect();
    let total_bytes: usize = donor_assets.values().map(|(_, b)| b.len()).sum();
    let mut used_donor_keys = BTreeSet::new();
    let mut mat_remap = HashMap::new();
    // Avoid re-stripping the same donor texture when several materials reference it.
    let mut processed_tex: HashMap<String, String> = HashMap::new();

    for mat in drawn {
        if mat_remap.contains_key(mat) {
            continue;
        }
        let mat_c_key = norm(&format!("{mat}_c"));
        let from_donor = donor_assets.get(&mat_c_key).map(|(_, b)| *b);
        let stock_bytes;
        let raw: &[u8] = match from_donor {
            Some(bytes) => bytes,
            None => {
                let Some(bytes) = game(&format!("{mat}_c")) else {
                    continue;
                };
                stock_bytes = bytes;
                &stock_bytes
            }
        };

        let refs = res::references(raw)?;
        let mut tex_remap = HashMap::new();
        for (_, ref_path) in &refs {
            if !ref_path.to_lowercase().ends_with(".vtex") {
                continue;
            }
            let key = norm(&format!("{ref_path}_c"));
            if let Some((_, bytes)) = donor_assets.get(&key) {
                let new_tex = processed_tex
                    .entry(key.clone())
                    .or_insert_with(|| {
                        let capped = vtex_cap::cap_texture(bytes, max_texture_dim);
                        let path = isolated_texture_path(ref_path, &capped);
                        out_textures.entry(format!("{path}_c")).or_insert(capped);
                        path
                    })
                    .clone();
                tex_remap.insert(norm(ref_path), new_tex);
                used_donor_keys.insert(key);
            }
        }

        // Unmodified stock material with unmodified stock textures: share directly.
        if from_donor.is_none() && tex_remap.is_empty() {
            continue;
        }
        if from_donor.is_some() {
            used_donor_keys.insert(mat_c_key);
        }

        let new_mat = isolated_material_path(model_scope, skin, mat);
        let rewritten = rewrite_material(
            raw,
            &new_mat,
            &tex_remap,
            &donor_assets,
            max_texture_dim,
            &mut processed_tex,
            &mut used_donor_keys,
            out_textures,
        )?;
        out_materials.insert(format!("{new_mat}_c"), rewritten);
        mat_remap.insert(mat.clone(), new_mat);
    }

    let used_bytes: usize = used_donor_keys
        .iter()
        .filter_map(|k| donor_assets.get(k).map(|(_, b)| b.len()))
        .sum();
    Ok((mat_remap, total_bytes.saturating_sub(used_bytes)))
}

#[allow(clippy::too_many_arguments)]
fn rewrite_material(
    raw: &[u8],
    new_mat: &str,
    initial_tex_remap: &HashMap<String, String>,
    donor_assets: &HashMap<String, (&String, &Vec<u8>)>,
    max_texture_dim: Option<u16>,
    processed_tex: &mut HashMap<String, String>,
    used_donor_keys: &mut BTreeSet<String>,
    out_textures: &mut BTreeMap<String, Vec<u8>>,
) -> Result<Vec<u8>> {
    let blocks = res::Blocks::parse(raw)?;
    let Some(data) = blocks.find(b"DATA") else {
        return Ok(raw.to_vec());
    };
    let mut doc = kv::decode(data)?;
    if let Some(name) = kv::val_get_mut(&mut doc.root.val, "m_materialName") {
        name.val = Val::String(new_mat.to_owned());
    }
    let mut tex_remap = initial_tex_remap.clone();
    if let Some(params) = kv::val_get_mut(&mut doc.root.val, "m_textureParams") {
        for (_, entry) in kv::elements_mut(params) {
            let Some(val) = kv::val_get_mut(entry, "m_pValue") else {
                continue;
            };
            let Val::String(current) = &val.val else {
                continue;
            };
            let cur_norm = norm(current);
            if let Some(next) = tex_remap.get(&cur_norm) {
                val.val = Val::String(next.clone());
                continue;
            }
            let key = format!("{cur_norm}_c");
            if let Some((_, bytes)) = donor_assets.get(&key) {
                let next = processed_tex
                    .entry(key.clone())
                    .or_insert_with(|| {
                        let capped = vtex_cap::cap_texture(bytes, max_texture_dim);
                        let path = isolated_texture_path(current, &capped);
                        out_textures.entry(format!("{path}_c")).or_insert(capped);
                        path
                    })
                    .clone();
                tex_remap.insert(cur_norm, next.clone());
                used_donor_keys.insert(key);
                val.val = Val::String(next);
            }
        }
    }
    let updated = res::with_data(raw, kv::encode(&doc)?)?;
    res::replace_references(&updated, &tex_remap)
}
