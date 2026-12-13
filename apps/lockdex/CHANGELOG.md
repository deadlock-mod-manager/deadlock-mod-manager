# @deadlock-mods/lockdex

## 0.5.1

### Patch Changes

- 3b0dc33: Recover bot and lockdex Redis writes after a failover, except cache writes
- Updated dependencies [bde85d3]
- Updated dependencies [980177c]
  - @deadlock-mods/distributed-lock@1.0.18
  - @deadlock-mods/vpk-parser@1.1.2

## 0.5.0

### Minor Changes

- eac0355: Add a Mod Sources page to browse and preview community mod sources

### Patch Changes

- 55d2924: Trace each request as one Sentry transaction and keep request secrets out of it
- eac0355: Bound archive extraction and VPK parsing against decompression bombs
- 56938d2: Identify service builds by Git revision in diagnostics and error reports
- Updated dependencies [f93c634]
- Updated dependencies [eac0355]
- Updated dependencies [cb61c00]
- Updated dependencies [da57863]
- Updated dependencies [eac0355]
- Updated dependencies [56938d2]
  - @deadlock-mods/instrumentation@0.1.17
  - @deadlock-mods/database@2.7.0
  - @deadlock-mods/shared@2.7.0
  - @deadlock-mods/common@1.4.0
  - @deadlock-mods/vpk-parser@1.1.1
  - @deadlock-mods/logging@0.2.1
  - @deadlock-mods/distributed-lock@1.0.17
  - @deadlock-mods/queue@0.2.2

## 0.4.5

### Patch Changes

- Updated dependencies [0a05843]
- Updated dependencies [072b9fe]
- Updated dependencies [9fab2e1]
  - @deadlock-mods/shared@2.6.0
  - @deadlock-mods/database@2.6.1
  - @deadlock-mods/distributed-lock@1.0.16
  - @deadlock-mods/instrumentation@0.1.16

## 0.4.4

### Patch Changes

- Updated dependencies [d16b676]
- Updated dependencies [167143d]
- Updated dependencies [7fd9a1a]
  - @deadlock-mods/database@2.6.0
  - @deadlock-mods/distributed-lock@1.0.15
  - @deadlock-mods/instrumentation@0.1.15
  - @deadlock-mods/shared@2.5.0

## 0.4.3

### Patch Changes

- Updated dependencies [4b36850]
- Updated dependencies [75477e2]
  - @deadlock-mods/database@2.5.0
  - @deadlock-mods/shared@2.5.0
  - @deadlock-mods/distributed-lock@1.0.14
  - @deadlock-mods/instrumentation@0.1.14

## 0.4.2

### Patch Changes

- Updated dependencies [7fbc30f]
  - @deadlock-mods/shared@2.4.1

## 0.4.1

### Patch Changes

- Updated dependencies [4970162]
  - @deadlock-mods/shared@2.4.0

## 0.4.0

### Minor Changes

- cdec390: Speed up Lockdex indexing and backfill files it never indexed

### Patch Changes

- cdec390: Fix memory leaks that got Lockdex OOM-killed during the backfill
- Updated dependencies [c1a5b52]
- Updated dependencies [439da9f]
- Updated dependencies [cdec390]
- Updated dependencies [cef25b0]
- Updated dependencies [cdec390]
- Updated dependencies [a153505]
- Updated dependencies [cdec390]
  - @deadlock-mods/common@1.3.1
  - @deadlock-mods/database@2.4.0
  - @deadlock-mods/vpk-parser@1.1.0
  - @deadlock-mods/queue@0.2.1
  - @deadlock-mods/instrumentation@0.1.13
  - @deadlock-mods/distributed-lock@1.0.13
  - @deadlock-mods/shared@2.3.0

## 0.3.1

### Patch Changes

- Updated dependencies [8547a02]
- Updated dependencies [2f18d23]
- Updated dependencies [23af943]
- Updated dependencies [25a668d]
  - @deadlock-mods/database@2.3.0
  - @deadlock-mods/shared@2.3.0
  - @deadlock-mods/distributed-lock@1.0.12
  - @deadlock-mods/instrumentation@0.1.12

## 0.3.0

### Minor Changes

- 437e943: Detach reports, Lockdex ingestion, server requirements, website surfaces, statistics, and Discord announcements from the mirrored GameBanana catalog.

### Patch Changes

- daa9b5f: Fix mod catalog updates being skipped for hours at a time
- Updated dependencies [2130368]
- Updated dependencies [1f98b35]
- Updated dependencies [cbab84a]
- Updated dependencies [34cbd98]
- Updated dependencies [55be2ff]
- Updated dependencies [437e943]
- Updated dependencies [daa9b5f]
- Updated dependencies [cbab84a]
- Updated dependencies [fd4234f]
  - @deadlock-mods/queue@0.2.0
  - @deadlock-mods/database@2.2.0
  - @deadlock-mods/shared@2.2.0
  - @deadlock-mods/distributed-lock@1.0.11
  - @deadlock-mods/instrumentation@0.1.11

## 0.2.10

### Patch Changes

- Updated dependencies [2cca7f5]
  - @deadlock-mods/database@2.1.0
  - @deadlock-mods/distributed-lock@1.0.10
  - @deadlock-mods/instrumentation@0.1.10
  - @deadlock-mods/shared@2.1.0

## 0.2.9

### Patch Changes

- Updated dependencies [9946781]
- Updated dependencies [700bfe8]
- Updated dependencies [2c9d7a0]
- Updated dependencies [0665051]
- Updated dependencies [2dfceee]
  - @deadlock-mods/shared@2.1.0
  - @deadlock-mods/common@1.3.0
  - @deadlock-mods/database@2.0.1
  - @deadlock-mods/instrumentation@0.1.9
  - @deadlock-mods/queue@0.1.3
  - @deadlock-mods/vpk-parser@1.0.1
  - @deadlock-mods/distributed-lock@1.0.9

## 0.2.8

### Patch Changes

- 12fd777: Reduce log noise by pre-checking VPK existence before jobs
- 12fd777: Fix OOM crashes in archive extraction and VPK parsing
- Updated dependencies [795024d]
- Updated dependencies [0687f21]
- Updated dependencies [2c60dab]
- Updated dependencies [7bb1d98]
- Updated dependencies [791de90]
- Updated dependencies [7bb1d98]
- Updated dependencies [7074850]
- Updated dependencies [bca8aae]
- Updated dependencies [88b55b8]
- Updated dependencies [b573253]
  - @deadlock-mods/database@2.0.0
  - @deadlock-mods/shared@2.0.0
  - @deadlock-mods/logging@0.2.0
  - @deadlock-mods/distributed-lock@1.0.8
  - @deadlock-mods/instrumentation@0.1.8
  - @deadlock-mods/queue@0.1.2

## 0.2.7

### Patch Changes

- e7b2601: Complete mod-file queue jobs when the ModDownload row is missing instead of failing them
- Updated dependencies [a8a0e2c]
  - @deadlock-mods/shared@1.8.1

## 0.2.6

### Patch Changes

- Updated dependencies [3da6533]
- Updated dependencies [87fa249]
- Updated dependencies [c61de94]
- Updated dependencies [3da6533]
- Updated dependencies [3da6533]
- Updated dependencies [3da6533]
- Updated dependencies [3da6533]
  - @deadlock-mods/queue@0.1.1
  - @deadlock-mods/common@1.2.1
  - @deadlock-mods/database@1.8.1
  - @deadlock-mods/distributed-lock@1.0.7
  - @deadlock-mods/instrumentation@0.1.7
  - @deadlock-mods/shared@1.8.0

## 0.2.5

### Patch Changes

- Updated dependencies [48f028f]
- Updated dependencies [cb40fc6]
  - @deadlock-mods/shared@1.8.0
  - @deadlock-mods/database@1.8.0
  - @deadlock-mods/distributed-lock@1.0.6
  - @deadlock-mods/instrumentation@0.1.6

## 0.2.4

### Patch Changes

- Updated dependencies [07b9688]
- Updated dependencies [3414ada]
- Updated dependencies [9c0bbf1]
- Updated dependencies [729e39c]
  - @deadlock-mods/database@1.7.1
  - @deadlock-mods/common@1.2.0
  - @deadlock-mods/distributed-lock@1.0.5
  - @deadlock-mods/instrumentation@0.1.5
  - @deadlock-mods/shared@1.7.0

## 0.2.3

### Patch Changes

- Updated dependencies [f48352c]
  - @deadlock-mods/database@1.7.0
  - @deadlock-mods/shared@1.7.0
  - @deadlock-mods/distributed-lock@1.0.4
  - @deadlock-mods/instrumentation@0.1.4

## 0.2.2

### Patch Changes

- Updated dependencies [3127b8d]
  - @deadlock-mods/database@1.6.0
  - @deadlock-mods/shared@1.6.0
  - @deadlock-mods/distributed-lock@1.0.3
  - @deadlock-mods/instrumentation@0.1.3

## 0.2.1

### Patch Changes

- Updated dependencies [f02f058]
- Updated dependencies [921a7a8]
- Updated dependencies [921a7a8]
- Updated dependencies [921a7a8]
- Updated dependencies [0a2b9f4]
- Updated dependencies [23e1528]
- Updated dependencies [51c1afb]
  - @deadlock-mods/database@1.5.0
  - @deadlock-mods/shared@1.5.0
  - @deadlock-mods/distributed-lock@1.0.2
  - @deadlock-mods/instrumentation@0.1.2

## 0.2.0

### Minor Changes

- Ability to scan local packages for existing addons

### Patch Changes

- Updated dependencies
  - @deadlock-mods/common@1.1.0
  - @deadlock-mods/database@1.4.0
  - @deadlock-mods/instrumentation@0.1.1
  - @deadlock-mods/distributed-lock@1.0.1
  - @deadlock-mods/shared@1.4.0

## 0.1.1

### Patch Changes

- Updated dependencies [5e75639]
  - @deadlock-mods/vpk-parser@1.0.0
