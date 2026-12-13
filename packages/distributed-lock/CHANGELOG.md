# @deadlock-mods/distributed-lock

## 1.0.18

### Patch Changes

- bde85d3: Fix a false "sync already running" message when the database is unavailable

## 1.0.17

### Patch Changes

- Updated dependencies [eac0355]
- Updated dependencies [da57863]
- Updated dependencies [56938d2]
  - @deadlock-mods/database@2.7.0
  - @deadlock-mods/common@1.4.0
  - @deadlock-mods/logging@0.2.1

## 1.0.16

### Patch Changes

- Updated dependencies [9fab2e1]
  - @deadlock-mods/database@2.6.1

## 1.0.15

### Patch Changes

- Updated dependencies [d16b676]
- Updated dependencies [167143d]
- Updated dependencies [7fd9a1a]
  - @deadlock-mods/database@2.6.0

## 1.0.14

### Patch Changes

- Updated dependencies [4b36850]
  - @deadlock-mods/database@2.5.0

## 1.0.13

### Patch Changes

- Updated dependencies [439da9f]
- Updated dependencies [cdec390]
- Updated dependencies [cef25b0]
- Updated dependencies [cdec390]
  - @deadlock-mods/database@2.4.0

## 1.0.12

### Patch Changes

- Updated dependencies [8547a02]
- Updated dependencies [23af943]
  - @deadlock-mods/database@2.3.0

## 1.0.11

### Patch Changes

- Updated dependencies [1f98b35]
- Updated dependencies [34cbd98]
- Updated dependencies [437e943]
  - @deadlock-mods/database@2.2.0

## 1.0.10

### Patch Changes

- Updated dependencies [2cca7f5]
  - @deadlock-mods/database@2.1.0

## 1.0.9

### Patch Changes

- @deadlock-mods/database@2.0.1

## 1.0.8

### Patch Changes

- Updated dependencies [795024d]
- Updated dependencies [2c60dab]
- Updated dependencies [7bb1d98]
- Updated dependencies [791de90]
- Updated dependencies [7bb1d98]
- Updated dependencies [bca8aae]
- Updated dependencies [88b55b8]
- Updated dependencies [b573253]
  - @deadlock-mods/database@2.0.0
  - @deadlock-mods/logging@0.2.0

## 1.0.7

### Patch Changes

- 3da6533: Fix distributed locks expiring despite active heartbeats; extend expiresAt correctly
- Updated dependencies [c61de94]
- Updated dependencies [3da6533]
- Updated dependencies [3da6533]
  - @deadlock-mods/database@1.8.1

## 1.0.6

### Patch Changes

- Updated dependencies [cb40fc6]
  - @deadlock-mods/database@1.8.0

## 1.0.5

### Patch Changes

- Updated dependencies [07b9688]
- Updated dependencies [9c0bbf1]
- Updated dependencies [729e39c]
  - @deadlock-mods/database@1.7.1

## 1.0.4

### Patch Changes

- Updated dependencies [f48352c]
  - @deadlock-mods/database@1.7.0

## 1.0.3

### Patch Changes

- Updated dependencies [3127b8d]
  - @deadlock-mods/database@1.6.0

## 1.0.2

### Patch Changes

- Updated dependencies [f02f058]
- Updated dependencies [921a7a8]
- Updated dependencies [921a7a8]
- Updated dependencies [921a7a8]
- Updated dependencies [0a2b9f4]
- Updated dependencies [23e1528]
- Updated dependencies [51c1afb]
  - @deadlock-mods/database@1.5.0

## 1.0.1

### Patch Changes

- Updated dependencies
  - @deadlock-mods/database@1.4.0

## 1.0.0

### Added

- Initial release of distributed lock service
- Support for acquiring and releasing distributed locks with automatic heartbeats
- Configurable timeouts and heartbeat intervals
- Automatic cleanup of expired locks
- Lock status querying and information retrieval
- Proper cleanup of resources on service shutdown
