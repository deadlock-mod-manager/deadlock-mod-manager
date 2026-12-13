# @deadlock-mods/vpk-parser

## 1.1.2

### Patch Changes

- 980177c: Return HTTP 400 for uploads that aren't valid VPK files

## 1.1.1

### Patch Changes

- cb61c00: Reject malformed VPKs with oversized file names instead of running out of memory
- eac0355: Bound archive extraction and VPK parsing against decompression bombs
- Updated dependencies [eac0355]
  - @deadlock-mods/common@1.4.0

## 1.1.0

### Minor Changes

- cdec390: Speed up Lockdex indexing and backfill files it never indexed

### Patch Changes

- cdec390: Fix memory leaks that got Lockdex OOM-killed during the backfill
- Updated dependencies [c1a5b52]
  - @deadlock-mods/common@1.3.1

## 1.0.1

### Patch Changes

- Updated dependencies [700bfe8]
  - @deadlock-mods/common@1.3.0

## 1.0.0

### Major Changes

- 5e75639: VPK parser in Rust to generate content hashes and mod fingerprints
