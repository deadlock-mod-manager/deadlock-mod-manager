use crate::ast::*;
use crate::error::{KvError, Result};
use crate::types::{
    CommentNode, CommentPosition, CommentStyle, DiffEntry, DiffOp, DiffStats, DocumentDiff,
    KeyValuesObject, KeyValuesValue, NodeType, Position, WhitespaceNode,
};
use std::collections::HashMap;

const ZERO_POS: Position = Position {
    offset: 0,
    line: 0,
    column: 0,
};

fn ws_node(raw: impl Into<String>) -> WhitespaceNode {
    let raw = raw.into();
    WhitespaceNode {
        node_type: NodeType::Whitespace,
        start: ZERO_POS,
        end: ZERO_POS,
        value: raw.clone(),
        raw,
    }
}

fn quoted_string_node(value: impl Into<String>) -> StringNode {
    let value = value.into();
    StringNode {
        node_type: NodeType::String,
        start: ZERO_POS,
        end: ZERO_POS,
        raw: format!("\"{}\"", value),
        value,
        quoted: true,
        quote_char: Some("\"".to_string()),
    }
}

fn kv_node(key: &str, value: ValueNode, separator: impl Into<String>) -> KeyValueNode {
    KeyValueNode {
        node_type: NodeType::KeyValue,
        start: ZERO_POS,
        end: ZERO_POS,
        raw: String::new(),
        key: quoted_string_node(key),
        value,
        separator: Some(ws_node(separator)),
        conditional_separator: None,
        conditional: None,
    }
}

fn token_node(token_type: &str, value: &str) -> TokenNode {
    TokenNode {
        node_type: NodeType::Token,
        start: ZERO_POS,
        end: ZERO_POS,
        raw: value.to_string(),
        token_type: token_type.to_string(),
        value: value.to_string(),
    }
}

fn diff_entry(
    op: DiffOp,
    path: String,
    old_value: Option<KeyValuesValue>,
    new_value: Option<KeyValuesValue>,
) -> DiffEntry {
    DiffEntry {
        op,
        path,
        old_value,
        new_value,
        comment: None,
        old_comment: None,
        new_comment: None,
        comment_position: None,
    }
}

fn join_path(path: &str, key: &str) -> String {
    if path.is_empty() {
        key.to_string()
    } else {
        let mut full = String::with_capacity(path.len() + 1 + key.len());
        full.push_str(path);
        full.push('.');
        full.push_str(key);
        full
    }
}

pub struct DiffGenerator;

impl DiffGenerator {
    /// Generate diff between two data objects
    pub fn generate_diff(source: &KeyValuesObject, target: &KeyValuesObject) -> DocumentDiff {
        let mut changes = Vec::new();
        Self::compare_objects(source, target, "", &mut changes);
        DocumentDiff { changes }
    }

    fn compare_objects(
        src_obj: &KeyValuesObject,
        tgt_obj: &KeyValuesObject,
        path: &str,
        changes: &mut Vec<DiffEntry>,
    ) {
        // Check for removed keys
        for (key, src_value) in src_obj {
            if !tgt_obj.contains_key(key) {
                changes.push(diff_entry(
                    DiffOp::Remove,
                    join_path(path, key),
                    Some(src_value.clone()),
                    None,
                ));
            }
        }

        // Check for added or modified keys
        for (key, tgt_value) in tgt_obj {
            if let Some(src_value) = src_obj.get(key) {
                match (src_value, tgt_value) {
                    (KeyValuesValue::Object(src_child), KeyValuesValue::Object(tgt_child)) => {
                        let full_path = join_path(path, key);
                        Self::compare_objects(src_child, tgt_child, &full_path, changes);
                    }
                    _ if !values_equal(src_value, tgt_value) => {
                        changes.push(diff_entry(
                            DiffOp::Replace,
                            join_path(path, key),
                            Some(src_value.clone()),
                            Some(tgt_value.clone()),
                        ));
                    }
                    _ => {}
                }
            } else {
                changes.push(diff_entry(
                    DiffOp::Add,
                    join_path(path, key),
                    None,
                    Some(tgt_value.clone()),
                ));
            }
        }
    }

    /// Get statistics about a diff
    pub fn get_stats(diff: &DocumentDiff) -> DiffStats {
        let mut stats = DiffStats {
            total: diff.changes.len(),
            added: 0,
            removed: 0,
            modified: 0,
        };

        for change in &diff.changes {
            match change.op {
                DiffOp::Add => stats.added += 1,
                DiffOp::Remove => stats.removed += 1,
                DiffOp::Replace => stats.modified += 1,
            }
        }

        stats
    }

    /// Format diff as human-readable string
    pub fn format_diff(diff: &DocumentDiff) -> String {
        if diff.changes.is_empty() {
            return "No changes".to_string();
        }

        let mut output = format!("{} change(s):\n\n", diff.changes.len());

        for change in &diff.changes {
            match change.op {
                DiffOp::Add => {
                    if let Some(new_val) = &change.new_value {
                        output.push_str(&format!(
                            "+ Add {} = {}\n",
                            change.path,
                            Self::format_value(new_val)
                        ));
                    } else {
                        output.push_str(&format!("+ Add {} = <missing value>\n", change.path));
                    }
                }
                DiffOp::Remove => {
                    if let Some(old_val) = &change.old_value {
                        output.push_str(&format!(
                            "- Remove {} (was: {})\n",
                            change.path,
                            Self::format_value(old_val)
                        ));
                    } else {
                        output.push_str(&format!(
                            "- Remove {} (was: <missing value>)\n",
                            change.path
                        ));
                    }
                }
                DiffOp::Replace => {
                    output.push_str(&format!("~ Replace {}\n", change.path));
                    if let Some(old_val) = &change.old_value {
                        output.push_str(&format!("  - Old: {}\n", Self::format_value(old_val)));
                    } else {
                        output.push_str(&format!("  - Old: <missing value>\n"));
                    }
                    if let Some(new_val) = &change.new_value {
                        output.push_str(&format!("  + New: {}\n", Self::format_value(new_val)));
                    } else {
                        output.push_str(&format!("  + New: <missing value>\n"));
                    }
                }
            }
        }

        output
    }

    fn format_value(value: &KeyValuesValue) -> String {
        serde_json::to_string(value).unwrap_or_else(|_| "???".to_string())
    }
}

pub struct DiffApplicator;

impl DiffApplicator {
    /// Apply diff to data object (creates a new object)
    pub fn apply_to_data(source: &KeyValuesObject, diff: &DocumentDiff) -> Result<KeyValuesObject> {
        let mut result = source.clone();

        for change in &diff.changes {
            Self::apply_change(&mut result, change)?;
        }

        Ok(result)
    }

    fn apply_change(data: &mut KeyValuesObject, change: &DiffEntry) -> Result<()> {
        let path_parts: Vec<&str> = change.path.split('.').collect();
        let last_key = path_parts.last().ok_or_else(|| KvError::InvalidPath {
            path: change.path.clone(),
        })?;

        // Navigate to parent object
        let mut current = data;
        for part in &path_parts[..path_parts.len() - 1] {
            if !current.contains_key(*part) {
                current.insert(
                    part.to_string(),
                    KeyValuesValue::Object(KeyValuesObject::new()),
                );
            }

            match current.get_mut(*part) {
                Some(KeyValuesValue::Object(obj)) => {
                    current = obj;
                }
                _ => {
                    return Err(KvError::PathNotObject {
                        path: change.path.clone(),
                        part: part.to_string(),
                    });
                }
            }
        }

        // Apply operation
        match change.op {
            DiffOp::Add | DiffOp::Replace => {
                if let Some(new_value) = &change.new_value {
                    current.insert(last_key.to_string(), new_value.clone());
                }
            }
            DiffOp::Remove => {
                current.remove(*last_key);
            }
        }

        Ok(())
    }

    /// Apply diff to AST (creates a modified AST)
    pub fn apply_to_ast(source: &DocumentNode, diff: &DocumentDiff) -> Result<DocumentNode> {
        let mut result = source.clone();
        let changes = &diff.changes;
        let mut idx = 0;

        while idx < changes.len() {
            if let Some(parent_path) = Self::simple_replace_parent(&changes[idx]) {
                let mut end = idx + 1;
                while end < changes.len()
                    && Self::simple_replace_parent(&changes[end]) == Some(parent_path)
                {
                    end += 1;
                }
                if end - idx >= 2 {
                    Self::apply_simple_replaces_batch(
                        &mut result,
                        parent_path,
                        &changes[idx..end],
                    )?;
                    idx = end;
                    continue;
                }
            }
            Self::apply_change_to_ast(&mut result, &changes[idx])?;
            idx += 1;
        }

        Ok(result)
    }

    fn simple_replace_parent(change: &DiffEntry) -> Option<&str> {
        if change.op != DiffOp::Replace
            || change.comment.is_some()
            || change.old_comment.is_some()
            || change.new_comment.is_some()
            || matches!(change.new_value, Some(KeyValuesValue::Array(_)))
            || change.path.starts_with('.')
        {
            return None;
        }
        Some(match change.path.rsplit_once('.') {
            Some((parent, _)) => parent,
            None => "",
        })
    }

    fn apply_simple_replaces_batch(
        ast: &mut DocumentNode,
        parent_path: &str,
        batch: &[DiffEntry],
    ) -> Result<()> {
        let children = if parent_path.is_empty() {
            &mut ast.children
        } else {
            let parent_parts: Vec<&str> = parent_path.split('.').collect();
            Self::resolve_parent_children_mut(&mut ast.children, &parent_parts).ok_or_else(
                || KvError::PathNotFound {
                    path: batch[0].path.clone(),
                },
            )?
        };

        let mut key_positions: HashMap<&str, Option<usize>> = HashMap::with_capacity(batch.len());
        for change in batch {
            let leaf = match change.path.rsplit_once('.') {
                Some((_, key)) => key,
                None => change.path.as_str(),
            };
            key_positions.entry(leaf).or_insert(None);
        }

        let mut remaining = key_positions.len();
        for (pos, child) in children.iter().enumerate() {
            if remaining == 0 {
                break;
            }
            if let AstNode::KeyValue(kv) = child
                && let Some(slot) = key_positions.get_mut(kv.key.value.as_str())
                && slot.is_none()
            {
                *slot = Some(pos);
                remaining -= 1;
            }
        }

        for change in batch {
            let leaf = match change.path.rsplit_once('.') {
                Some((_, key)) => key,
                None => change.path.as_str(),
            };
            let pos = key_positions
                .get(leaf)
                .copied()
                .flatten()
                .ok_or_else(|| KvError::PathNotFound {
                    path: leaf.to_string(),
                })?;
            if let Some(value) = &change.new_value
                && let AstNode::KeyValue(kv) = &mut children[pos]
            {
                kv.value = Self::create_value_node(value)?;
            }
        }
        Ok(())
    }

    fn resolve_parent_children_mut<'a>(
        mut children: &'a mut Vec<AstNode>,
        parent_parts: &[&str],
    ) -> Option<&'a mut Vec<AstNode>> {
        for &part in parent_parts {
            let next = children.iter_mut().find_map(|child| {
                if let AstNode::KeyValue(kv) = child
                    && kv.key.value == part
                    && let ValueNode::Object(obj) = &mut kv.value
                {
                    Some(&mut obj.children)
                } else {
                    None
                }
            })?;
            children = next;
        }
        Some(children)
    }

    fn with_target_children_mut(
        ast: &mut DocumentNode,
        path_parts: &[&str],
        op: impl FnOnce(&mut Vec<AstNode>, &str) -> Result<()>,
    ) -> Result<()> {
        let Some((&leaf, parents)) = path_parts.split_last() else {
            return Err(KvError::InvalidPath {
                path: String::new(),
            });
        };
        let children = Self::resolve_parent_children_mut(&mut ast.children, parents).ok_or_else(
            || KvError::PathNotFound {
                path: path_parts.join("."),
            },
        )?;
        op(children, leaf)
    }

    fn apply_change_to_ast(ast: &mut DocumentNode, change: &DiffEntry) -> Result<()> {
        let path_parts: Vec<&str> = change.path.split('.').collect();

        // Handle comment Replace operations (uses old_comment/new_comment fields)
        if (change.old_comment.is_some() || change.new_comment.is_some())
            && change.op == DiffOp::Replace
        {
            let position = change.comment_position.unwrap_or(CommentPosition::Before);
            if let Some(old_comment) = &change.old_comment {
                Self::with_target_children_mut(ast, &path_parts, |children, _| {
                    Self::remove_comment_from_children(children, old_comment)
                })?;
            }
            if let Some(new_comment) = &change.new_comment {
                Self::with_target_children_mut(ast, &path_parts, |children, leaf| {
                    Self::add_comment_to_children(children, leaf, new_comment, position)
                })?;
            }
            return Ok(());
        }

        // Handle comment Add/Remove operations (uses comment field)
        if let Some(comment_text) = &change.comment {
            let position = change.comment_position.unwrap_or(CommentPosition::Before);
            return match change.op {
                DiffOp::Add => Self::with_target_children_mut(ast, &path_parts, |children, leaf| {
                    Self::add_comment_to_children(children, leaf, comment_text, position)
                }),
                DiffOp::Remove => {
                    Self::with_target_children_mut(ast, &path_parts, |children, _| {
                        Self::remove_comment_from_children(children, comment_text)
                    })
                }
                DiffOp::Replace => Err(KvError::DiffError {
                    message: "Comment Replace operations must use old_comment/new_comment fields, not comment field".to_string(),
                }),
            };
        }

        // Handle regular data operations
        match change.op {
            DiffOp::Replace => {
                Self::with_target_children_mut(ast, &path_parts, |children, leaf| {
                    if let Some(KeyValuesValue::Array(arr)) = &change.new_value {
                        Self::replace_array_keyvalues(children, leaf, arr)
                    } else {
                        Self::update_keyvalue_in_children(children, leaf, change.new_value.as_ref())
                    }
                })
            }
            DiffOp::Add => Self::with_target_children_mut(ast, &path_parts, |children, leaf| {
                Self::add_keyvalue_to_children(children, leaf, change.new_value.as_ref())
            }),
            DiffOp::Remove => Self::with_target_children_mut(ast, &path_parts, |children, leaf| {
                Self::remove_keyvalue_from_children(children, leaf)
            }),
        }
    }

    fn update_keyvalue_in_children(
        children: &mut [AstNode],
        key: &str,
        new_value: Option<&KeyValuesValue>,
    ) -> Result<()> {
        for child in children.iter_mut() {
            if let AstNode::KeyValue(kv) = child
                && kv.key.value == key
            {
                if let Some(value) = new_value {
                    kv.value = Self::create_value_node(value)?;
                }
                return Ok(());
            }
        }
        Err(KvError::PathNotFound {
            path: key.to_string(),
        })
    }

    fn extract_line_tabs(ws_raw: &str) -> Option<String> {
        let tabs: String = ws_raw
            .chars()
            .skip_while(|c| *c != '\n' && *c != '\r')
            .skip_while(|c| *c == '\n' || *c == '\r')
            .take_while(|c| *c == '\t')
            .collect();
        (!tabs.is_empty()).then(|| format!("\n{}", tabs))
    }

    /// Replace all KeyValue nodes with the given key with nodes from an array.
    fn replace_array_keyvalues(
        children: &mut Vec<AstNode>,
        key: &str,
        array_values: &[KeyValuesValue],
    ) -> Result<()> {
        let first_pos = children
            .iter()
            .position(|child| matches!(child, AstNode::KeyValue(kv) if kv.key.value == key))
            .ok_or_else(|| KvError::PathNotFound {
                path: key.to_string(),
            })?;

        let indentation = first_pos
            .checked_sub(1)
            .and_then(|idx| match &children[idx] {
                AstNode::Whitespace(ws) => {
                    let tabs: String = ws
                        .raw
                        .chars()
                        .rev()
                        .take_while(|c| *c == '\t' || *c == ' ')
                        .collect::<String>()
                        .chars()
                        .rev()
                        .collect();
                    (!tabs.is_empty()).then_some(tabs)
                }
                _ => None,
            })
            .unwrap_or_else(|| "\t\t\t".to_string());

        let separator_raw = match &children[first_pos] {
            AstNode::KeyValue(kv) => kv
                .separator
                .as_ref()
                .map(|s| s.raw.clone())
                .unwrap_or_else(|| "\t\t\t\t".to_string()),
            _ => "\t\t\t\t".to_string(),
        };

        // Preserve whitespace before the first occurrence; remove subsequent duplicates and their leading whitespace.
        let mut positions_to_remove: Vec<usize> = Vec::new();
        let mut is_first = true;
        for (i, child) in children.iter().enumerate() {
            if let AstNode::KeyValue(kv) = child
                && kv.key.value == key
            {
                if !is_first
                    && i > 0
                    && matches!(&children[i - 1], AstNode::Whitespace(_))
                    && positions_to_remove.last() != Some(&(i - 1))
                {
                    positions_to_remove.push(i - 1);
                }
                positions_to_remove.push(i);
                is_first = false;
            }
        }
        for pos in positions_to_remove.into_iter().rev() {
            children.remove(pos);
        }

        // Insert after the last KeyValue, staying before any trailing closing-brace whitespace.
        let mut insert_base = children
            .iter()
            .enumerate()
            .rev()
            .find(|(_, child)| matches!(child, AstNode::KeyValue(_)))
            .map_or(0, |(last_kv_pos, _)| {
                if last_kv_pos + 1 < children.len()
                    && matches!(&children[last_kv_pos + 1], AstNode::Whitespace(_))
                    && last_kv_pos + 1 != children.len() - 1
                {
                    last_kv_pos + 2
                } else {
                    last_kv_pos + 1
                }
            });

        if insert_base == 0
            || !matches!(
                children.get(insert_base.saturating_sub(1)),
                Some(AstNode::Whitespace(_))
            )
        {
            children.insert(
                insert_base,
                AstNode::Whitespace(ws_node(format!("\r\n{}", indentation))),
            );
            insert_base += 1;
        }

        let mut current_pos = insert_base;
        for (i, value) in array_values.iter().enumerate() {
            if i > 0 {
                children.insert(
                    current_pos,
                    AstNode::Whitespace(ws_node(format!("\r\n{}", indentation))),
                );
                current_pos += 1;
            }
            let node = kv_node(key, Self::create_value_node(value)?, separator_raw.clone());
            children.insert(current_pos, AstNode::KeyValue(Box::new(node)));
            current_pos += 1;
        }

        while matches!(children.last(), Some(AstNode::Whitespace(_))) {
            children.pop();
        }
        children.push(AstNode::Whitespace(ws_node("\r\n\t\t")));
        Ok(())
    }

    fn add_multiple_keyvalues(
        children: &mut Vec<AstNode>,
        key: &str,
        array_values: &[KeyValuesValue],
    ) -> Result<()> {
        let trailing_ws = match children.last() {
            Some(AstNode::Whitespace(_)) => children.pop(),
            _ => None,
        };

        for (i, value) in array_values.iter().enumerate() {
            if i == 0 || !matches!(children.last(), Some(AstNode::Whitespace(_))) {
                children.push(AstNode::Whitespace(ws_node("\r\n\t\t\t")));
            }
            let node = kv_node(key, Self::create_value_node(value)?, "    ");
            children.push(AstNode::KeyValue(Box::new(node)));
        }

        if let Some(ws) = trailing_ws {
            children.push(ws);
        }
        Ok(())
    }

    fn add_keyvalue_to_children(
        children: &mut Vec<AstNode>,
        key: &str,
        new_value: Option<&KeyValuesValue>,
    ) -> Result<()> {
        let Some(value) = new_value else {
            return Ok(());
        };
        if let KeyValuesValue::Array(arr) = value {
            return Self::add_multiple_keyvalues(children, key, arr);
        }

        let indent = match children.last() {
            Some(AstNode::Whitespace(ws)) => Self::extract_line_tabs(&ws.raw),
            Some(_) => children
                .iter()
                .rev()
                .take_while(|child| !matches!(child, AstNode::KeyValue(_)))
                .find_map(|child| match child {
                    AstNode::Whitespace(ws) => Self::extract_line_tabs(&ws.raw),
                    _ => None,
                }),
            None => None,
        }
        .unwrap_or_else(|| "\n\t\t\t".to_string());

        if !matches!(children.last(), Some(AstNode::Whitespace(_))) {
            children.push(AstNode::Whitespace(ws_node(indent)));
        }
        let node = kv_node(key, Self::create_value_node(value)?, "    ");
        children.push(AstNode::KeyValue(Box::new(node)));
        Ok(())
    }

    fn remove_keyvalue_from_children(children: &mut Vec<AstNode>, key: &str) -> Result<()> {
        let mut positions_to_remove: Vec<usize> = Vec::new();
        for (i, child) in children.iter().enumerate() {
            if let AstNode::KeyValue(kv) = child
                && kv.key.value == key
            {
                if i > 0
                    && matches!(&children[i - 1], AstNode::Whitespace(_))
                    && positions_to_remove.last() != Some(&(i - 1))
                {
                    positions_to_remove.push(i - 1);
                }
                positions_to_remove.push(i);
            }
        }
        if positions_to_remove.is_empty() {
            return Err(KvError::PathNotFound {
                path: key.to_string(),
            });
        }
        for pos in positions_to_remove.into_iter().rev() {
            children.remove(pos);
        }
        Ok(())
    }

    /// Create a ValueNode from a KeyValuesValue.
    ///
    /// Note: Arrays are not supported in the AST representation and will return an error.
    fn create_value_node(value: &KeyValuesValue) -> Result<ValueNode> {
        match value {
            KeyValuesValue::String(s) => Ok(ValueNode::String(quoted_string_node(s))),
            KeyValuesValue::Number(n) => Ok(ValueNode::Number(NumberNode {
                node_type: NodeType::Number,
                start: ZERO_POS,
                end: ZERO_POS,
                raw: n.to_string(),
                value: *n,
                is_float: n.fract() != 0.0,
            })),
            KeyValuesValue::Object(obj) => {
                let mut children = Vec::with_capacity(obj.len());
                let mut raw_parts = Vec::with_capacity(obj.len());

                for (key, val) in obj {
                    let value_node = Self::create_value_node(val)?;
                    let node = kv_node(key, value_node, "    ");
                    let value_raw = match &node.value {
                        ValueNode::String(s) => s.raw.as_str(),
                        ValueNode::Number(n) => n.raw.as_str(),
                        ValueNode::Object(o) => o.raw.as_str(),
                    };
                    raw_parts.push(format!(
                        "{}{}{}",
                        node.key.raw,
                        node.separator.as_ref().unwrap().raw,
                        value_raw
                    ));
                    children.push(AstNode::KeyValue(Box::new(node)));
                }

                let raw = if children.is_empty() {
                    "{}".to_string()
                } else {
                    format!("{{\n{}\n}}", raw_parts.join("\n"))
                };

                Ok(ValueNode::Object(Box::new(ObjectNode {
                    node_type: NodeType::Object,
                    start: ZERO_POS,
                    end: ZERO_POS,
                    raw,
                    open_brace: token_node("OPEN_BRACE", "{"),
                    children,
                    close_brace: token_node("CLOSE_BRACE", "}"),
                })))
            }
            KeyValuesValue::Array(_) => Err(KvError::Other(
                "Arrays are not supported in AST representation. KeyValues format does not natively support arrays.".to_string(),
            )),
        }
    }

    fn add_comment_to_children(
        children: &mut Vec<AstNode>,
        target_key: &str,
        comment_text: &str,
        position: CommentPosition,
    ) -> Result<()> {
        let pos = children
            .iter()
            .position(|child| matches!(child, AstNode::KeyValue(kv) if kv.key.value == target_key))
            .ok_or_else(|| KvError::PathNotFound {
                path: target_key.to_string(),
            })?;

        let tabs = match &children[pos] {
            AstNode::KeyValue(target_kv) => {
                let t: String = target_kv
                    .key
                    .raw
                    .chars()
                    .take_while(|c| *c == '\t' || *c == ' ')
                    .collect();
                if t.is_empty() { "\t\t\t".to_string() } else { t }
            }
            _ => "\t\t\t".to_string(),
        };

        let comment_node = AstNode::Comment(CommentNode {
            node_type: NodeType::Comment,
            start: ZERO_POS,
            end: ZERO_POS,
            raw: format!("// {}", comment_text),
            value: comment_text.to_string(),
            style: CommentStyle::Line,
        });

        let ws_line = format!("\r\n{}", tabs);
        match position {
            CommentPosition::Before => {
                children.insert(pos, AstNode::Whitespace(ws_node(ws_line.clone())));
                children.insert(pos + 1, comment_node);
                children.insert(pos + 2, AstNode::Whitespace(ws_node(ws_line)));
            }
            CommentPosition::After => {
                let last_kv_pos = children
                    .iter()
                    .enumerate()
                    .rev()
                    .find_map(|(i, child)| matches!(child, AstNode::KeyValue(_)).then_some(i))
                    .unwrap_or(pos);
                let insert_pos = last_kv_pos + 1;
                children.insert(insert_pos, AstNode::Whitespace(ws_node(ws_line)));
                children.insert(insert_pos + 1, comment_node);
            }
        }
        Ok(())
    }

    fn remove_comment_from_children(children: &mut Vec<AstNode>, comment_text: &str) -> Result<()> {
        let mut positions_to_remove: Vec<usize> = Vec::new();
        for (i, child) in children.iter().enumerate() {
            if let AstNode::Comment(comment) = child
                && comment.value.contains(comment_text)
            {
                if i > 0
                    && matches!(&children[i - 1], AstNode::Whitespace(_))
                    && !positions_to_remove.contains(&(i - 1))
                {
                    positions_to_remove.push(i - 1);
                }
                if i + 1 < children.len()
                    && matches!(&children[i + 1], AstNode::Whitespace(_))
                    && !positions_to_remove.contains(&(i + 1))
                {
                    positions_to_remove.push(i + 1);
                }
                positions_to_remove.push(i);
            }
        }
        positions_to_remove.sort_unstable();
        for pos in positions_to_remove.into_iter().rev() {
            children.remove(pos);
        }
        Ok(())
    }
}

/// Check if a patch has already been applied to the content
pub fn is_patch_already_applied(content: &str, diff: &DocumentDiff) -> Result<bool> {
    use crate::parser::Parser;
    use crate::types::ParseOptions;

    let parse_result = Parser::parse(content, ParseOptions::default())?;

    for change in &diff.changes {
        let is_applied = match change.op {
            DiffOp::Add => check_add_already_applied(&parse_result.data, &parse_result.ast, change)?,
            DiffOp::Replace => {
                check_replace_already_applied(&parse_result.data, &parse_result.ast, change)?
            }
            DiffOp::Remove => {
                check_remove_already_applied(&parse_result.data, &parse_result.ast, change)?
            }
        };

        if !is_applied {
            return Ok(false);
        }
    }

    Ok(true)
}

fn comment_exists_at_path(ast: &DocumentNode, path_parts: &[&str], comment_text: &str) -> bool {
    if path_parts.is_empty() {
        return comment_exists_in_children(&ast.children, comment_text);
    }

    let mut children: &[AstNode] = &ast.children;
    for (i, part) in path_parts.iter().enumerate() {
        let is_last = i == path_parts.len() - 1;
        let found = children.iter().find_map(|child| match child {
            AstNode::KeyValue(kv) if kv.key.value == *part => Some(kv),
            _ => None,
        });
        match found {
            Some(_) if is_last => return comment_exists_in_children(children, comment_text),
            Some(kv) => match &kv.value {
                ValueNode::Object(obj) => children = &obj.children,
                _ => return false,
            },
            None => return false,
        }
    }
    false
}

fn comment_exists_in_children(children: &[AstNode], comment_text: &str) -> bool {
    children.iter().any(|child| {
        matches!(child, AstNode::Comment(comment) if comment.value.contains(comment_text))
    })
}

fn find_data_target<'a>(
    data: &'a KeyValuesObject,
    path: &'a str,
) -> Option<(&'a KeyValuesObject, &'a str)> {
    let mut parts = path.split('.').peekable();
    let mut current = data;
    while let Some(part) = parts.next() {
        if parts.peek().is_none() {
            return Some((current, part));
        }
        match current.get(part) {
            Some(KeyValuesValue::Object(obj)) => current = obj,
            _ => return None,
        }
    }
    None
}

fn value_matches_at_path(data: &KeyValuesObject, change: &DiffEntry) -> bool {
    let Some((parent, last_key)) = find_data_target(data, &change.path) else {
        return false;
    };
    let (Some(new_value), Some(existing_value)) = (&change.new_value, parent.get(last_key)) else {
        return false;
    };
    match (new_value, existing_value) {
        (KeyValuesValue::Array(expected_arr), KeyValuesValue::Array(actual_arr)) => {
            arrays_match(expected_arr, actual_arr)
        }
        (KeyValuesValue::Array(expected_arr), other) => {
            expected_arr.len() == 1 && values_equal(&expected_arr[0], other)
        }
        _ => values_equal(existing_value, new_value),
    }
}

fn check_add_already_applied(
    data: &KeyValuesObject,
    ast: &DocumentNode,
    change: &DiffEntry,
) -> Result<bool> {
    if let Some(comment_text) = &change.comment {
        let path_parts: Vec<&str> = change.path.split('.').collect();
        return Ok(comment_exists_at_path(ast, &path_parts, comment_text));
    }
    Ok(value_matches_at_path(data, change))
}

fn check_replace_already_applied(
    data: &KeyValuesObject,
    ast: &DocumentNode,
    change: &DiffEntry,
) -> Result<bool> {
    if change.new_comment.is_some() || change.old_comment.is_some() {
        let path_parts: Vec<&str> = change.path.split('.').collect();
        let new_exists = change
            .new_comment
            .as_ref()
            .is_none_or(|c| comment_exists_at_path(ast, &path_parts, c));
        let old_gone = change
            .old_comment
            .as_ref()
            .is_none_or(|c| !comment_exists_at_path(ast, &path_parts, c));
        return Ok(new_exists && old_gone);
    }
    if let Some(comment_text) = &change.comment {
        let path_parts: Vec<&str> = change.path.split('.').collect();
        return Ok(comment_exists_at_path(ast, &path_parts, comment_text));
    }
    Ok(value_matches_at_path(data, change))
}

fn check_remove_already_applied(
    data: &KeyValuesObject,
    ast: &DocumentNode,
    change: &DiffEntry,
) -> Result<bool> {
    if let Some(comment_text) = &change.comment {
        let path_parts: Vec<&str> = change.path.split('.').collect();
        return Ok(!comment_exists_at_path(ast, &path_parts, comment_text));
    }
    Ok(find_data_target(data, &change.path)
        .is_none_or(|(parent, last_key)| !parent.contains_key(last_key)))
}

fn arrays_match(expected: &[KeyValuesValue], actual: &[KeyValuesValue]) -> bool {
    expected.len() == actual.len()
        && expected
            .iter()
            .zip(actual.iter())
            .all(|(exp, act)| values_equal(exp, act))
}

fn values_equal(a: &KeyValuesValue, b: &KeyValuesValue) -> bool {
    match (a, b) {
        (KeyValuesValue::String(s1), KeyValuesValue::String(s2)) => s1 == s2,
        (KeyValuesValue::Number(n1), KeyValuesValue::Number(n2)) => (n1 - n2).abs() < f64::EPSILON,
        (KeyValuesValue::Object(o1), KeyValuesValue::Object(o2)) => {
            o1.len() == o2.len()
                && o1
                    .iter()
                    .all(|(key, val1)| o2.get(key).is_some_and(|val2| values_equal(val1, val2)))
        }
        (KeyValuesValue::Array(a1), KeyValuesValue::Array(a2)) => arrays_match(a1, a2),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::Parser;
    use crate::serializer::Serializer;
    use crate::types::{ParseOptions, SerializeOptions};

    #[test]
    fn test_diff_no_changes() {
        let mut data1 = KeyValuesObject::new();
        data1.insert(
            "Key".to_string(),
            KeyValuesValue::String("Value".to_string()),
        );

        let diff = DiffGenerator::generate_diff(&data1, &data1);
        assert_eq!(diff.changes.len(), 0);
    }

    #[test]
    fn test_diff_add() {
        let data1 = KeyValuesObject::new();
        let mut data2 = KeyValuesObject::new();
        data2.insert(
            "NewKey".to_string(),
            KeyValuesValue::String("NewValue".to_string()),
        );

        let diff = DiffGenerator::generate_diff(&data1, &data2);
        assert_eq!(diff.changes.len(), 1);
        assert_eq!(diff.changes[0].op, DiffOp::Add);
        assert_eq!(diff.changes[0].path, "NewKey");
    }

    #[test]
    fn test_diff_remove() {
        let mut data1 = KeyValuesObject::new();
        data1.insert(
            "Key".to_string(),
            KeyValuesValue::String("Value".to_string()),
        );
        let data2 = KeyValuesObject::new();

        let diff = DiffGenerator::generate_diff(&data1, &data2);
        assert_eq!(diff.changes.len(), 1);
        assert_eq!(diff.changes[0].op, DiffOp::Remove);
        assert_eq!(diff.changes[0].path, "Key");
    }

    #[test]
    fn test_diff_replace() {
        let mut data1 = KeyValuesObject::new();
        data1.insert(
            "Key".to_string(),
            KeyValuesValue::String("OldValue".to_string()),
        );

        let mut data2 = KeyValuesObject::new();
        data2.insert(
            "Key".to_string(),
            KeyValuesValue::String("NewValue".to_string()),
        );

        let diff = DiffGenerator::generate_diff(&data1, &data2);
        assert_eq!(diff.changes.len(), 1);
        assert_eq!(diff.changes[0].op, DiffOp::Replace);
        assert_eq!(diff.changes[0].path, "Key");
    }

    #[test]
    fn test_diff_nested() {
        let mut inner1 = KeyValuesObject::new();
        inner1.insert(
            "InnerKey".to_string(),
            KeyValuesValue::String("OldValue".to_string()),
        );
        let mut data1 = KeyValuesObject::new();
        data1.insert("Outer".to_string(), KeyValuesValue::Object(inner1));

        let mut inner2 = KeyValuesObject::new();
        inner2.insert(
            "InnerKey".to_string(),
            KeyValuesValue::String("NewValue".to_string()),
        );
        let mut data2 = KeyValuesObject::new();
        data2.insert("Outer".to_string(), KeyValuesValue::Object(inner2));

        let diff = DiffGenerator::generate_diff(&data1, &data2);
        assert_eq!(diff.changes.len(), 1);
        assert_eq!(diff.changes[0].path, "Outer.InnerKey");
    }

    #[test]
    fn test_apply_diff() {
        let mut data = KeyValuesObject::new();
        data.insert(
            "Key".to_string(),
            KeyValuesValue::String("OldValue".to_string()),
        );

        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Replace,
                path: "Key".to_string(),
                old_value: Some(KeyValuesValue::String("OldValue".to_string())),
                new_value: Some(KeyValuesValue::String("NewValue".to_string())),
                comment: None,
                old_comment: None,
                new_comment: None,
                comment_position: None,
            }],
        };

        let result = DiffApplicator::apply_to_data(&data, &diff).unwrap();
        assert_eq!(
            result.get("Key"),
            Some(&KeyValuesValue::String("NewValue".to_string()))
        );
    }

    #[test]
    fn test_diff_stats() {
        let diff = DocumentDiff {
            changes: vec![
                DiffEntry {
                    op: DiffOp::Add,
                    path: "Key1".to_string(),
                    old_value: None,
                    new_value: Some(KeyValuesValue::String("Value".to_string())),
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
                DiffEntry {
                    op: DiffOp::Remove,
                    path: "Key2".to_string(),
                    old_value: Some(KeyValuesValue::String("Value".to_string())),
                    new_value: None,
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
                DiffEntry {
                    op: DiffOp::Replace,
                    path: "Key3".to_string(),
                    old_value: Some(KeyValuesValue::String("Old".to_string())),
                    new_value: Some(KeyValuesValue::String("New".to_string())),
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
            ],
        };

        let stats = DiffGenerator::get_stats(&diff);
        assert_eq!(stats.total, 3);
        assert_eq!(stats.added, 1);
        assert_eq!(stats.removed, 1);
        assert_eq!(stats.modified, 1);
    }

    #[test]
    fn test_create_value_node_object_with_children() {
        let mut inner_obj = KeyValuesObject::new();
        inner_obj.insert(
            "inner_key".to_string(),
            KeyValuesValue::String("inner_value".to_string()),
        );
        inner_obj.insert("inner_number".to_string(), KeyValuesValue::Number(42.0));

        let mut outer_obj = KeyValuesObject::new();
        outer_obj.insert(
            "outer_key".to_string(),
            KeyValuesValue::String("outer_value".to_string()),
        );
        outer_obj.insert("nested".to_string(), KeyValuesValue::Object(inner_obj));

        let value_node =
            DiffApplicator::create_value_node(&KeyValuesValue::Object(outer_obj)).unwrap();

        match value_node {
            ValueNode::Object(obj) => {
                assert_eq!(obj.children.len(), 2);

                let mut found_outer = false;
                let mut found_nested = false;

                for child in &obj.children {
                    if let AstNode::KeyValue(kv) = child {
                        match &kv.value {
                            ValueNode::String(s) => {
                                if kv.key.value == "outer_key" && s.value == "outer_value" {
                                    found_outer = true;
                                }
                            }
                            ValueNode::Object(nested_obj) => {
                                if kv.key.value == "nested" {
                                    assert_eq!(nested_obj.children.len(), 2);
                                    found_nested = true;

                                    let mut found_inner_key = false;
                                    let mut found_inner_number = false;

                                    for nested_child in &nested_obj.children {
                                        if let AstNode::KeyValue(nested_kv) = nested_child {
                                            match &nested_kv.value {
                                                ValueNode::String(nested_s) => {
                                                    if nested_kv.key.value == "inner_key"
                                                        && nested_s.value == "inner_value"
                                                    {
                                                        found_inner_key = true;
                                                    }
                                                }
                                                ValueNode::Number(n) => {
                                                    if nested_kv.key.value == "inner_number"
                                                        && n.value == 42.0
                                                    {
                                                        found_inner_number = true;
                                                    }
                                                }
                                                _ => {}
                                            }
                                        }
                                    }

                                    assert!(
                                        found_inner_key,
                                        "Should have inner_key in nested object"
                                    );
                                    assert!(
                                        found_inner_number,
                                        "Should have inner_number in nested object"
                                    );
                                }
                            }
                            _ => {}
                        }
                    }
                }

                assert!(found_outer, "Should have outer_key in object");
                assert!(found_nested, "Should have nested object");
            }
            _ => panic!("Expected Object node"),
        }
    }

    #[test]
    fn test_create_value_node_empty_object() {
        let empty_obj = KeyValuesObject::new();
        let value_node =
            DiffApplicator::create_value_node(&KeyValuesValue::Object(empty_obj)).unwrap();

        match value_node {
            ValueNode::Object(obj) => {
                assert_eq!(obj.children.len(), 0);
                assert_eq!(obj.raw, "{}");
            }
            _ => panic!("Expected Object node"),
        }
    }

    #[test]
    fn test_create_value_node_array_returns_error() {
        let array_value = KeyValuesValue::Array(vec![
            KeyValuesValue::String("item1".to_string()),
            KeyValuesValue::String("item2".to_string()),
        ]);

        let result = DiffApplicator::create_value_node(&array_value);

        assert!(result.is_err(), "Array should return an error");
        match result {
            Err(KvError::Other(msg)) => {
                assert!(
                    msg.contains("Arrays are not supported"),
                    "Error message should mention arrays are not supported"
                );
            }
            _ => panic!("Expected Other error variant"),
        }
    }

    #[test]
    fn test_apply_diff_with_object_value() {
        let mut new_nested = KeyValuesObject::new();
        new_nested.insert(
            "nested_key".to_string(),
            KeyValuesValue::String("new_value".to_string()),
        );
        new_nested.insert("another_key".to_string(), KeyValuesValue::Number(123.0));

        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Add,
                path: "key".to_string(),
                old_value: None,
                new_value: Some(KeyValuesValue::Object(new_nested)),
                comment: None,
                old_comment: None,
                new_comment: None,
                comment_position: None,
            }],
        };

        let result = DiffApplicator::apply_to_ast(
            &crate::parser::Parser::parse("", crate::types::ParseOptions::default())
                .unwrap()
                .ast,
            &diff,
        );

        assert!(
            result.is_ok(),
            "Should successfully apply diff with object value"
        );

        let updated_ast = result.unwrap();
        let mut found_key = false;
        for child in &updated_ast.children {
            if let AstNode::KeyValue(kv) = child {
                if kv.key.value == "key" {
                    if let ValueNode::Object(obj) = &kv.value {
                        assert_eq!(
                            obj.children.len(),
                            2,
                            "Nested object should have 2 children"
                        );
                        found_key = true;
                    }
                }
            }
        }
        assert!(found_key, "Should have added key with object value");
    }

    #[test]
    fn test_apply_diff_with_array_value() {
        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Add,
                path: "array_key".to_string(),
                old_value: None,
                new_value: Some(KeyValuesValue::Array(vec![
                    KeyValuesValue::String("item1".to_string()),
                    KeyValuesValue::String("item2".to_string()),
                ])),
                comment: None,
                old_comment: None,
                new_comment: None,
                comment_position: None,
            }],
        };

        let result = DiffApplicator::apply_to_ast(
            &crate::parser::Parser::parse("", crate::types::ParseOptions::default())
                .unwrap()
                .ast,
            &diff,
        );

        assert!(
            result.is_ok(),
            "Should successfully apply diff with array value"
        );

        let ast = result.unwrap();
        let serialized = crate::serializer::Serializer::serialize_ast(&ast);

        // Verify both items appear as separate entries
        assert!(
            serialized.contains("\"array_key\"") && serialized.contains("\"item1\""),
            "Should contain first array item"
        );
        assert!(
            serialized.contains("\"array_key\"") && serialized.contains("\"item2\""),
            "Should contain second array item"
        );
    }

    #[test]
    fn test_add_comment_before_array_key() {
        // Create an AST with multiple "Game" entries (array representation)
        let input = r#"
"GameInfo"
{
    "FileSystem"
    {
        "SearchPaths"
        {
            "Game"    "citadel"
            "Game"    "core"
        }
    }
}
"#;
        let parse_result = Parser::parse(input, ParseOptions::default()).unwrap();
        let ast = parse_result.ast;

        // Create a diff entry to add comment before "Game"
        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Add,
                path: "GameInfo.FileSystem.SearchPaths.Game".to_string(),
                old_value: None,
                new_value: None,
                comment: Some("Deadlock Mod Manager - Start".to_string()),
                old_comment: None,
                new_comment: None,
                comment_position: Some(CommentPosition::Before),
            }],
        };

        // Apply the diff
        let result = DiffApplicator::apply_to_ast(&ast, &diff);
        assert!(
            result.is_ok(),
            "Should successfully add comment before array key"
        );

        let patched_ast = result.unwrap();
        let serialized = Serializer::serialize_ast(&patched_ast);

        // Verify comment appears before the first "Game" entry
        assert!(
            serialized.contains("// Deadlock Mod Manager - Start"),
            "Comment should appear in serialized output"
        );

        // Find the position of comment relative to Game entries
        let lines: Vec<&str> = serialized.lines().collect();
        let mut comment_line = None;
        let mut first_game_line = None;

        for (i, line) in lines.iter().enumerate() {
            if line.contains("// Deadlock Mod Manager - Start") {
                comment_line = Some(i);
            }
            if line.contains("\"Game\"") && first_game_line.is_none() {
                first_game_line = Some(i);
            }
        }

        assert!(comment_line.is_some(), "Comment should be found in output");
        assert!(
            first_game_line.is_some(),
            "First Game entry should be found"
        );
        assert!(
            comment_line.unwrap() < first_game_line.unwrap(),
            "Comment should appear before first Game entry"
        );
    }

    #[test]
    fn test_add_comment_after_array_key() {
        // Create an AST with multiple "Game" entries
        let input = r#"
"GameInfo"
{
    "FileSystem"
    {
        "SearchPaths"
        {
            "Game"    "citadel"
            "Game"    "core"
        }
    }
}
"#;
        let parse_result = Parser::parse(input, ParseOptions::default()).unwrap();
        let ast = parse_result.ast;

        // Create a diff entry to add comment after "Game"
        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Add,
                path: "GameInfo.FileSystem.SearchPaths.Game".to_string(),
                old_value: None,
                new_value: None,
                comment: Some("Deadlock Mod Manager - End".to_string()),
                old_comment: None,
                new_comment: None,
                comment_position: Some(CommentPosition::After),
            }],
        };

        // Apply the diff
        let result = DiffApplicator::apply_to_ast(&ast, &diff);
        assert!(
            result.is_ok(),
            "Should successfully add comment after array key"
        );

        let patched_ast = result.unwrap();
        let serialized = Serializer::serialize_ast(&patched_ast);

        // Verify comment appears after the last "Game" entry
        assert!(
            serialized.contains("// Deadlock Mod Manager - End"),
            "Comment should appear in serialized output"
        );

        // Find the position of comment relative to Game entries
        let lines: Vec<&str> = serialized.lines().collect();
        let mut comment_line = None;
        let mut last_game_line = None;

        for (i, line) in lines.iter().enumerate() {
            if line.contains("// Deadlock Mod Manager - End") {
                comment_line = Some(i);
            }
            if line.contains("\"Game\"") {
                last_game_line = Some(i);
            }
        }

        assert!(comment_line.is_some(), "Comment should be found in output");
        assert!(last_game_line.is_some(), "Last Game entry should be found");
        assert!(
            comment_line.unwrap() > last_game_line.unwrap(),
            "Comment should appear after last Game entry"
        );
    }

    #[test]
    fn test_add_keyvalue_with_whitespace() {
        // Create an AST with existing entries
        let input = r#"
"GameInfo"
{
    "FileSystem"
    {
        "SearchPaths"
        {
            "Game"    "citadel"
        }
    }
}
"#;
        let parse_result = Parser::parse(input, ParseOptions::default()).unwrap();
        let ast = parse_result.ast;

        // Create a diff entry to add "Mod" key
        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Add,
                path: "GameInfo.FileSystem.SearchPaths.Mod".to_string(),
                old_value: None,
                new_value: Some(KeyValuesValue::String("citadel".to_string())),
                comment: None,
                old_comment: None,
                new_comment: None,
                comment_position: None,
            }],
        };

        // Apply the diff
        let result = DiffApplicator::apply_to_ast(&ast, &diff);
        assert!(result.is_ok(), "Should successfully add new KeyValue");

        let patched_ast = result.unwrap();
        let serialized = Serializer::serialize_ast(&patched_ast);

        // Verify "Mod" appears on a new line (not concatenated with previous entry)
        let lines: Vec<&str> = serialized.lines().collect();
        let mut game_line = None;
        let mut mod_line = None;

        for (i, line) in lines.iter().enumerate() {
            if line.contains("\"Game\"") && game_line.is_none() {
                game_line = Some(i);
            }
            if line.contains("\"Mod\"") {
                mod_line = Some(i);
            }
        }

        assert!(mod_line.is_some(), "Mod entry should be found in output");
        assert!(game_line.is_some(), "Game entry should be found");
        assert!(
            mod_line.unwrap() > game_line.unwrap(),
            "Mod should appear after Game"
        );

        // Verify they're on separate lines (not concatenated)
        assert_ne!(
            mod_line.unwrap(),
            game_line.unwrap(),
            "Mod and Game should be on different lines"
        );
    }

    #[test]
    fn test_end_to_end_patch_with_comments() {
        // Create a sample gameinfo.gi structure
        let input = r#"
"GameInfo"
{
    "FileSystem"
    {
        "SearchPaths"
        {
            "Game_Language"    "citadel_*LANGUAGE*"
            "Game"    "citadel"
            "Game"    "core"
        }
    }
}
"#;
        let parse_result = Parser::parse(input, ParseOptions::default()).unwrap();
        let ast = parse_result.ast;

        // Create a patch similar to enable-mods.patch.json
        let diff = DocumentDiff {
            changes: vec![
                // Add comment before Game
                DiffEntry {
                    op: DiffOp::Add,
                    path: "GameInfo.FileSystem.SearchPaths.Game".to_string(),
                    old_value: None,
                    new_value: None,
                    comment: Some("Deadlock Mod Manager - Start".to_string()),
                    old_comment: None,
                    new_comment: None,
                    comment_position: Some(CommentPosition::Before),
                },
                // Replace Game array
                DiffEntry {
                    op: DiffOp::Replace,
                    path: "GameInfo.FileSystem.SearchPaths.Game".to_string(),
                    old_value: Some(KeyValuesValue::Array(vec![
                        KeyValuesValue::String("citadel".to_string()),
                        KeyValuesValue::String("core".to_string()),
                    ])),
                    new_value: Some(KeyValuesValue::Array(vec![
                        KeyValuesValue::String("citadel/addons".to_string()),
                        KeyValuesValue::String("citadel".to_string()),
                        KeyValuesValue::String("core".to_string()),
                    ])),
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
                // Add Mod
                DiffEntry {
                    op: DiffOp::Add,
                    path: "GameInfo.FileSystem.SearchPaths.Mod".to_string(),
                    old_value: None,
                    new_value: Some(KeyValuesValue::String("citadel".to_string())),
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
                // Add Write
                DiffEntry {
                    op: DiffOp::Add,
                    path: "GameInfo.FileSystem.SearchPaths.Write".to_string(),
                    old_value: None,
                    new_value: Some(KeyValuesValue::String("citadel".to_string())),
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
                // Add comment after Game
                DiffEntry {
                    op: DiffOp::Add,
                    path: "GameInfo.FileSystem.SearchPaths.Game".to_string(),
                    old_value: None,
                    new_value: None,
                    comment: Some("Deadlock Mod Manager - End".to_string()),
                    old_comment: None,
                    new_comment: None,
                    comment_position: Some(CommentPosition::After),
                },
            ],
        };

        // Apply the diff
        let result = DiffApplicator::apply_to_ast(&ast, &diff);
        assert!(
            result.is_ok(),
            "Should successfully apply patch with comments"
        );

        let patched_ast = result.unwrap();
        let serialized = Serializer::serialize_ast(&patched_ast);

        // Verify comments appear
        assert!(
            serialized.contains("// Deadlock Mod Manager - Start"),
            "Start comment should appear"
        );
        assert!(
            serialized.contains("// Deadlock Mod Manager - End"),
            "End comment should appear"
        );

        // Verify new entries appear
        assert!(serialized.contains("\"Mod\""), "Mod entry should appear");
        assert!(
            serialized.contains("\"Write\""),
            "Write entry should appear"
        );

        // Verify formatting - each entry should be on its own line
        let lines: Vec<&str> = serialized.lines().collect();
        let mut has_start_comment = false;
        let mut has_end_comment = false;
        let mut game_count = 0;
        let mut has_mod = false;
        let mut has_write = false;

        for line in &lines {
            if line.contains("// Deadlock Mod Manager - Start") {
                has_start_comment = true;
            }
            if line.contains("// Deadlock Mod Manager - End") {
                has_end_comment = true;
            }
            if line.contains("\"Game\"") {
                game_count += 1;
            }
            if line.contains("\"Mod\"") {
                has_mod = true;
            }
            if line.contains("\"Write\"") {
                has_write = true;
            }
        }

        assert!(has_start_comment, "Start comment should be present");
        assert!(has_end_comment, "End comment should be present");
        assert!(game_count >= 2, "Should have multiple Game entries");
        assert!(has_mod, "Mod should be present");
        assert!(has_write, "Write should be present");
    }

    #[test]
    fn test_is_patch_already_applied_simple_add() {
        let mut original = KeyValuesObject::new();
        original.insert(
            "Key1".to_string(),
            KeyValuesValue::String("Value1".to_string()),
        );

        let mut target = original.clone();
        target.insert(
            "Key2".to_string(),
            KeyValuesValue::String("Value2".to_string()),
        );

        let diff = DiffGenerator::generate_diff(&original, &target);

        let serializer = Serializer::new(SerializeOptions::default());
        let original_serialized = serializer.serialize_data(&original).unwrap();
        let target_serialized = serializer.serialize_data(&target).unwrap();

        assert!(
            !is_patch_already_applied(&original_serialized, &diff).unwrap(),
            "Patch should not be applied to original"
        );
        assert!(
            is_patch_already_applied(&target_serialized, &diff).unwrap(),
            "Patch should be applied to target"
        );
    }

    #[test]
    fn test_is_patch_already_applied_replace() {
        let mut original = KeyValuesObject::new();
        original.insert(
            "Key".to_string(),
            KeyValuesValue::String("OldValue".to_string()),
        );

        let mut target = original.clone();
        target.insert(
            "Key".to_string(),
            KeyValuesValue::String("NewValue".to_string()),
        );

        let diff = DiffGenerator::generate_diff(&original, &target);

        let serializer = Serializer::new(SerializeOptions::default());
        let original_serialized = serializer.serialize_data(&original).unwrap();
        let target_serialized = serializer.serialize_data(&target).unwrap();

        assert!(
            !is_patch_already_applied(&original_serialized, &diff).unwrap(),
            "Patch should not be applied to original"
        );
        assert!(
            is_patch_already_applied(&target_serialized, &diff).unwrap(),
            "Patch should be applied to target"
        );
    }

    #[test]
    fn test_is_patch_already_applied_remove() {
        let mut original = KeyValuesObject::new();
        original.insert(
            "Key1".to_string(),
            KeyValuesValue::String("Value1".to_string()),
        );
        original.insert(
            "Key2".to_string(),
            KeyValuesValue::String("Value2".to_string()),
        );

        let mut target = KeyValuesObject::new();
        target.insert(
            "Key1".to_string(),
            KeyValuesValue::String("Value1".to_string()),
        );

        let diff = DiffGenerator::generate_diff(&original, &target);

        let serializer = Serializer::new(SerializeOptions::default());
        let original_serialized = serializer.serialize_data(&original).unwrap();
        let target_serialized = serializer.serialize_data(&target).unwrap();

        assert!(
            !is_patch_already_applied(&original_serialized, &diff).unwrap(),
            "Patch should not be applied to original"
        );
        assert!(
            is_patch_already_applied(&target_serialized, &diff).unwrap(),
            "Patch should be applied to target"
        );
    }
 
    #[test]
    fn test_replace_array_keyvalues_preserves_indentation() {
        // Test that replacing array values preserves proper indentation (3 tabs for SearchPaths)
        let input = r#""GameInfo"
{
	"FileSystem"
	{
		"SearchPaths"
		{
			"Game"			"citadel"
			"Game"			"core"
		}
	}
}"#;

        let parse_result = Parser::parse(input, ParseOptions::default()).unwrap();

        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Replace,
                path: "GameInfo.FileSystem.SearchPaths.Game".to_string(),
                old_value: Some(KeyValuesValue::Array(vec![
                    KeyValuesValue::String("citadel".to_string()),
                    KeyValuesValue::String("core".to_string()),
                ])),
                new_value: Some(KeyValuesValue::Array(vec![
                    KeyValuesValue::String("citadel/addons/profile".to_string()),
                    KeyValuesValue::String("citadel".to_string()),
                    KeyValuesValue::String("core".to_string()),
                ])),
                comment: None,
                old_comment: None,
                new_comment: None,
                comment_position: None,
            }],
        };

        let patched_ast = DiffApplicator::apply_to_ast(&parse_result.ast, &diff).unwrap();
        let result = Serializer::serialize_ast(&patched_ast);

        // Check that Game entries are on separate lines
        assert!(
            result.contains("\"Game\"") && result.contains("citadel/addons/profile"),
            "Should contain new Game entry"
        );

        // Verify no double newlines between entries
        assert!(
            !result.contains("\n\n\t\t\t\"Game\""),
            "Should not have double newlines before Game entries"
        );
        assert!(
            !result.contains("\r\n\r\n\t\t\t\"Game\""),
            "Should not have double CRLF before Game entries"
        );

        // Count Game entries
        let game_count = result.matches("\"Game\"").count();
        assert_eq!(game_count, 3, "Should have exactly 3 Game entries");
    }

    #[test]
    fn test_comment_insertion_preserves_indentation() {
        // Test that adding comments before/after entries preserves proper indentation
        let input = r#""GameInfo"
{
	"FileSystem"
	{
		"SearchPaths"
		{
			"Game"			"citadel"
			"Game"			"core"
		}
	}
}"#;

        let parse_result = Parser::parse(input, ParseOptions::default()).unwrap();

        let diff = DocumentDiff {
            changes: vec![
                DiffEntry {
                    op: DiffOp::Add,
                    path: "GameInfo.FileSystem.SearchPaths.Game".to_string(),
                    old_value: None,
                    new_value: None,
                    comment: Some("Test Start Marker".to_string()),
                    old_comment: None,
                    new_comment: None,
                    comment_position: Some(CommentPosition::Before),
                },
                DiffEntry {
                    op: DiffOp::Add,
                    path: "GameInfo.FileSystem.SearchPaths.Game".to_string(),
                    old_value: None,
                    new_value: None,
                    comment: Some("Test End Marker".to_string()),
                    old_comment: None,
                    new_comment: None,
                    comment_position: Some(CommentPosition::After),
                },
            ],
        };

        let patched_ast = DiffApplicator::apply_to_ast(&parse_result.ast, &diff).unwrap();
        let result = Serializer::serialize_ast(&patched_ast);

        // Check comments are present
        assert!(
            result.contains("// Test Start Marker"),
            "Should contain start marker comment"
        );
        assert!(
            result.contains("// Test End Marker"),
            "Should contain end marker comment"
        );

        // Check that comments have proper indentation (tabs before //)
        assert!(
            result.contains("\t// Test Start Marker")
                || result.contains("\t\t\t// Test Start Marker"),
            "Start marker should have tab indentation"
        );
    }
 
 
    #[test]
    fn test_no_orphaned_whitespace_after_removal() {
        // Test that removing KeyValue nodes also removes their associated whitespace
        let input = r#""SearchPaths"
{
	"Game"		"value1"
	"Game"		"value2"
	"Other"		"keep"
}"#;

        let parse_result = Parser::parse(input, ParseOptions::default()).unwrap();

        // Remove all Game entries
        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Remove,
                path: "SearchPaths.Game".to_string(),
                old_value: Some(KeyValuesValue::Array(vec![
                    KeyValuesValue::String("value1".to_string()),
                    KeyValuesValue::String("value2".to_string()),
                ])),
                new_value: None,
                comment: None,
                old_comment: None,
                new_comment: None,
                comment_position: None,
            }],
        };

        let patched_ast = DiffApplicator::apply_to_ast(&parse_result.ast, &diff).unwrap();
        let result = Serializer::serialize_ast(&patched_ast);

        // Should not have Game entries
        assert!(
            !result.contains("\"Game\""),
            "Should not contain Game entries after removal"
        );

        // Should still have Other entry
        assert!(
            result.contains("\"Other\""),
            "Should still contain Other entry"
        );

        // Should not have excessive whitespace (orphaned newlines)
        assert!(
            !result.contains("\n\n\n"),
            "Should not have 3+ consecutive newlines after removal"
        );
    }

    #[test]
    fn test_replace_comment_with_old_and_new() {
        // Test that Replace operation works with old_comment and new_comment fields
        let input = r#""GameInfo"
{
    "FileSystem"
    {
        "SearchPaths"
        {
            // Old Comment
            "Game"    "citadel"
        }
    }
}"#;
        let parse_result = Parser::parse(input, ParseOptions::default()).unwrap();
        let ast = parse_result.ast;

        // Replace the old comment with a new one
        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Replace,
                path: "GameInfo.FileSystem.SearchPaths.Game".to_string(),
                old_value: None,
                new_value: None,
                comment: None,
                old_comment: Some("Old Comment".to_string()),
                new_comment: Some("New Comment".to_string()),
                comment_position: Some(CommentPosition::Before),
            }],
        };

        let result = DiffApplicator::apply_to_ast(&ast, &diff);
        assert!(
            result.is_ok(),
            "Should successfully replace comment: {:?}",
            result.err()
        );

        let patched_ast = result.unwrap();
        let serialized = Serializer::serialize_ast(&patched_ast);

        // Old comment should be gone
        assert!(
            !serialized.contains("// Old Comment"),
            "Old comment should be removed"
        );

        // New comment should be present
        assert!(
            serialized.contains("// New Comment"),
            "New comment should be added"
        );
    }

    #[test]
    fn test_replace_comment_with_comment_field_returns_error() {
        // Test that using comment field with Replace op returns an error
        let input = r#""GameInfo"
{
    "Key"    "value"
}"#;
        let parse_result = Parser::parse(input, ParseOptions::default()).unwrap();
        let ast = parse_result.ast;

        let diff = DocumentDiff {
            changes: vec![DiffEntry {
                op: DiffOp::Replace,
                path: "GameInfo.Key".to_string(),
                old_value: None,
                new_value: None,
                comment: Some("Some Comment".to_string()),
                old_comment: None,
                new_comment: None,
                comment_position: Some(CommentPosition::Before),
            }],
        };

        let result = DiffApplicator::apply_to_ast(&ast, &diff);
        assert!(
            result.is_err(),
            "Should return error when using comment field with Replace op"
        );

        let err = result.unwrap_err();
        assert!(
            err.to_string()
                .contains("old_comment/new_comment"),
            "Error message should mention old_comment/new_comment fields"
        );
    }

    #[test]
    fn test_batch_replace_ignores_leading_dot_and_preserves_order() {
        let input = "\"a\" \"root_a\"\n\"b\" \"root_b\"\n\"\" {\n\t\"a\" \"nested_a\"\n\t\"b\" \"nested_b\"\n}\n";
        let ast = Parser::parse(input, ParseOptions::default()).unwrap().ast;
        let diff = DocumentDiff {
            changes: vec![
                DiffEntry {
                    op: DiffOp::Replace,
                    path: ".a".to_string(),
                    old_value: None,
                    new_value: Some(KeyValuesValue::String("updated_nested_a".to_string())),
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
                DiffEntry {
                    op: DiffOp::Replace,
                    path: ".b".to_string(),
                    old_value: None,
                    new_value: Some(KeyValuesValue::String("updated_nested_b".to_string())),
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
                DiffEntry {
                    op: DiffOp::Replace,
                    path: "a".to_string(),
                    old_value: None,
                    new_value: Some(KeyValuesValue::String("first_a".to_string())),
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
                DiffEntry {
                    op: DiffOp::Replace,
                    path: "a".to_string(),
                    old_value: None,
                    new_value: Some(KeyValuesValue::String("second_a".to_string())),
                    comment: None,
                    old_comment: None,
                    new_comment: None,
                    comment_position: None,
                },
            ],
        };
        let patched = DiffApplicator::apply_to_ast(&ast, &diff).unwrap();
        let serialized = Serializer::serialize_ast(&patched);
        assert!(serialized.contains("\"a\" \"second_a\""));
        assert!(serialized.contains("\"b\" \"root_b\""));
        assert!(serialized.contains("\"a\" \"updated_nested_a\""));
        assert!(serialized.contains("\"b\" \"updated_nested_b\""));
    }
}
