# @deadlock-mods/queue

## 0.2.2

### Patch Changes

- Updated dependencies [eac0355]
- Updated dependencies [56938d2]
  - @deadlock-mods/common@1.4.0
  - @deadlock-mods/logging@0.2.1

## 0.2.1

### Patch Changes

- cdec390: Speed up Lockdex indexing and backfill files it never indexed
- a153505: Stop retired GameBanana RSS jobs from repeatedly failing in the worker queue.
- Updated dependencies [c1a5b52]
  - @deadlock-mods/common@1.3.1

## 0.2.0

### Minor Changes

- 2130368: Run scheduled jobs in a dedicated worker instead of the API pods
- daa9b5f: Fix mod catalog updates being skipped for hours at a time

## 0.1.3

### Patch Changes

- Updated dependencies [700bfe8]
  - @deadlock-mods/common@1.3.0

## 0.1.2

### Patch Changes

- Updated dependencies [7bb1d98]
- Updated dependencies [7bb1d98]
- Updated dependencies [88b55b8]
  - @deadlock-mods/logging@0.2.0

## 0.1.1

### Patch Changes

- 3da6533: Fix BaseQueue job options (retries, backoff, etc.) being ignored at wrong BullMQ level
- 3da6533: Fix cron jobs ignoring defaultJobOptions (retries, backoff, removeOnFail) from queue config
