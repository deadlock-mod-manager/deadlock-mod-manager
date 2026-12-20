use super::{
    Trigger, assets, constraints, graph::GraphEdit, kv, math::Transform, model, res, vtex_cap,
};
use crate::source2::{
    kv3::{
        Format, node,
        wire::{Document, Node, Val},
    },
    resource::build_resource_with_tail,
};

fn typed_strings(items: &[&str]) -> Node {
    Node {
        tag: node::ARRAY_TYPE_BYTE_LENGTH,
        flag: None,
        val: Val::Typed {
            sub: node::STRING,
            sub_flag: None,
            items: items.iter().map(|s| Val::String((*s).into())).collect(),
        },
    }
}

#[test]
fn byte_length_arrays_switch_framing_past_255_items() {
    let mut array = kv::int32s(&[1; 255]);
    assert_eq!(array.tag, node::ARRAY_TYPE_AUXILIARY_BUFFER);
    kv::push_int(&mut array, 7).unwrap();
    assert_eq!(array.tag, node::ARRAY_TYPED);
    assert_eq!(kv::ints(&array).unwrap().last(), Some(&7));
}

#[test]
fn donor_only_bones_map_to_their_nearest_stock_ancestor() {
    let stock = ["root_motion", "pelvis", "spine_0"].map(String::from);
    let donor = ["root_motion", "pelvis", "coat_0", "coat_1", "spine_0"].map(String::from);
    let parents = [-1, 0, 1, 2, 1];
    let map = model::bone_map(&stock, &donor, &parents);
    assert_eq!(
        map,
        vec![(0, true), (1, true), (1, false), (1, false), (2, true)]
    );
}

#[test]
fn unsampled_gates_show_only_the_first_skin() {
    let document = |root| Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root,
    };
    let vector = |values: &[f64]| {
        let mut array = kv::empty_array();
        kv::push(&mut array, kv::doubles(values)).unwrap();
        array
    };
    let mut model = document(kv::object(vec![(
        "m_modelSkeleton",
        kv::object(vec![
            ("m_boneName", typed_strings(&["root_motion"])),
            ("m_nParent", kv::int32s(&[-1])),
            ("m_nFlag", kv::int32s(&[0])),
            ("m_boneSphere", kv::doubles(&[1.])),
            ("m_bonePosParent", vector(&[0., 0., 5.])),
            ("m_boneRotParent", vector(&[0., 0., 0., 1.])),
            ("m_boneScaleParent", kv::doubles(&[1.])),
        ]),
    )]));
    let root = [0., 0., 5., 1., 0., 0., 0., 1.];
    let mut animation = document(kv::object(vec![
        ("m_boneIDs", typed_strings(&["root_motion"])),
        ("m_parentIndices", kv::int32s(&[-1])),
        ("m_parentSpaceReferencePose", vector(&root)),
        ("m_modelSpaceReferencePose", vector(&root)),
    ]));
    let mut rigs = super::skeleton::Skeletons::new(&model, &animation, 1).unwrap();
    for skin in 0..3 {
        rigs.add_skin(&mut model, &mut animation, skin, &[0])
            .unwrap();
    }
    let skeleton = kv::get(&model.root, "m_modelSkeleton").unwrap();
    let names = kv::texts(kv::get(skeleton, "m_boneName").unwrap()).unwrap();
    let scales = kv::floats(kv::get(skeleton, "m_boneScaleParent").unwrap()).unwrap();
    for (skin, expected) in [0., 1., 0.].into_iter().enumerate() {
        let gate = names
            .iter()
            .position(|name| *name == format!("dmm_gate{skin}"))
            .unwrap();
        assert_eq!(scales[gate], expected);
        let pose = |key| {
            let poses = kv::get(&animation.root, key).unwrap();
            kv::floats(&kv::element(poses, skin + 1).unwrap()).unwrap()
        };
        let local = pose("m_parentSpaceReferencePose");
        let world = pose("m_modelSpaceReferencePose");
        assert_eq!(local[3], expected);
        assert_eq!(world[3], expected);
        assert_eq!(world[2], root[2] + local[2]);
    }
}

#[test]
fn parent_constraints_append_after_existing_stock_constraints() {
    let slave = constraints::bone_hash("knee_helper_L");
    let target = constraints::bone_hash("leg_lower_L");
    let text = format!(
        "{{\n\tBoneConstraintList = \n\t[\n\t\t{{\n\t\t\t_class = \"COrientConstraint\"\n\t\t\tm_slaves = \n\t\t\t[\n\t\t\t\t{{\n\t\t\t\t\tm_nBoneHash = {slave}\n\t\t\t\t}},\n\t\t\t]\n\t\t\tm_targets = \n\t\t\t[\n\t\t\t\t{{\n\t\t\t\t\tm_nBoneHash = {target}\n\t\t\t\t}},\n\t\t\t]\n\t\t}},\n\t]\n}}"
    );
    let extra = "\t\t{\n\t\t\t_class = \"CParentConstraint\"\n\t\t},".to_owned();
    let rebuilt = constraints::append_constraint_entries(&text, &[extra]).unwrap();
    let stock_pos = rebuilt.find("COrientConstraint").unwrap();
    let appended_pos = rebuilt.find("CParentConstraint").unwrap();
    assert!(appended_pos > stock_pos);
    assert!(rebuilt.ends_with("\t]\n}"));
}

#[test]
fn constraint_list_is_created_when_model_has_none() {
    let extra = "\t\t{\n\t\t\t_class = \"CParentConstraint\"\n\t\t},".to_owned();
    let rebuilt = constraints::append_constraint_entries("{\n}", &[extra]).unwrap();
    assert!(rebuilt.contains("\tBoneConstraintList = \n\t[\n"));
    assert!(rebuilt.contains("CParentConstraint"));
    assert!(rebuilt.ends_with("\t]\n}"));
}

fn graph_fixture() -> Vec<u8> {
    let param = |name: &str| {
        kv::object(vec![
            (
                "_class",
                kv::string("CNmControlParameterFloatNode::CDefinition"),
            ),
            ("m_nNodeIdx", kv::int32(0)),
            ("m_name", kv::string(name)),
        ])
    };
    let root = kv::object(vec![
        (
            "m_controlParameterIDs",
            typed_strings(&["crouch_fraction", "look_pitch"]),
        ),
        ("m_nRootNodeIdx", kv::int32(2)),
        (
            "m_nodes",
            kv::objects(vec![
                param("crouch_fraction"),
                param("look_pitch"),
                kv::object(vec![
                    ("_class", kv::string("CNmReferencePoseNode::CDefinition")),
                    ("m_nNodeIdx", kv::int32(2)),
                ]),
            ]),
        ),
        ("m_nodePaths", typed_strings(&["crouch", "pitch", "pose"])),
        ("m_resources", typed_strings(&["animgraphs/sub.vnmgraph"])),
    ]);
    let data = kv::encode(&Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root,
    })
    .unwrap();
    build_resource_with_tail(&[(*b"DATA", &data)], &[], 0).unwrap()
}

fn node_at(doc: &Document, index: i64) -> Node {
    kv::element(
        kv::get(&doc.root, "m_nodes").unwrap(),
        usize::try_from(index).unwrap(),
    )
    .unwrap()
}

fn int_field(node: &Node, key: &str) -> i64 {
    kv::as_int(kv::get(node, key).unwrap()).unwrap()
}

fn class(node: &Node) -> String {
    kv::as_str(kv::get(node, "_class").unwrap())
        .unwrap()
        .to_owned()
}

#[test]
fn skin_cycle_alternates_trigger_and_release_and_shows_the_next_skin() {
    for trigger in [
        Trigger::Crouch,
        Trigger::LookUpCrouch {
            pitch_degrees: 40.0,
        },
    ] {
        let mut graph = GraphEdit::new(&graph_fixture()).unwrap();
        let clips = ["c/s2.vnmclip", "c/s0.vnmclip", "c/s1.vnmclip"].map(String::from);
        let machine = graph.skin_cycle(&clips, &trigger).unwrap();
        let doc = graph.document();

        let root = node_at(doc, int_field(&doc.root, "m_nRootNodeIdx"));
        assert_eq!(class(&root), "CNmLayerBlendNode::CDefinition");
        assert_eq!(
            int_field(&root, "m_nBaseNodeIdx"),
            2,
            "the stock graph stays the base"
        );
        let layer = kv::element(kv::get(&root, "m_layerDefinition").unwrap(), 0).unwrap();
        assert_eq!(int_field(&layer, "m_nInputNodeIdx"), machine);
        assert_eq!(
            kv::as_str(kv::get(&layer, "m_blendMode").unwrap()).unwrap(),
            "Overlay"
        );

        let resources = kv::texts(kv::get(&doc.root, "m_resources").unwrap()).unwrap();
        let states = kv::get(&node_at(doc, machine), "m_stateDefinitions")
            .unwrap()
            .clone();
        assert_eq!(kv::len(&states), 6);
        let mut clip_nodes = std::collections::HashSet::new();
        let mut shown = Vec::new();
        for i in 0..6 {
            let definition = kv::element(&states, i).unwrap();
            let state = node_at(doc, int_field(&definition, "m_nStateNodeIdx"));
            let mask = node_at(doc, int_field(&state, "m_nLayerBoneMaskNodeIdx"));
            assert_eq!(
                kv::as_str(kv::get(&mask, "m_boneMaskID").unwrap()).unwrap(),
                "DMM_SkinGates"
            );
            let clip_index = int_field(&state, "m_nChildNodeIdx");
            assert!(
                clip_nodes.insert(clip_index),
                "states must not share clip nodes"
            );
            let clip = node_at(doc, clip_index);
            shown.push(
                resources[usize::try_from(int_field(&clip, "m_nDataSlotIdx")).unwrap()].clone(),
            );
            let transition =
                kv::element(kv::get(&definition, "m_transitionDefinitions").unwrap(), 0).unwrap();
            assert_eq!(
                int_field(&transition, "m_nTargetStateIdx"),
                ((i + 1) % 6) as i64
            );
            let condition = node_at(doc, int_field(&transition, "m_nConditionNodeIdx"));
            let expected = match (i % 2, &trigger) {
                (0, Trigger::LookUpCrouch { .. }) => "CNmAndNode::CDefinition",
                _ => "CNmFloatComparisonNode::CDefinition",
            };
            assert_eq!(class(&condition), expected);
        }
        // Idle shows skin k, the held state already shows the next skin.
        assert_eq!(
            shown,
            ["c/s2", "c/s0", "c/s0", "c/s1", "c/s1", "c/s2"].map(|s| format!("{s}.vnmclip"))
        );
    }
}

#[test]
fn look_up_trigger_needs_both_pitch_and_crouch() {
    let mut graph = GraphEdit::new(&graph_fixture()).unwrap();
    graph
        .skin_cycle(
            &["a.vnmclip".to_string()],
            &Trigger::LookUpCrouch {
                pitch_degrees: 35.0,
            },
        )
        .unwrap();
    let doc = graph.document();
    let nodes = kv::get(&doc.root, "m_nodes").unwrap();
    let and = (0..kv::len(nodes))
        .map(|i| kv::element(nodes, i).unwrap())
        .find(|n| class(n) == "CNmAndNode::CDefinition")
        .unwrap();
    let inputs = kv::ints(kv::get(&and, "m_conditionNodeIndices").unwrap()).unwrap();
    let compared: Vec<(i64, f64)> = inputs
        .iter()
        .map(|i| {
            let n = node_at(doc, *i);
            (
                int_field(&n, "m_nInputValueNodeIdx"),
                kv::tag_f64(
                    kv::get(&n, "m_flComparisonValue").unwrap().tag,
                    &kv::get(&n, "m_flComparisonValue").unwrap().val,
                )
                .unwrap(),
            )
        })
        .collect();
    assert_eq!(compared, vec![(1, 35.0), (0, 0.5)]);
}

#[test]
fn a_graph_without_the_trigger_parameter_is_rejected() {
    let graph = GraphEdit::new(&graph_fixture()).unwrap();
    assert!(graph.control_parameter("look_yaw").is_err());
    assert!(graph.control_parameter("CROUCH_FRACTION").is_ok());
}

#[test]
fn inverse_bind_undoes_the_rest_transform_of_a_chain() {
    let root = Transform {
        pos: [0.0, 0.0, 0.0],
        rot: [0.5, 0.5, 0.5, 0.5],
        scale: 1.0,
    };
    let pelvis = Transform {
        pos: [1.0, 86.0, -4.0],
        rot: [0.0, 0.0, 0.258_819, 0.965_926],
        scale: 1.0,
    };
    let world = root.then(&pelvis);
    let m = world.inverse_bind();
    let apply = |p: [f64; 3]| {
        [0, 1, 2]
            .map(|r| m[r * 4] * p[0] + m[r * 4 + 1] * p[1] + m[r * 4 + 2] * p[2] + m[r * 4 + 3])
    };
    for (got, want) in apply(world.pos).iter().zip([0.0; 3]) {
        assert!(
            (got - want).abs() < 1e-9,
            "the bone origin maps to the bind origin"
        );
    }
    assert_eq!(
        Transform::IDENTITY.inverse_bind(),
        [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0]
    );
}

fn material_fixture(name: &str, texture: &str) -> Vec<u8> {
    let root = kv::object(vec![
        ("m_materialName", kv::string(name)),
        (
            "m_textureParams",
            kv::objects(vec![kv::object(vec![
                ("m_name", kv::string("g_tColor")),
                ("m_pValue", kv::string(texture)),
            ])]),
        ),
    ]);
    let data = kv::encode(&Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root,
    })
    .unwrap();
    let base = build_resource_with_tail(
        &[(*b"RERL", &[8, 0, 0, 0, 0, 0, 0, 0]), (*b"DATA", &data)],
        &[],
        0,
    )
    .unwrap();
    res::add_references(&base, &[texture.to_owned()]).unwrap()
}

#[test]
fn donor_materials_and_textures_are_isolated_without_touching_stock_paths() {
    let stock_mat = "models/heroes_wip/drifter/materials/drifter_legs.vmat";
    let stock_tex = "models/heroes_wip/drifter/materials/drifter_legs_color.vtex";
    let stock_mat_bytes = material_fixture(stock_mat, stock_tex);

    let mut donor1 = std::collections::BTreeMap::new();
    donor1.insert(format!("{stock_tex}_c"), b"bunny-fishnet".to_vec());
    let mut donor2 = std::collections::BTreeMap::new();
    donor2.insert(format!("{stock_tex}_c"), b"bunny-fishnet".to_vec());
    let mut donor3 = std::collections::BTreeMap::new();
    donor3.insert(format!("{stock_tex}_c"), b"boxer-red".to_vec());

    let mut out_mats = std::collections::BTreeMap::new();
    let mut out_texs = std::collections::BTreeMap::new();
    let game = |path: &str| (path == format!("{stock_mat}_c")).then(|| stock_mat_bytes.clone());

    let (remap1, _) = assets::isolate_donor_materials(
        1,
        &[stock_mat.to_owned()],
        &donor1,
        &game,
        None,
        &mut out_mats,
        &mut out_texs,
    )
    .unwrap();
    let (remap2, _) = assets::isolate_donor_materials(
        2,
        &[stock_mat.to_owned()],
        &donor2,
        &game,
        None,
        &mut out_mats,
        &mut out_texs,
    )
    .unwrap();
    let (remap3, _) = assets::isolate_donor_materials(
        3,
        &[stock_mat.to_owned()],
        &donor3,
        &game,
        None,
        &mut out_mats,
        &mut out_texs,
    )
    .unwrap();

    // Stock path is never written into the addon.
    assert!(!out_mats.contains_key(&format!("{stock_mat}_c")));
    assert!(!out_texs.contains_key(&format!("{stock_tex}_c")));
    // Each donor gets its own isolated material path.
    assert_eq!(remap1[stock_mat], format!("dmm/s1/{stock_mat}"));
    assert_eq!(remap2[stock_mat], format!("dmm/s2/{stock_mat}"));
    assert_eq!(remap3[stock_mat], format!("dmm/s3/{stock_mat}"));
    // Identical texture bytes across donor1 and donor2 deduplicate to one file; donor3 gets its own.
    assert_eq!(out_texs.len(), 2);
    // Rewritten material RERL points to the isolated texture, not the stock path.
    let refs1 = res::references(&out_mats[&format!("dmm/s1/{stock_mat}_c")]).unwrap();
    assert!(refs1.iter().all(|(_, p)| p.starts_with("dmm/t/")));
}

#[test]
fn mip_cap_strips_top_mips_from_tail_and_updates_vtex_header() {
    use crate::source2::{DecodeOptions, resource::Resource, texture};
    // Build a 3-mip 32x32 BC7 texture (mips: 8x8=64B, 16x16=256B, 32x32=1024B).
    let mut header = vec![0u8; 40];
    header[0..2].copy_from_slice(&1u16.to_le_bytes()); // version
    header[20..22].copy_from_slice(&32u16.to_le_bytes());
    header[22..24].copy_from_slice(&32u16.to_le_bytes());
    header[24..26].copy_from_slice(&1u16.to_le_bytes()); // depth
    header[26] = 20; // BC7
    header[27] = 3; // mip_count
    header[28..32].copy_from_slice(&32u32.to_le_bytes()); // picmip0_res

    let mut tail = Vec::new();
    tail.extend(std::iter::repeat_n(0x11u8, 64)); // 8x8 (mip 2)
    tail.extend(std::iter::repeat_n(0x22u8, 256)); // 16x16 (mip 1)
    tail.extend(std::iter::repeat_n(0x33u8, 1024)); // 32x32 (mip 0)
    let raw = build_resource_with_tail(&[(*b"DATA", &header)], &tail, 1).unwrap();

    let capped = vtex_cap::cap_texture(&raw, Some(16));
    assert_eq!(capped.len(), raw.len() - 1024);
    let parsed = Resource::parse(&capped).unwrap();
    let info = texture::parse_texture_header(parsed.data_block().unwrap()).unwrap();
    assert_eq!((info.width, info.height, info.mip_count), (16, 16, 2));
    // New mip 0 must be the former 16x16 mip (0x22 bytes).
    let mip0 = texture::pixel_data(&parsed, &info, DecodeOptions::default()).unwrap();
    assert_eq!(mip0.len(), 256);
    assert!(mip0.iter().all(|&b| b == 0x22));
    // Already within cap -> unchanged.
    assert_eq!(vtex_cap::cap_texture(&capped, Some(16)), capped);
}
