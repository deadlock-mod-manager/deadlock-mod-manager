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
    let map = model::bone_map(&stock, &donor, &parents).unwrap();
    assert_eq!(
        map,
        vec![(0, true), (1, true), (1, false), (1, false), (2, true)]
    );
}

#[test]
fn bone_map_rejects_cycles_oob_and_mismatched_parents() {
    let stock = ["root_motion"].map(String::from);
    let donor = ["root_motion", "coat"].map(String::from);
    assert!(model::bone_map(&stock, &donor, &[-1, 1]).is_err());
    assert!(model::bone_map(&stock, &donor, &[1, 0]).is_err());
    assert!(model::bone_map(&stock, &donor, &[-1, 99]).is_err());
    assert!(model::bone_map(&stock, &donor, &[-1, -2]).is_err());
    assert!(model::bone_map(&stock, &donor, &[-1]).is_err());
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
    let mut rigs = super::skeleton::Skeletons::new(
        &model,
        None,
        &animation,
        1,
        super::cloth::ClothInfo::default(),
        std::collections::BTreeSet::new(),
    )
    .unwrap();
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

    let model_a = "models/heroes_wip/drifter/drifter.vmdl_c";
    let model_b = "models/heroes_wip/bebop/bebop.vmdl_c";
    let (remap1, _) = assets::isolate_donor_materials(
        model_a,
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
        model_a,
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
        model_a,
        3,
        &[stock_mat.to_owned()],
        &donor3,
        &game,
        None,
        &mut out_mats,
        &mut out_texs,
    )
    .unwrap();
    let (remap_other_hero, _) = assets::isolate_donor_materials(
        model_b,
        1,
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
    // Each donor gets its own isolated material path, and different heroes never collide at slot 1.
    assert!(remap1[stock_mat].ends_with(&format!("/s1/{stock_mat}")));
    assert!(remap2[stock_mat].ends_with(&format!("/s2/{stock_mat}")));
    assert!(remap3[stock_mat].ends_with(&format!("/s3/{stock_mat}")));
    assert_ne!(remap1[stock_mat], remap_other_hero[stock_mat]);
    // Identical texture bytes across donor1 and donor2 deduplicate to one file; donor3 gets its own.
    assert_eq!(out_texs.len(), 2);
    // Rewritten material RERL points to the isolated texture, not the stock path.
    let refs1 = res::references(&out_mats[&format!("{}_c", remap1[stock_mat])]).unwrap();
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

#[test]
fn mip_cap_rejects_unbounded_extra_data_and_checks_compression_flag() {
    use crate::source2::{resource::Resource, texture};
    let build_vtex = |extra_offset: u32, extra_count: u32, extra_bytes: &[u8]| {
        let mut header = vec![0u8; 40];
        header[0..2].copy_from_slice(&1u16.to_le_bytes());
        header[20..22].copy_from_slice(&32u16.to_le_bytes());
        header[22..24].copy_from_slice(&32u16.to_le_bytes());
        header[24..26].copy_from_slice(&1u16.to_le_bytes());
        header[26] = 20; // BC7
        header[27] = 3; // mip_count
        header[28..32].copy_from_slice(&32u32.to_le_bytes());
        header[32..36].copy_from_slice(&extra_offset.to_le_bytes());
        header[36..40].copy_from_slice(&extra_count.to_le_bytes());
        header.extend_from_slice(extra_bytes);
        let mut tail = Vec::new();
        tail.extend(std::iter::repeat_n(0x11u8, 64));
        tail.extend(std::iter::repeat_n(0x22u8, 256));
        tail.extend(std::iter::repeat_n(0x33u8, 1024));
        build_resource_with_tail(&[(*b"DATA", &header)], &tail, 1).unwrap()
    };

    // Huge extra_count in a 40-byte DATA block returns immediately without looping.
    let bogus = build_vtex(8, u32::MAX, &[]);
    assert_eq!(vtex_cap::cap_texture(&bogus, Some(16)), bogus);

    // Type-4 block with flag=0 (uncompressed) still caps down to 16x16.
    let mut extra_flag_zero = Vec::new();
    extra_flag_zero.extend_from_slice(&4u32.to_le_bytes()); // kind = COMPRESSED_MIP_SIZE
    extra_flag_zero.extend_from_slice(&8u32.to_le_bytes()); // rel offset from entry+4 -> +12
    extra_flag_zero.extend_from_slice(&4u32.to_le_bytes()); // size
    extra_flag_zero.extend_from_slice(&0u32.to_le_bytes()); // compressed = 0
    let uncompressed_block = build_vtex(8, 1, &extra_flag_zero);
    let capped = vtex_cap::cap_texture(&uncompressed_block, Some(16));
    assert_eq!(capped.len(), uncompressed_block.len() - 1024);
    let parsed = Resource::parse(&capped).unwrap();
    let info = texture::parse_texture_header(parsed.data_block().unwrap()).unwrap();
    assert_eq!((info.width, info.height, info.mip_count), (16, 16, 2));

    // Type-4 block with flag=1 (compressed) leaves bytes untouched.
    let mut extra_flag_one = extra_flag_zero.clone();
    extra_flag_one[12..16].copy_from_slice(&1u32.to_le_bytes());
    let compressed_block = build_vtex(8, 1, &extra_flag_one);
    assert_eq!(
        vtex_cap::cap_texture(&compressed_block, Some(16)),
        compressed_block
    );
}

#[test]
fn mip_cap_continues_shrinking_rectangular_textures_past_short_axis_4() {
    use crate::source2::{resource::Resource, texture};
    // 64x8 BC7 with 4 mips: 8x1 (32B), 16x2 (64B), 32x4 (128B), 64x8 (512B).
    let mut header = vec![0u8; 40];
    header[0..2].copy_from_slice(&1u16.to_le_bytes());
    header[20..22].copy_from_slice(&64u16.to_le_bytes());
    header[22..24].copy_from_slice(&8u16.to_le_bytes());
    header[24..26].copy_from_slice(&1u16.to_le_bytes());
    header[26] = 20; // BC7
    header[27] = 4; // mip_count
    header[28..32].copy_from_slice(&64u32.to_le_bytes());

    let mut tail = Vec::new();
    tail.extend(std::iter::repeat_n(0x11u8, 32)); // mip 3: 8x1
    tail.extend(std::iter::repeat_n(0x22u8, 64)); // mip 2: 16x2
    tail.extend(std::iter::repeat_n(0x33u8, 128)); // mip 1: 32x4
    tail.extend(std::iter::repeat_n(0x44u8, 512)); // mip 0: 64x8
    let raw = build_resource_with_tail(&[(*b"DATA", &header)], &tail, 1).unwrap();

    let capped = vtex_cap::cap_texture(&raw, Some(16));
    assert_eq!(capped.len(), raw.len() - (512 + 128));
    let parsed = Resource::parse(&capped).unwrap();
    let info = texture::parse_texture_header(parsed.data_block().unwrap()).unwrap();
    assert_eq!((info.width, info.height, info.mip_count), (16, 2, 2));
}

fn minimal_model_bytes(
    bone_names: &[&str],
    bone_parents: &[i64],
    bone_spheres: &[f64],
    remap_table: &[i64],
) -> Vec<u8> {
    let mdat_root = kv::object(vec![(
        "m_skeleton",
        kv::object(vec![("m_bones", kv::empty_array())]),
    )]);
    let mdat_bytes = kv::encode(&Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root: mdat_root,
    })
    .unwrap();
    let ctrl_root = kv::object(vec![(
        "embedded_meshes",
        kv::objects(vec![kv::object(vec![
            ("m_Name", kv::string("mesh0")),
            ("m_nMeshIndex", kv::int32(0)),
            ("m_nDataBlock", kv::int32(2)),
        ])]),
    )]);
    let data_root = kv::object(vec![
        (
            "m_modelSkeleton",
            kv::object(vec![
                ("m_boneName", typed_strings(bone_names)),
                ("m_nParent", kv::int32s(bone_parents)),
                ("m_boneSphere", kv::doubles(bone_spheres)),
            ]),
        ),
        ("m_remappingTableStarts", kv::int32s(&[0])),
        ("m_remappingTable", kv::int32s(remap_table)),
        ("m_refLODGroupMasks", kv::int32s(&[1])),
    ]);
    let ctrl_bytes = kv::encode(&Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root: ctrl_root,
    })
    .unwrap();
    let data_bytes = kv::encode(&Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root: data_root,
    })
    .unwrap();
    build_resource_with_tail(
        &[
            (*b"CTRL", &ctrl_bytes),
            (*b"DATA", &data_bytes),
            (*b"MDAT", &mdat_bytes),
        ],
        &[],
        0,
    )
    .unwrap()
}

#[test]
fn malformed_donor_palette_and_bone_spheres_return_errors_instead_of_panicking() {
    let stock_bytes = minimal_model_bytes(&["root_motion"], &[-1], &[1.0], &[0]);
    let mut stock = model::Model::load(&stock_bytes).unwrap();
    let stock_names = stock.bone_names().unwrap();

    // Out-of-bounds palette entry [1] on a 1-bone donor.
    let oob_palette_bytes = minimal_model_bytes(&["root_motion"], &[-1], &[1.0], &[1]);
    let oob_donor = model::Model::load(&oob_palette_bytes).unwrap();
    let map = model::bone_map(
        &stock_names,
        &oob_donor.bone_names().unwrap(),
        &oob_donor.bone_parents().unwrap(),
    )
    .unwrap();
    assert!(model::fold_donor_mesh(&stock_names, &oob_donor, 0, &map).is_err());

    // Negative palette entry [-1].
    let neg_palette_bytes = minimal_model_bytes(&["root_motion"], &[-1], &[1.0], &[-1]);
    let neg_donor = model::Model::load(&neg_palette_bytes).unwrap();
    assert!(model::fold_donor_mesh(&stock_names, &neg_donor, 0, &map).is_err());

    // Two m_boneSphere entries on a 1-bone donor.
    let extra_spheres_bytes = minimal_model_bytes(&["root_motion"], &[-1], &[1.0, 2.0], &[0]);
    let extra_spheres_donor = model::Model::load(&extra_spheres_bytes).unwrap();
    assert!(super::grow_bone_spheres(&mut stock, &extra_spheres_donor, &map).is_err());
}

#[test]
fn cloth_anchors_follow_phys_rods_and_exclude_limb_extremities() {
    let document = |root| Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root,
    };
    let vec3_array = |positions: &[[f64; 3]]| {
        let mut array = kv::empty_array();
        for pos in positions {
            kv::push(&mut array, kv::doubles(pos)).unwrap();
        }
        array
    };
    let vec4_array = |count: usize| {
        let mut array = kv::empty_array();
        for _ in 0..count {
            kv::push(&mut array, kv::doubles(&[0., 0., 0., 1.])).unwrap();
        }
        array
    };
    let pose_array = |count: usize| {
        let mut array = kv::empty_array();
        for _ in 0..count {
            kv::push(&mut array, kv::doubles(&[0., 0., 0., 1., 0., 0., 0., 1.])).unwrap();
        }
        array
    };
    // Coat particle sits right next to hand_R (1 unit away) and far from pelvis (30 units away).
    let model = document(kv::object(vec![(
        "m_modelSkeleton",
        kv::object(vec![
            (
                "m_boneName",
                typed_strings(&["root_motion", "pelvis", "arm_lower_R", "hand_R", "$cloth_0"]),
            ),
            ("m_nParent", kv::int32s(&[-1, 0, 1, 2, -1])),
            ("m_nFlag", kv::int32s(&[0, 0, 0, 0, 0])),
            ("m_boneSphere", kv::doubles(&[1., 1., 1., 1., 1.])),
            (
                "m_bonePosParent",
                vec3_array(&[
                    [0., 0., 0.],
                    [0., 0., 40.],
                    [20., 0., -10.],
                    [5., 0., -10.],
                    [26., 0., 20.],
                ]),
            ),
            ("m_boneRotParent", vec4_array(5)),
            ("m_boneScaleParent", kv::doubles(&[1., 1., 1., 1., 1.])),
        ]),
    )]));
    let animation = document(kv::object(vec![
        (
            "m_boneIDs",
            typed_strings(&["root_motion", "pelvis", "arm_lower_R", "hand_R"]),
        ),
        ("m_parentIndices", kv::int32s(&[-1, 0, 1, 2])),
        ("m_parentSpaceReferencePose", pose_array(4)),
        ("m_modelSpaceReferencePose", pose_array(4)),
    ]));

    // Without PHYS: proximity fallback skips arm_lower_R and hand_R and picks pelvis (1).
    let no_phys = super::skeleton::Skeletons::new(
        &model,
        None,
        &animation,
        0,
        super::cloth::ClothInfo::default(),
        std::collections::BTreeSet::new(),
    )
    .unwrap();
    assert_eq!(no_phys.anchor(4), 1);

    // With PHYS rods connecting $cloth_0 -> pelvis: anchors directly to pelvis (1).
    let phys_doc = document(kv::object(vec![(
        "m_pFeModel",
        kv::object(vec![
            ("m_nNodeCount", kv::int32(2)),
            ("m_nStaticNodes", kv::int32(1)),
            ("m_CtrlName", typed_strings(&["pelvis", "$cloth_0"])),
            ("m_NodeInvMasses", kv::doubles(&[0.0, 1.0])),
            ("m_SkelParents", kv::int32s(&[-1, 0])),
            (
                "m_Rods",
                kv::objects(vec![kv::object(vec![("nNode", kv::int32s(&[0, 1]))])]),
            ),
        ]),
    )]));
    let phys_bytes = kv::encode(&phys_doc).unwrap();
    let with_phys = super::skeleton::Skeletons::new(
        &model,
        Some(&phys_bytes),
        &animation,
        0,
        super::cloth::ClothInfo::default(),
        std::collections::BTreeSet::new(),
    )
    .unwrap();
    assert_eq!(with_phys.anchor(4), 1);
}

#[test]
fn mesh_blocks_collects_morph_and_legacy_vbib_blocks() {
    let mesh = kv::object(vec![
        ("m_nDataBlock", kv::int32(2)),
        ("m_nMorphBlock", kv::int32(5)),
        ("m_nVBIBBlock", kv::int32(3)),
        ("m_nToolsVBBlock", kv::int32(-1)),
    ]);
    assert_eq!(model::mesh_blocks(&mesh).unwrap(), vec![2, 5, 3]);
}

#[test]
fn child_graph_keeps_root_graph_free_of_custom_clips() {
    let params = typed_strings(&["crouch_fraction", "look_pitch"]);
    let nodes = kv::objects(vec![
        kv::object(vec![
            (
                "_class",
                kv::string("CNmControlParameterFloatNode::CDefinition"),
            ),
            ("m_nNodeIdx", kv::int(0)),
        ]),
        kv::object(vec![
            (
                "_class",
                kv::string("CNmControlParameterFloatNode::CDefinition"),
            ),
            ("m_nNodeIdx", kv::int(1)),
        ]),
        kv::object(vec![
            ("_class", kv::string("CNmReferencedGraphNode::CDefinition")),
            ("m_nNodeIdx", kv::int32(2)),
            ("m_nReferencedGraphIdx", kv::int32(0)),
            ("m_nFallbackNodeIdx", kv::int32(-1)),
        ]),
    ]);
    let root_doc = Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root: kv::object(vec![
            (
                "m_skeleton",
                kv::string("models/heroes_wip/abrams/abrams.vnmskel"),
            ),
            ("m_controlParameterIDs", params),
            ("m_persistentNodeIndices", kv::int32s(&[0, 1])),
            ("m_virtualParameterIDs", kv::empty_array()),
            ("m_virtualParameterNodeIndices", kv::empty_array()),
            ("m_nRootNodeIdx", kv::int32(2)),
            (
                "m_referencedGraphSlots",
                kv::objects(vec![kv::object(vec![
                    ("m_nNodeIdx", kv::int32(2)),
                    ("m_dataSlotIdx", kv::int(0)),
                ])]),
            ),
            ("m_externalGraphSlots", kv::empty_array()),
            ("m_externalPoseSlots", kv::empty_array()),
            (
                "m_nodePaths",
                typed_strings(&["crouch_fraction", "look_pitch", "StockChild"]),
            ),
            (
                "m_resources",
                Node {
                    tag: node::ARRAY_TYPE_BYTE_LENGTH,
                    flag: None,
                    val: Val::Typed {
                        sub: node::STRING,
                        sub_flag: Some(1),
                        items: vec![Val::String("animgraphs/stock_child.vnmgraph".into())],
                    },
                },
            ),
            ("m_nodes", nodes),
        ]),
    };
    let data_bytes = kv::encode(&root_doc).unwrap();
    let empty_rerl = [8u8, 0, 0, 0, 0, 0, 0, 0];
    let base_graph =
        build_resource_with_tail(&[(*b"RERL", &empty_rerl), (*b"DATA", &data_bytes)], &[], 0)
            .unwrap();
    let clips = vec![
        "models/heroes_wip/abrams/anim/dmm_skinset_skin0.vnmclip".to_owned(),
        "models/heroes_wip/abrams/anim/dmm_skinset_skin1.vnmclip".to_owned(),
    ];
    let child_path = "models/heroes_wip/abrams/anim/dmm_skinset_cycle.vnmgraph";

    let child_bytes = GraphEdit::build_cycle_child(
        &base_graph,
        &clips,
        &Trigger::LookUpCrouch {
            pitch_degrees: 40.0,
        },
    )
    .unwrap();
    let mut hero = GraphEdit::new(&base_graph).unwrap();
    hero.attach_cycle_child(child_path).unwrap();
    let hero_bytes = hero.finish().unwrap();

    // Root graph keeps zero `.vnmclip` resources and appends our child graph last.
    let hero_doc = kv::decode(
        res::Blocks::parse(&hero_bytes)
            .unwrap()
            .find(b"DATA")
            .unwrap(),
    )
    .unwrap();
    let root_resources = kv::texts(kv::get(&hero_doc.root, "m_resources").unwrap()).unwrap();
    assert_eq!(
        root_resources,
        vec!["animgraphs/stock_child.vnmgraph", child_path]
    );
    assert!(root_resources.iter().all(|r| !r.ends_with(".vnmclip")));
    let ref_slots = kv::get(&hero_doc.root, "m_referencedGraphSlots").unwrap();
    assert_eq!(kv::len(ref_slots), 2);
    let appended_slot = kv::element(ref_slots, 1).unwrap();
    assert_eq!(
        kv::as_int(kv::get(&appended_slot, "m_dataSlotIdx").unwrap()).unwrap(),
        1
    );

    // Child graph holds our custom clips and only depends on the skeleton + clips.
    let child_doc = kv::decode(
        res::Blocks::parse(&child_bytes)
            .unwrap()
            .find(b"DATA")
            .unwrap(),
    )
    .unwrap();
    let child_resources = kv::texts(kv::get(&child_doc.root, "m_resources").unwrap()).unwrap();
    assert_eq!(child_resources, clips);
    let child_refs: Vec<String> = res::references(&child_bytes)
        .unwrap()
        .into_iter()
        .map(|(_, path)| path)
        .collect();
    assert_eq!(
        child_refs,
        vec![
            "models/heroes_wip/abrams/abrams.vnmskel",
            clips[0].as_str(),
            clips[1].as_str(),
        ]
    );
}

#[test]
fn live_cloth_rebinds_single_skin_and_merges_two_skins() {
    let uint_array = |values: &[u64]| Node {
        tag: node::ARRAY_TYPE_AUXILIARY_BUFFER,
        flag: None,
        val: Val::Typed {
            sub: node::UINT32,
            sub_flag: None,
            items: values.iter().map(|&v| Val::UInt(v)).collect(),
        },
    };
    let uint_scalar = |v: u64| Node {
        tag: node::UINT32,
        flag: None,
        val: Val::UInt(v),
    };
    let ctrl_names = ["$cloth_pin", "pelvis", "$cloth_0", "$cloth_1"];
    let ctrl_hashes: Vec<u64> = ctrl_names
        .iter()
        .map(|n| u64::from(constraints::bone_hash(n)))
        .collect();
    let pose = || kv::doubles(&[0., 0., 0., 1., 0., 0., 0., 1.]);
    let mut poses = kv::empty_array();
    for _ in 0..4 {
        kv::push(&mut poses, pose()).unwrap();
    }
    let phys_doc = Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root: kv::object(vec![(
            "m_pFeModel",
            kv::object(vec![
                ("m_nNodeCount", uint_scalar(4)),
                ("m_nStaticNodes", uint_scalar(2)),
                ("m_nRotLockStaticNodes", uint_scalar(1)),
                ("m_nFirstPositionDrivenNode", uint_scalar(4)),
                ("m_nTreeDepth", uint_scalar(2)),
                ("m_CtrlName", typed_strings(&ctrl_names)),
                ("m_CtrlHash", uint_array(&ctrl_hashes)),
                ("m_InitPose", poses),
                ("m_NodeInvMasses", kv::doubles(&[0.0, 0.0, 1.0, 1.0])),
                ("m_SkelParents", kv::int32s(&[1, -1, 0, 2])),
                ("m_NodeCollisionRadii", kv::doubles(&[1.0, 1.0])),
                ("m_DynNodeFriction", kv::doubles(&[0.5, 0.5])),
                (
                    "m_CtrlOffsets",
                    kv::objects(vec![kv::object(vec![
                        ("nCtrlParent", uint_scalar(1)),
                        ("nCtrlChild", uint_scalar(0)),
                    ])]),
                ),
                (
                    "m_Rods",
                    kv::objects(vec![
                        kv::object(vec![("nNode", uint_array(&[0, 2]))]),
                        kv::object(vec![("nNode", uint_array(&[2, 3]))]),
                    ]),
                ),
                (
                    "m_SimdRods",
                    kv::objects(vec![kv::object(vec![(
                        "nNode",
                        Node {
                            tag: node::ARRAY_TYPE_BYTE_LENGTH,
                            flag: None,
                            val: Val::Typed {
                                sub: node::ARRAY_TYPE_AUXILIARY_BUFFER,
                                sub_flag: None,
                                items: vec![
                                    uint_array(&[0, 2, 0, 2]).val,
                                    uint_array(&[2, 3, 2, 3]).val,
                                ],
                            },
                        },
                    )])]),
                ),
                (
                    "m_TreeChildren",
                    kv::objects(vec![kv::object(vec![("nChild", uint_array(&[0, 1]))])]),
                ),
                ("m_TreeParents", uint_array(&[2, 2, 65535])),
                ("m_TreeCollisionMasks", uint_array(&[1, 2, 3])),
            ]),
        )]),
    };
    let phys_bytes = kv::encode(&phys_doc).unwrap();
    let skel_bones: Vec<String> = ["root_motion", "pelvis", "$cloth_0", "$cloth_1"]
        .into_iter()
        .map(str::to_owned)
        .collect();

    let info = super::cloth::inspect(Some(&phys_bytes), &skel_bones);
    assert_eq!(info.node_count, 4);
    assert!(info.can_merge);
    assert_eq!(
        info.driver_bones.iter().copied().collect::<Vec<_>>(),
        vec![1]
    );
    assert_eq!(
        info.sim_bones.iter().copied().collect::<Vec<_>>(),
        vec![2, 3]
    );

    // Single-skin rebind renames skeleton-bound nodes and keeps internal pin intact.
    let single = super::cloth::build_phys(&phys_bytes, &skel_bones, &[0]).unwrap();
    let single_doc = kv::decode(&single).unwrap();
    let single_fe = kv::get(&single_doc.root, "m_pFeModel").unwrap();
    let single_names = kv::texts(kv::get(single_fe, "m_CtrlName").unwrap()).unwrap();
    assert_eq!(
        single_names,
        vec![
            "$cloth_pin",
            "pelvis_dmm0",
            "$cloth_0_dmm0",
            "$cloth_1_dmm0"
        ]
    );
    let single_hashes = kv::ints(kv::get(single_fe, "m_CtrlHash").unwrap()).unwrap();
    assert_eq!(
        single_hashes[1],
        i64::from(constraints::bone_hash("pelvis_dmm0"))
    );

    // Two-skin merge doubles counts, keeps static bands before dynamic bands, and builds a valid BVH.
    let merged = super::cloth::build_phys(&phys_bytes, &skel_bones, &[0, 1]).unwrap();
    let merged_doc = kv::decode(&merged).unwrap();
    let merged_fe = kv::get(&merged_doc.root, "m_pFeModel").unwrap();
    assert_eq!(
        kv::as_int(kv::get(merged_fe, "m_nNodeCount").unwrap()).unwrap(),
        8
    );
    assert_eq!(
        kv::as_int(kv::get(merged_fe, "m_nStaticNodes").unwrap()).unwrap(),
        4
    );
    assert_eq!(
        kv::as_int(kv::get(merged_fe, "m_nRotLockStaticNodes").unwrap()).unwrap(),
        2
    );
    let merged_names = kv::texts(kv::get(merged_fe, "m_CtrlName").unwrap()).unwrap();
    assert_eq!(
        merged_names,
        vec![
            "$cloth_pin_dmm0",
            "$cloth_pin_dmm1",
            "pelvis_dmm0",
            "pelvis_dmm1",
            "$cloth_0_dmm0",
            "$cloth_1_dmm0",
            "$cloth_0_dmm1",
            "$cloth_1_dmm1",
        ]
    );
    let merged_hashes = kv::ints(kv::get(merged_fe, "m_CtrlHash").unwrap()).unwrap();
    for (name, hash) in merged_names.iter().zip(merged_hashes.iter()) {
        assert_eq!(*hash, i64::from(constraints::bone_hash(name)));
    }
    let rods = kv::get(merged_fe, "m_Rods").unwrap();
    assert_eq!(kv::len(rods), 4);
    assert_eq!(
        kv::ints(kv::get(&kv::element(rods, 0).unwrap(), "nNode").unwrap()).unwrap(),
        vec![0, 4]
    );
    assert_eq!(
        kv::ints(kv::get(&kv::element(rods, 2).unwrap(), "nNode").unwrap()).unwrap(),
        vec![1, 6]
    );
    let tree_parents = kv::ints(kv::get(merged_fe, "m_TreeParents").unwrap()).unwrap();
    assert_eq!(tree_parents.len(), 7);
    assert_eq!(*tree_parents.last().unwrap(), 65535);
    assert_eq!(kv::len(kv::get(merged_fe, "m_TreeChildren").unwrap()), 3);
}

fn merge_cloth_fixture(names: &[&str], mut fields: Vec<(&str, Node)>) -> Node {
    fields.extend([
        ("m_nNodeCount", kv::int(names.len() as i64)),
        ("m_nStaticNodes", kv::int(1)),
        ("m_CtrlName", typed_strings(names)),
    ]);
    let doc = Document {
        format: Format([0; 16]),
        strings: Vec::new(),
        root: kv::object(vec![("m_pFeModel", kv::object(fields))]),
    };
    let merged = super::cloth::build_phys(&kv::encode(&doc).unwrap(), &[], &[0, 1]).unwrap();
    let decoded = kv::decode(&merged).unwrap();
    kv::get(&decoded.root, "m_pFeModel").unwrap().clone()
}

#[test]
fn cloth_source_elements_group_edges_and_triangles_across_copies() {
    let fe = merge_cloth_fixture(
        &["pin", "a", "b"],
        vec![("m_SourceElems", kv::int32s(&[0, 1, 1, 0, 0, 1, 0, 1, 2]))],
    );
    assert_eq!(
        kv::ints(kv::get(&fe, "m_SourceElems").unwrap()).unwrap(),
        [0, 2, 2, 0, 0, 2, 1, 4, 0, 2, 3, 1, 4, 5]
    );
}

#[test]
fn cloth_fit_matrices_address_their_own_static_and_dynamic_weights() {
    let fe = merge_cloth_fixture(
        &["pin", "a", "b"],
        vec![
            (
                "m_FitMatrices",
                kv::objects(vec![kv::object(vec![
                    ("nNode", kv::int(2)),
                    ("nBeginDynamic", kv::int(1)),
                    ("nEnd", kv::int(2)),
                ])]),
            ),
            (
                "m_FitWeights",
                kv::objects(vec![
                    kv::object(vec![("nNode", kv::int(0))]),
                    kv::object(vec![("nNode", kv::int(1))]),
                ]),
            ),
        ],
    );
    let column = |table, field| {
        kv::elements(kv::get(&fe, table).unwrap())
            .into_iter()
            .map(|(_, row)| kv::as_int(kv::val_get(row, field).unwrap()).unwrap())
            .collect::<Vec<_>>()
    };
    assert_eq!(column("m_FitMatrices", "nEnd"), [2, 4]);
    assert_eq!(column("m_FitMatrices", "nBeginDynamic"), [1, 3]);
    assert_eq!(column("m_FitMatrices", "nNode"), [3, 5]);
    assert_eq!(column("m_FitWeights", "nNode"), [0, 2, 1, 4]);
}

#[test]
fn cloth_single_leaf_copies_share_a_new_collision_root() {
    let fe = merge_cloth_fixture(
        &["pin", "a"],
        vec![
            ("m_TreeChildren", kv::empty_array()),
            ("m_TreeParents", kv::int32s(&[65535])),
            ("m_TreeCollisionMasks", kv::int32s(&[15])),
            ("m_nTreeDepth", kv::int(0)),
        ],
    );
    let children = kv::get(&fe, "m_TreeChildren").unwrap();
    assert_eq!(kv::len(children), 1);
    let root = kv::element(children, 0).unwrap();
    assert_eq!(kv::ints(kv::get(&root, "nChild").unwrap()).unwrap(), [0, 1]);
    assert_eq!(
        kv::ints(kv::get(&fe, "m_TreeParents").unwrap()).unwrap(),
        [2, 2, 65535]
    );
    assert_eq!(
        kv::ints(kv::get(&fe, "m_TreeCollisionMasks").unwrap()).unwrap(),
        [15, 15, 15]
    );
    assert_eq!(
        kv::as_int(kv::get(&fe, "m_nTreeDepth").unwrap()).unwrap(),
        1
    );
}
