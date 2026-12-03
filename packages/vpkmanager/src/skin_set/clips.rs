//! Animation clips for constraint-driven skin sets.
//!
//! `animationsystem` samples one track per `vnmskel` bone, so every clip that
//! targets the hero skeleton gets static tracks for the added gate bones (zero
//! compressed pose data added). Non-additive clips default to showing
//! `default_skin` so menus or ungraphed previews hide the rest.
use super::{
    kv::{self, invalid},
    res,
    skeleton::{NewBone, Skeletons},
};
use crate::{error::Result, source2::kv3::wire::Node};

/// Hidden skins also drop far below the map, so nothing of them can show.
const HIDDEN_DROP: f64 = -50_000.0;

fn track_size(track: &Node) -> Result<usize> {
    let flag = |k: &str| kv::get(track, k).map(kv::as_bool);
    Ok(if flag("m_bIsRotationStatic")? { 0 } else { 3 }
        + if flag("m_bIsTranslationStatic")? {
            0
        } else {
            3
        }
        + usize::from(!flag("m_bIsScaleStatic")?))
}

fn set_range_start(track: &mut Node, key: &str, value: f64) -> Result<()> {
    kv::set_double(
        kv::get_mut(kv::get_mut(track, key)?, "m_flRangeStart")?,
        value,
    );
    Ok(())
}

/// A static track: identity rotation/translation, `scale`, optional drop.
pub(super) fn static_track(
    template: &Node,
    scale: f64,
    drop: f64,
    read_offset: i64,
) -> Result<Node> {
    let mut track = template.clone();
    set_range_start(&mut track, "m_scaleRange", scale)?;
    if drop != 0.0 {
        set_range_start(&mut track, "m_translationRangeZ", drop)?;
    }
    kv::set_int(kv::get_mut(&mut track, "m_nTrackReadOffset")?, read_offset);
    Ok(track)
}

/// A static identity track to clone from (the source clip's root track).
pub(super) fn template_track(clip: &[u8]) -> Result<Node> {
    let blocks = res::Blocks::parse(clip)?;
    let doc = kv::decode(
        blocks
            .find(b"DATA")
            .ok_or_else(|| invalid("Clip has no DATA"))?,
    )?;
    let track = kv::element(kv::get(&doc.root, "m_trackCompressionSettings")?, 0)?;
    let rotation = kv::floats(kv::get(&track, "m_constantRotation")?)?;
    let is_static = [
        "m_bIsRotationStatic",
        "m_bIsTranslationStatic",
        "m_bIsScaleStatic",
    ]
    .iter()
    .all(|k| kv::get(&track, k).map(kv::as_bool).unwrap_or(false));
    if !is_static || rotation != [0.0, 0.0, 0.0, 1.0] {
        return Err(invalid(
            "Template clip's root track is not a static identity",
        ));
    }
    Ok(track)
}

pub(super) fn skeleton_of(clip: &[u8]) -> Result<String> {
    let blocks = res::Blocks::parse(clip)?;
    let doc = kv::decode(
        blocks
            .find(b"DATA")
            .ok_or_else(|| invalid("Clip has no DATA"))?,
    )?;
    Ok(kv::as_str(kv::get(&doc.root, "m_skeleton")?)?.to_owned())
}

/// Pad a hero clip with static gate tracks (one per skin).
pub(super) fn pad_gates(
    clip: &[u8],
    template: &Node,
    skeletons: &Skeletons,
    default_skin: usize,
) -> Result<Vec<u8>> {
    let blocks = res::Blocks::parse(clip)?;
    let mut doc = kv::decode(
        blocks
            .find(b"DATA")
            .ok_or_else(|| invalid("Clip has no DATA"))?,
    )?;
    let additive = kv::as_bool(kv::get(&doc.root, "m_bIsAdditive")?);
    let tracks_node = kv::get(&doc.root, "m_trackCompressionSettings")?;
    let track_count = kv::len(tracks_node);
    if track_count != skeletons.n_vnm_original {
        return Err(invalid("Clip track count does not match the hero skeleton"));
    }
    let mut stride = 0usize;
    for i in 0..track_count {
        stride += track_size(&kv::element(tracks_node, i)?)?;
    }
    let mut added = Vec::with_capacity(skeletons.new_vnm.len());
    for bone in &skeletons.new_vnm {
        let NewBone::Gate { skin } = *bone;
        let (scale, drop) = if additive {
            (0.0, 0.0)
        } else if skin == default_skin {
            (1.0, 0.0)
        } else {
            (0.0, HIDDEN_DROP)
        };
        added.push(static_track(template, scale, drop, stride as i64)?);
    }
    let track_node = kv::get_mut(&mut doc.root, "m_trackCompressionSettings")?;
    for track in added {
        kv::push(track_node, track)?;
    }
    res::with_data(clip, kv::encode(&doc)?)
}

/// A non-additive static clip whose gate tracks show `selected` and collapse
/// every other skin; played by an Overlay layer masked to the gates.
pub(super) fn select(
    source: &[u8],
    template: &Node,
    skeletons: &Skeletons,
    selected: usize,
) -> Result<Vec<u8>> {
    let blocks = res::Blocks::parse(source)?;
    let mut doc = kv::decode(
        blocks
            .find(b"DATA")
            .ok_or_else(|| invalid("Clip has no DATA"))?,
    )?;
    let tracks = kv::get_mut(&mut doc.root, "m_trackCompressionSettings")?;
    let mut items = Vec::with_capacity(skeletons.n_vnm_original + skeletons.new_vnm.len());
    for _ in 0..skeletons.n_vnm_original {
        items.push(static_track(template, 1.0, 0.0, 0)?);
    }
    for bone in &skeletons.new_vnm {
        let NewBone::Gate { skin } = *bone;
        let hidden = skin != selected;
        items.push(static_track(
            template,
            if hidden { 0.0 } else { 1.0 },
            if hidden { HIDDEN_DROP } else { 0.0 },
            0,
        )?);
    }
    *tracks = kv::objects(items);
    kv::set_bool(kv::get_mut(&mut doc.root, "m_bIsAdditive")?, false);
    *kv::get_mut(&mut doc.root, "m_events")? = kv::empty_array();
    res::with_data(source, kv::encode(&doc)?)
}
