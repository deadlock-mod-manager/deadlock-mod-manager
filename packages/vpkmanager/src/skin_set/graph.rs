//! AnimGraph2 edits: the skin cycle and the final gate layer.
use super::{
    Trigger,
    kv::{self, invalid},
    res,
    skeleton::GATES_MASK,
};
use crate::{
    error::Result,
    source2::kv3::wire::{Document, Node, Val},
};

pub(super) struct GraphEdit {
    raw: Vec<u8>,
    doc: Document,
    extra_refs: Vec<String>,
}

impl GraphEdit {
    pub fn new(raw: &[u8]) -> Result<Self> {
        let blocks = res::Blocks::parse(raw)?;
        let doc = kv::decode(
            blocks
                .find(b"DATA")
                .ok_or_else(|| invalid("Graph has no DATA"))?,
        )?;
        Ok(Self {
            raw: raw.to_vec(),
            doc,
            extra_refs: Vec::new(),
        })
    }

    fn nodes(&self) -> Result<&Node> {
        kv::get(&self.doc.root, "m_nodes")
    }

    fn node_count(&self) -> Result<usize> {
        Ok(kv::len(self.nodes()?))
    }

    pub fn root_index(&self) -> Result<i64> {
        kv::as_int(kv::get(&self.doc.root, "m_nRootNodeIdx")?)
    }

    pub fn control_parameter(&self, name: &str) -> Result<i64> {
        let ids = kv::texts(kv::get(&self.doc.root, "m_controlParameterIDs")?)?;
        ids.iter()
            .position(|id| id.eq_ignore_ascii_case(name))
            .map(|i| i as i64)
            .ok_or_else(|| invalid(format!("Hero graph has no {name} parameter")))
    }

    /// Append a node: `_class`, then its index, then `fields`.
    pub fn add(&mut self, path: &str, class: &str, fields: Vec<(&str, Node)>) -> Result<i64> {
        let index = self.node_count()? as i64;
        let mut all = vec![
            ("_class", kv::string(class)),
            ("m_nNodeIdx", kv::int32(index)),
        ];
        all.extend(fields);
        kv::push(kv::get_mut(&mut self.doc.root, "m_nodes")?, kv::object(all))?;
        kv::push_str(kv::get_mut(&mut self.doc.root, "m_nodePaths")?, path)?;
        Ok(index)
    }

    pub fn gates_mask(&mut self) -> Result<i64> {
        self.add(
            "DMM_Skin/GatesMask",
            "CNmBoneMaskNode::CDefinition",
            vec![("m_boneMaskID", kv::string(GATES_MASK))],
        )
    }

    fn resource_slot(&mut self, path: &str) -> Result<i64> {
        let resources = kv::get_mut(&mut self.doc.root, "m_resources")?;
        let slot = match &resources.val {
            Val::Typed { .. } | Val::Array(_) => kv::push(resources, kv::resource(path))?,
            _ => return Err(invalid("Graph resources are not an array")),
        };
        self.extra_refs.push(path.to_owned());
        Ok(slot as i64)
    }

    fn clip(&mut self, path: &str, label: &str) -> Result<i64> {
        let slot = self.resource_slot(path)?;
        self.clip_node(slot, label)
    }

    fn clip_node(&mut self, slot: i64, label: &str) -> Result<i64> {
        self.add(
            label,
            "CNmClipNode::CDefinition",
            vec![
                ("m_nPlayInReverseValueNodeIdx", kv::int32(-1)),
                ("m_bSampleRootMotion", kv::boolean(false)),
                ("m_bAllowLooping", kv::boolean(true)),
                ("m_nDataSlotIdx", kv::int(slot)),
                ("m_nResetTimeValueNodeIdx", kv::int32(-1)),
                ("m_graphEvents", kv::empty_array()),
                ("m_flSpeedMultiplier", kv::double(1.0)),
                ("m_nStartSyncEventOffset", kv::int(0)),
            ],
        )
    }

    /// Wrap the current root in a layer blend whose single Overlay layer plays
    /// `input` masked to the gates, and make it the root.
    pub fn final_layer(&mut self, input: i64, mask: i64, state_machine: bool) -> Result<()> {
        let base = self.root_index()?;
        let layer = kv::object(vec![
            ("m_nInputNodeIdx", kv::int32(input)),
            ("m_nWeightValueNodeIdx", kv::int32(-1)),
            (
                "m_nBoneMaskValueNodeIdx",
                kv::int32(if state_machine { -1 } else { mask }),
            ),
            ("m_nRootMotionWeightValueNodeIdx", kv::int32(-1)),
            ("m_bIsSynchronized", kv::boolean(false)),
            ("m_bIgnoreEvents", kv::boolean(true)),
            ("m_bIsStateMachineLayer", kv::boolean(state_machine)),
            ("m_blendMode", kv::string("Overlay")),
        ]);
        let index = self.add(
            "DMM_Skin/Final",
            "CNmLayerBlendNode::CDefinition",
            vec![
                ("m_nBaseNodeIdx", kv::int32(base)),
                ("m_bOnlySampleBaseRootMotion", kv::boolean(true)),
                ("m_layerDefinition", kv::objects(vec![layer])),
            ],
        )?;
        kv::set_int(kv::get_mut(&mut self.doc.root, "m_nRootNodeIdx")?, index);
        Ok(())
    }

    fn compare(&mut self, label: &str, parameter: i64, op: &str, value: f64) -> Result<i64> {
        self.add(
            &format!("DMM_SkinCycle/{label}"),
            "CNmFloatComparisonNode::CDefinition",
            vec![
                ("m_nInputValueNodeIdx", kv::int(parameter)),
                ("m_nComparandValueNodeIdx", kv::int32(-1)),
                ("m_comparison", kv::string(op)),
                ("m_flEpsilon", kv::double(0.0)),
                ("m_flComparisonValue", kv::double(value)),
            ],
        )
    }

    fn state(&mut self, name: &str, clip: i64, mask: i64) -> Result<i64> {
        self.add(
            &format!("DMM_SkinCycle/{name}"),
            "CNmStateNode::CDefinition",
            vec![
                ("m_nChildNodeIdx", kv::int32(clip)),
                ("m_entryEvents", kv::empty_array()),
                ("m_executeEvents", kv::empty_array()),
                ("m_exitEvents", kv::empty_array()),
                ("m_timedRemainingEvents", kv::empty_array()),
                ("m_timedElapsedEvents", kv::empty_array()),
                ("m_nLayerWeightNodeIdx", kv::int32(-1)),
                ("m_nLayerRootMotionWeightNodeIdx", kv::int32(-1)),
                ("m_nLayerBoneMaskNodeIdx", kv::int32(mask)),
                ("m_bIsOffState", kv::boolean(false)),
                (
                    "m_bUseActualElapsedTimeInStateForTimedEvents",
                    kv::boolean(false),
                ),
            ],
        )
    }

    fn transition(&mut self, label: &str, target_state: i64) -> Result<i64> {
        self.add(
            &format!("DMM_SkinCycle/{label}"),
            "CNmTransitionNode::CDefinition",
            vec![
                ("m_nTargetStateNodeIdx", kv::int32(target_state)),
                ("m_nDurationOverrideNodeIdx", kv::int32(-1)),
                ("m_timeOffsetOverrideNodeIdx", kv::int32(-1)),
                ("m_startBoneMaskNodeIdx", kv::int32(-1)),
                ("m_flDuration", kv::double(0.0)),
                (
                    "m_boneMaskBlendInTimePercentage",
                    kv::object(vec![("m_flValue", kv::double(0.33))]),
                ),
                ("m_flTimeOffset", kv::double(0.0)),
                (
                    "m_transitionOptions",
                    kv::object(vec![("m_flags", kv::uint32_zero())]),
                ),
                ("m_targetSyncIDNodeIdx", kv::int32(-1)),
                ("m_blendWeightEasing", kv::string("Linear")),
                ("m_rootMotionBlend", kv::string("Blend")),
            ],
        )
    }

    /// Cycle through `clips` (one per entry of the skin order). Each skin has
    /// an idle state and a held state for the next skin: the trigger enters the
    /// held state (showing the next skin) and releasing crouch settles there.
    pub fn skin_cycle(&mut self, clips: &[String], trigger: &Trigger) -> Result<i64> {
        let mask = self.gates_mask()?;
        let crouch = self.control_parameter("crouch_fraction")?;
        let down = self.compare("CrouchDown", crouch, "GreaterThanEqual", 0.5)?;
        let up = self.compare("CrouchUp", crouch, "LessThan", 0.5)?;
        let enter = match trigger {
            Trigger::Crouch => down,
            Trigger::LookUpCrouch { pitch_degrees } => {
                let pitch = self.control_parameter("look_pitch")?;
                let look_up = self.compare("LookUp", pitch, "GreaterThanEqual", *pitch_degrees)?;
                self.add(
                    "DMM_SkinCycle/LookUpAndCrouch",
                    "CNmAndNode::CDefinition",
                    vec![("m_conditionNodeIndices", kv::int32s(&[look_up, down]))],
                )?
            }
        };
        let mut slots = Vec::with_capacity(clips.len());
        for path in clips {
            slots.push(self.resource_slot(path)?);
        }
        // One clip node per state: two states sharing a child node fight over it
        // during transitions.
        let n = clips.len();
        let mut states = Vec::with_capacity(n * 2);
        for k in 0..n {
            let next = (k + 1) % n;
            for (name, skin) in [
                (format!("Skin{k}_Idle"), k),
                (format!("Skin{next}_Held"), next),
            ] {
                let clip = self.clip_node(slots[skin], &format!("DMM_SkinCycle/{name}/Clip"))?;
                states.push(self.state(&name, clip, mask)?);
            }
        }
        let mut definitions = Vec::with_capacity(states.len());
        for i in 0..states.len() {
            let next = (i + 1) % states.len();
            let condition = if i % 2 == 0 { enter } else { up };
            let transition = self.transition(&format!("Trans_{i}_to_{next}"), states[next])?;
            definitions.push(kv::object(vec![
                ("m_nStateNodeIdx", kv::int32(states[i])),
                ("m_nEntryConditionNodeIdx", kv::int32(-1)),
                (
                    "m_transitionDefinitions",
                    kv::objects(vec![kv::object(vec![
                        ("m_nTargetStateIdx", kv::int(next as i64)),
                        ("m_nConditionNodeIdx", kv::int32(condition)),
                        ("m_nTransitionNodeIdx", kv::int32(transition)),
                        ("m_bCanBeForced", kv::boolean(false)),
                    ])]),
                ),
            ]));
        }
        let machine = self.add(
            "DMM_SkinCycle",
            "CNmStateMachineNode::CDefinition",
            vec![
                ("m_stateDefinitions", kv::objects(definitions)),
                ("m_nDefaultStateIndex", kv::int(0)),
            ],
        )?;
        self.final_layer(machine, mask, true)?;
        Ok(machine)
    }

    /// Hero select and other menus: always show `clip`'s skin.
    pub fn default_skin(&mut self, clip: &str) -> Result<()> {
        let mask = self.gates_mask()?;
        let input = self.clip(clip, "DMM_Skin/DefaultClip")?;
        self.final_layer(input, mask, false)
    }

    #[cfg(test)]
    pub fn document(&self) -> &Document {
        &self.doc
    }

    pub fn finish(self) -> Result<Vec<u8>> {
        let data = kv::encode(&self.doc)?;
        let rebuilt = res::with_data(&self.raw, data)?;
        res::add_references(&rebuilt, &self.extra_refs)
    }
}
