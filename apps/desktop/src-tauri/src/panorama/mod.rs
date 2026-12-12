//! Build a Panorama add-on from the installed layout and a bundled script.

use std::fs;
use std::path::Path;

use vpkmanager::source2::kv3::{self, Seg, Value};
use vpkmanager::source2::resource::Resource;

use crate::errors::Error;
use crate::vpk_archive_cache::open_archive;

/// A compiled Panorama script with an empty body, so no JavaScript compiler is
/// needed at runtime: building the script swaps the source into its
/// empty `DATA` block, which the game loads as plain text.
///
/// It was made by compiling an empty `panorama/scripts/dmm_live_bridge.js` in
/// a Deadlock workshop addon named `dmm-live-bridge`, which is why its `RED2`
/// block still names that search path and describes an empty source. The game
/// does not check that metadata when it loads the script. Regenerate it the
/// same way if a game update changes the resource format.
pub(crate) const SCRIPT_TEMPLATE: &[u8] = include_bytes!("script_template.vjs_c");

fn invalid(message: impl Into<String>) -> Error {
  Error::InvalidInput(message.into())
}

fn is_node(value: &Value, kind: &str) -> bool {
  value.get("eType").and_then(Value::as_str) == Some(kind)
}

/// The Workshop compiler emits `child` for one include. The existing Live
/// bridge uses the list form and names the compiled resource directly.
#[derive(Clone, Copy)]
pub(crate) enum ScriptInclude {
  Single(&'static str),
  List(&'static str),
}

pub(crate) fn patch_layout(base: &[u8], script: ScriptInclude) -> Result<Vec<u8>, Error> {
  let bad = |what: &str| invalid(format!("Unexpected Panorama layout: {what}"));
  let resource = Resource::parse(base).map_err(|_| bad("not a compiled resource"))?;
  let index = resource
    .blocks()
    .iter()
    .position(|block| &block.kind == b"LaCo")
    .ok_or_else(|| bad("no layout block"))?;
  let payload = resource
    .get_block_by_index(index)
    .ok_or_else(|| bad("layout block out of range"))?;
  let tree = kv3::decode(payload).map_err(|_| bad("layout block is not KV3"))?;

  let children = tree
    .get("m_AST")
    .and_then(|ast| ast.get("m_pRoot"))
    .and_then(|root| root.get("vecChildren"))
    .and_then(Value::as_array)
    .ok_or_else(|| bad("no root"))?;
  if children.iter().any(|node| is_node(node, "SCRIPTS")) {
    return Err(bad("it already loads scripts"));
  }
  // The compiler uses the same INCLUDE node for styles and scripts.
  let (position, styles) = children
    .iter()
    .enumerate()
    .find(|(_, node)| is_node(node, "STYLES"))
    .ok_or_else(|| bad("no styles"))?;
  let mut include = styles
    .get("vecChildren")
    .and_then(Value::as_array)
    .and_then(<[Value]>::first)
    .filter(|node| is_node(node, "INCLUDE"))
    .cloned()
    .ok_or_else(|| bad("no style includes"))?;
  let reference = include
    .get_mut("child")
    .filter(|node| is_node(node, "REFERENCE_COMPILED"))
    .and_then(|reference| reference.get_mut("name"))
    .ok_or_else(|| bad("include without a compiled reference"))?;
  let (ScriptInclude::Single(name) | ScriptInclude::List(name)) = script;
  *reference = Value::String(name.into());

  let child = match script {
    ScriptInclude::Single(_) => ("child".into(), include),
    ScriptInclude::List(_) => ("vecChildren".into(), Value::Array(vec![include])),
  };
  let mut fields = vec![("eType".into(), Value::String("SCRIPTS".into())), child];
  if let Some(position) = styles.get("sourceLineColumn") {
    fields.push(("sourceLineColumn".into(), position.clone()));
  }
  let scripts = Value::Object(fields);

  let path = [
    Seg::Key("m_AST".into()),
    Seg::Key("m_pRoot".into()),
    Seg::Key("vecChildren".into()),
  ];
  let patched = kv3::insert_array_element_adding(payload, &path, position + 1, &scripts)
    .map_err(|error| invalid(format!("Could not patch the Panorama layout: {error}")))?;
  resource
    .rebuild_with_block_preserving(index, &patched)
    .map_err(|error| invalid(format!("Could not rebuild the Panorama layout: {error}")))
}

pub(crate) fn build_script(source: &str) -> Result<Vec<u8>, Error> {
  Resource::parse(SCRIPT_TEMPLATE)
    .and_then(|template| template.rebuild_with_data(source.as_bytes()))
    .map_err(|error| invalid(format!("Could not build the Panorama script: {error}")))
}

/// Why the current game's layout could not be patched.
#[derive(Debug)]
pub(crate) enum LayoutError {
  /// The game's files could not be read.
  Unreadable(Error),
  /// The game's layout no longer has the shape we can patch.
  Incompatible(Error),
}

impl From<LayoutError> for Error {
  fn from(error: LayoutError) -> Self {
    match error {
      LayoutError::Unreadable(error) | LayoutError::Incompatible(error) => error,
    }
  }
}

pub(crate) fn expected_layout(
  pak_dir: &Path,
  entry: &str,
  script: ScriptInclude,
) -> Result<Vec<u8>, LayoutError> {
  let archive = open_archive(pak_dir, None).map_err(LayoutError::Unreadable)?;
  let base = archive.extract_entry(entry).map_err(|error| {
    LayoutError::Unreadable(invalid(format!("Could not read {entry}: {error}")))
  })?;
  patch_layout(&base, script).map_err(LayoutError::Incompatible)
}

/// Has `write` fill a temporary file next to `destination`, then renames it
/// over `destination`, so nothing ever reads half a file.
pub(crate) fn replace_with(
  destination: &Path,
  write: impl FnOnce(&Path) -> Result<(), Error>,
) -> Result<(), Error> {
  let parent = destination
    .parent()
    .ok_or_else(|| invalid(format!("{} has no folder", destination.display())))?;
  fs::create_dir_all(parent)?;
  // Closed so `write` can replace it, and still removed if anything fails.
  let temp = tempfile::Builder::new()
    .prefix(".dmm-panorama")
    .suffix(".vpk")
    .tempfile_in(parent)?
    .into_temp_path();
  write(&temp)?;
  temp.persist(destination).map_err(|error| error.error)?;
  Ok(())
}

pub(crate) fn write_addon(
  destination: &Path,
  layout: (&str, &[u8]),
  script: (&str, &[u8]),
) -> Result<(), Error> {
  let staging = tempfile::tempdir()?;
  for (path, bytes) in [layout, script] {
    let target = staging.path().join(path);
    if let Some(parent) = target.parent() {
      fs::create_dir_all(parent)?;
    }
    fs::write(target, bytes)?;
  }
  replace_with(destination, |temp| {
    vpkmanager::pack_directory(staging.path(), temp)
      .map(|_| ())
      .map_err(|error| invalid(format!("Could not pack the Panorama add-on: {error}")))
  })
}
