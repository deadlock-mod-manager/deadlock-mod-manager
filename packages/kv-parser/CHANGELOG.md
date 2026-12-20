# @deadlock-mods/kv-parser

## 0.5.0

### Minor Changes

- 9a3eb6f: Add lossless localization parsing and editing for UTF-8 and UTF-16 text

### Patch Changes

- 5b879c9: Preserve unknown escapes and allow configurable inclusive token length limits
- Updated dependencies [eac0355]
  - @deadlock-mods/common@1.4.0

## 0.4.0

### Minor Changes

- 4b641d9: Refuse to edit malformed game config files instead of rewriting them

### Patch Changes

- 4b641d9: Keep custom game search paths when launching or disabling mods

## 0.3.2

### Patch Changes

- Updated dependencies [c1a5b52]
  - @deadlock-mods/common@1.3.1

## 0.3.1

### Patch Changes

- Updated dependencies [700bfe8]
  - @deadlock-mods/common@1.3.0

## 0.3.0

### Minor Changes

- 0892387: Add comprehensive array support to diff system - Add and Remove operations now properly handle arrays, allowing duplicate keys to be added/removed correctly

### Patch Changes

- 0892387: Fix comment positioning in patch application - "after" comments now appear after ALL entries, not just the target key's last entry

## 0.2.0

### Minor Changes

- e7160f0: Add native Rust KeyValues parser with Bun FFI bindings

## 0.1.0

### Minor Changes

- Initial release of native Rust KeyValues parser with Bun FFI bindings
- Full AST support with perfect fidelity preservation
- Tokenizer, parser, serializer, document API, and diff system
- Comprehensive Rust and TypeScript tests
