//! In-place editing helpers for KV3 wire documents.
//!
//! Skin sets append graph nodes, skeleton bones and clip tracks to Valve
//! resources whose loaders are strict about wire framing (typed arrays, value
//! tags), so every edit works on [`Node`]s rather than folded `Value`s.
use crate::{
    error::{Result, VpkManagerError},
    source2::kv3::{
        node,
        wire::{self, Document, Node, Val},
    },
};

pub(super) fn invalid(message: impl Into<String>) -> VpkManagerError {
    VpkManagerError::Invalid(message.into())
}

pub(super) fn decode(payload: &[u8]) -> Result<Document> {
    Ok(wire::decode_document(payload)?)
}

pub(super) fn encode(document: &Document) -> Result<Vec<u8>> {
    Ok(wire::encode_v5(document)?)
}

// --- construction -------------------------------------------------------------

pub(super) fn string(value: &str) -> Node {
    Node {
        tag: node::STRING,
        flag: None,
        val: Val::String(value.into()),
    }
}

/// A string carrying the KV3 `resource` flag (graph resource slots).
pub(super) fn resource(value: &str) -> Node {
    Node {
        tag: node::STRING,
        flag: Some(1),
        val: Val::String(value.into()),
    }
}

/// Valve's compact integer encoding: 0 and 1 use the implied INT64 tags.
pub(super) fn int(value: i64) -> Node {
    match value {
        0 => Node {
            tag: node::INT64_ZERO,
            flag: None,
            val: Val::Implied,
        },
        1 => Node {
            tag: node::INT64_ONE,
            flag: None,
            val: Val::Implied,
        },
        _ => int32(value),
    }
}

pub(super) fn int32(value: i64) -> Node {
    Node {
        tag: node::INT32,
        flag: None,
        val: Val::Int(value),
    }
}

pub(super) fn uint32_zero() -> Node {
    Node {
        tag: node::UINT32_ZERO,
        flag: None,
        val: Val::Implied,
    }
}

/// Valve's compact double encoding: 0 and 1 use the implied tags.
#[allow(clippy::float_cmp)]
pub(super) fn double(value: f64) -> Node {
    if value == 0.0 {
        Node {
            tag: node::DOUBLE_ZERO,
            flag: None,
            val: Val::Implied,
        }
    } else if value == 1.0 {
        Node {
            tag: node::DOUBLE_ONE,
            flag: None,
            val: Val::Implied,
        }
    } else {
        double_exact(value)
    }
}

pub(super) fn double_exact(value: f64) -> Node {
    Node {
        tag: node::DOUBLE,
        flag: None,
        val: Val::F64(value),
    }
}

pub(super) fn boolean(value: bool) -> Node {
    let tag = if value {
        node::BOOLEAN_TRUE
    } else {
        node::BOOLEAN_FALSE
    };
    Node {
        tag,
        flag: None,
        val: Val::Implied,
    }
}

pub(super) fn object(fields: Vec<(&str, Node)>) -> Node {
    Node {
        tag: node::OBJECT,
        flag: None,
        val: Val::Object(fields.into_iter().map(|(k, v)| (k.to_owned(), v)).collect()),
    }
}

pub(super) fn empty_array() -> Node {
    Node {
        tag: node::ARRAY,
        flag: None,
        val: Val::Array(Vec::new()),
    }
}

/// A typed array of objects (Valve uses byte-length framing below 256 items).
pub(super) fn objects(items: Vec<Node>) -> Node {
    if items.is_empty() {
        return empty_array();
    }
    let mut out = Node {
        tag: node::ARRAY_TYPE_BYTE_LENGTH,
        flag: None,
        val: Val::Typed {
            sub: node::OBJECT,
            sub_flag: None,
            items: items.into_iter().map(|n| n.val).collect(),
        },
    };
    fix_framing(&mut out);
    out
}

/// Numeric vector in the auxiliary buffer (positions, quaternions, poses).
pub(super) fn doubles(values: &[f64]) -> Node {
    Node {
        tag: node::ARRAY_TYPE_AUXILIARY_BUFFER,
        flag: None,
        val: Val::Typed {
            sub: node::DOUBLE,
            sub_flag: None,
            items: values.iter().map(|v| Val::F64(*v)).collect(),
        },
    }
}

pub(super) fn int32s(values: &[i64]) -> Node {
    Node {
        tag: node::ARRAY_TYPE_AUXILIARY_BUFFER,
        flag: None,
        val: Val::Typed {
            sub: node::INT32,
            sub_flag: None,
            items: values.iter().map(|v| Val::Int(*v)).collect(),
        },
    }
}

/// Byte-length and auxiliary framings carry a one-byte count.
pub(super) fn fix_framing(node: &mut Node) {
    if matches!(
        node.tag,
        node::ARRAY_TYPE_BYTE_LENGTH | node::ARRAY_TYPE_AUXILIARY_BUFFER
    ) && len(node) > 255
    {
        node.tag = node::ARRAY_TYPED;
    }
}

// --- reading -------------------------------------------------------------------

pub(super) fn val_get<'a>(val: &'a Val, key: &str) -> Option<&'a Node> {
    match val {
        Val::Object(m) => m.iter().find(|(k, _)| k == key).map(|(_, n)| n),
        _ => None,
    }
}

pub(super) fn val_get_mut<'a>(val: &'a mut Val, key: &str) -> Option<&'a mut Node> {
    match val {
        Val::Object(m) => m.iter_mut().find(|(k, _)| k == key).map(|(_, n)| n),
        _ => None,
    }
}

pub(super) fn get<'a>(node: &'a Node, key: &str) -> Result<&'a Node> {
    val_get(&node.val, key).ok_or_else(|| invalid(format!("Missing field {key}")))
}

pub(super) fn get_mut<'a>(node: &'a mut Node, key: &str) -> Result<&'a mut Node> {
    val_get_mut(&mut node.val, key).ok_or_else(|| invalid(format!("Missing field {key}")))
}

pub(super) fn len(node: &Node) -> usize {
    match &node.val {
        Val::Array(items) => items.len(),
        Val::Typed { items, .. } => items.len(),
        _ => 0,
    }
}

/// Elements as `(tag, value)` pairs for both generic and typed arrays.
pub(super) fn elements(node: &Node) -> Vec<(u8, &Val)> {
    match &node.val {
        Val::Array(items) => items.iter().map(|n| (n.tag, &n.val)).collect(),
        Val::Typed { sub, items, .. } => items.iter().map(|v| (*sub, v)).collect(),
        _ => Vec::new(),
    }
}

pub(super) fn elements_mut(node: &mut Node) -> Vec<(u8, &mut Val)> {
    match &mut node.val {
        Val::Array(items) => items.iter_mut().map(|n| (n.tag, &mut n.val)).collect(),
        Val::Typed { sub, items, .. } => {
            let sub = *sub;
            items.iter_mut().map(|v| (sub, v)).collect()
        }
        _ => Vec::new(),
    }
}

/// Element `index` as a standalone node (cloned).
pub(super) fn element(node: &Node, index: usize) -> Result<Node> {
    match &node.val {
        Val::Array(items) => items.get(index).cloned(),
        Val::Typed {
            sub,
            sub_flag,
            items,
        } => items.get(index).map(|v| Node {
            tag: *sub,
            flag: *sub_flag,
            val: v.clone(),
        }),
        _ => None,
    }
    .ok_or_else(|| invalid(format!("Missing array element {index}")))
}

/// Append to a generic or typed array, keeping the framing valid.
pub(super) fn push(array: &mut Node, item: Node) -> Result<usize> {
    let index = len(array);
    match &mut array.val {
        Val::Array(items) => items.push(item),
        Val::Typed { sub, items, .. } => {
            if item.tag != *sub {
                return Err(invalid(format!(
                    "Typed array expects tag {sub}, got {}",
                    item.tag
                )));
            }
            items.push(item.val);
        }
        _ => return Err(invalid("Not an array")),
    }
    fix_framing(array);
    Ok(index)
}

pub(super) fn tag_int(tag: u8, val: &Val) -> Option<i64> {
    match (tag, val) {
        (node::INT64_ZERO | node::UINT32_ZERO, _) => Some(0),
        (node::INT64_ONE | node::UINT32_ONE, _) => Some(1),
        (_, Val::Int(i)) => Some(*i),
        (_, Val::UInt(u)) => i64::try_from(*u).ok(),
        _ => None,
    }
}

pub(super) fn tag_f64(tag: u8, val: &Val) -> Option<f64> {
    match (tag, val) {
        (node::DOUBLE_ZERO, _) => Some(0.0),
        (node::DOUBLE_ONE, _) => Some(1.0),
        (_, Val::F64(d)) => Some(*d),
        (_, Val::F32(f)) => Some(f64::from(*f)),
        (_, Val::Int(i)) => Some(*i as f64),
        (_, Val::UInt(u)) => Some(*u as f64),
        _ => None,
    }
}

pub(super) fn as_int(node: &Node) -> Result<i64> {
    tag_int(node.tag, &node.val).ok_or_else(|| invalid("Expected an integer"))
}

pub(super) fn as_bool(node: &Node) -> bool {
    match (node.tag, &node.val) {
        (node::BOOLEAN_TRUE, _) => true,
        (_, Val::Bool(b)) => *b == 1,
        _ => false,
    }
}

pub(super) fn as_str(node: &Node) -> Result<&str> {
    match &node.val {
        Val::String(s) => Ok(s),
        _ => Err(invalid("Expected a string")),
    }
}

pub(super) fn ints(node: &Node) -> Result<Vec<i64>> {
    elements(node)
        .into_iter()
        .map(|(t, v)| tag_int(t, v).ok_or_else(|| invalid("Expected integers")))
        .collect()
}

pub(super) fn floats(node: &Node) -> Result<Vec<f64>> {
    elements(node)
        .into_iter()
        .map(|(t, v)| tag_f64(t, v).ok_or_else(|| invalid("Expected numbers")))
        .collect()
}

pub(super) fn texts(node: &Node) -> Result<Vec<String>> {
    elements(node)
        .into_iter()
        .map(|(_, v)| match v {
            Val::String(s) => Ok(s.clone()),
            _ => Err(invalid("Expected strings")),
        })
        .collect()
}

// --- writing -------------------------------------------------------------------

/// Set an integer, keeping unsigned tags unsigned and using Valve's compact
/// INT64 0/1 tags for signed fields.
pub(super) fn set_int(node: &mut Node, value: i64) {
    match node.tag {
        node::UINT32 | node::UINT64 | node::UINT16 | node::UINT32_ZERO | node::UINT32_ONE => {
            *node = match value {
                0 => Node {
                    tag: node::UINT32_ZERO,
                    flag: node.flag,
                    val: Val::Implied,
                },
                1 => Node {
                    tag: node::UINT32_ONE,
                    flag: node.flag,
                    val: Val::Implied,
                },
                _ => Node {
                    tag: node::UINT32,
                    flag: node.flag,
                    val: Val::UInt(value as u64),
                },
            };
        }
        _ => {
            let flag = node.flag;
            *node = int(value);
            node.flag = flag;
        }
    }
}

/// Set a value inside a typed array element slot (the tag is shared).
pub(super) fn set_typed_int(sub: u8, val: &mut Val, value: i64) {
    *val = match sub {
        node::UINT32 | node::UINT64 | node::UINT16 => Val::UInt(value as u64),
        _ => Val::Int(value),
    };
}

pub(super) fn set_double(node: &mut Node, value: f64) {
    let flag = node.flag;
    *node = double(value);
    node.flag = flag;
}

fn typed_sub(array: &Node) -> Option<(u8, Option<u8>)> {
    match &array.val {
        Val::Typed { sub, sub_flag, .. } => Some((*sub, *sub_flag)),
        _ => None,
    }
}

pub(super) fn push_int(array: &mut Node, value: i64) -> Result<usize> {
    match typed_sub(array) {
        Some((sub, flag)) => {
            let mut val = Val::Int(0);
            set_typed_int(sub, &mut val, value);
            push(
                array,
                Node {
                    tag: sub,
                    flag,
                    val,
                },
            )
        }
        None => push(array, int(value)),
    }
}

pub(super) fn push_f64(array: &mut Node, value: f64) -> Result<usize> {
    match typed_sub(array) {
        Some((sub, flag)) => {
            #[allow(clippy::cast_possible_truncation)]
            let val = if sub == node::FLOAT {
                Val::F32(value as f32)
            } else {
                Val::F64(value)
            };
            push(
                array,
                Node {
                    tag: sub,
                    flag,
                    val,
                },
            )
        }
        None => push(array, double(value)),
    }
}

pub(super) fn push_str(array: &mut Node, value: &str) -> Result<usize> {
    match typed_sub(array) {
        Some((sub, flag)) => push(
            array,
            Node {
                tag: sub,
                flag,
                val: Val::String(value.into()),
            },
        ),
        None => push(array, string(value)),
    }
}

pub(super) fn set_bool(node: &mut Node, value: bool) {
    let flag = node.flag;
    *node = boolean(value);
    node.flag = flag;
}

/// Set element `index` of a generic or typed integer array.
pub(super) fn set_element_int(array: &mut Node, index: usize, value: i64) -> Result<()> {
    match &mut array.val {
        Val::Array(items) => set_int(
            items
                .get_mut(index)
                .ok_or_else(|| invalid("Array index out of range"))?,
            value,
        ),
        Val::Typed { sub, items, .. } => {
            let sub = *sub;
            set_typed_int(
                sub,
                items
                    .get_mut(index)
                    .ok_or_else(|| invalid("Array index out of range"))?,
                value,
            );
        }
        _ => return Err(invalid("Not an array")),
    }
    Ok(())
}

/// Set element `index` of a generic or typed float array.
pub(super) fn set_element_f64(array: &mut Node, index: usize, value: f64) -> Result<()> {
    match &mut array.val {
        Val::Array(items) => set_double(
            items
                .get_mut(index)
                .ok_or_else(|| invalid("Array index out of range"))?,
            value,
        ),
        Val::Typed { sub, items, .. } => {
            #[allow(clippy::cast_possible_truncation)]
            let val = if *sub == node::FLOAT {
                Val::F32(value as f32)
            } else {
                Val::F64(value)
            };
            *items
                .get_mut(index)
                .ok_or_else(|| invalid("Array index out of range"))? = val;
        }
        _ => return Err(invalid("Not an array")),
    }
    Ok(())
}
