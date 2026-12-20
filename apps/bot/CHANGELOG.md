# @deadlock-mods/bot

## 1.8.1

### Patch Changes

- 481eda3: Keep the Discord bot disabled when BOT_ENABLED is set to "false"
- 2902ae4: Stop sending support conversations to Langfuse and Sentry
- 3b0dc33: Recover bot and lockdex Redis writes after a failover, except cache writes
- Updated dependencies [980177c]
  - @deadlock-mods/vpk-parser@1.1.2

## 1.8.0

### Minor Changes

- ecd15cf: Add a browser builder by URL or pick one from the community directory
- eac0355: Add a Mod Sources page to browse and preview community mod sources

### Patch Changes

- f93c634: Report process errors once and restart the bot after unhandled rejections
- 56938d2: Report handled bot errors to Sentry after startup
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
  - @deadlock-mods/feature-flags@0.2.15
  - @deadlock-mods/queue@0.2.2

## 1.7.1

### Patch Changes

- Updated dependencies [0a05843]
- Updated dependencies [072b9fe]
- Updated dependencies [9fab2e1]
  - @deadlock-mods/shared@2.6.0
  - @deadlock-mods/database@2.6.1
  - @deadlock-mods/feature-flags@0.2.14
  - @deadlock-mods/instrumentation@0.1.16

## 1.7.0

### Minor Changes

- d13eed9: Pin a mod of the week for a set number of days with the /modoftheweek bot command

### Patch Changes

- Updated dependencies [d16b676]
- Updated dependencies [167143d]
- Updated dependencies [7fd9a1a]
  - @deadlock-mods/database@2.6.0
  - @deadlock-mods/feature-flags@0.2.13
  - @deadlock-mods/instrumentation@0.1.15
  - @deadlock-mods/shared@2.5.0

## 1.6.1

### Patch Changes

- Updated dependencies [4b36850]
- Updated dependencies [75477e2]
  - @deadlock-mods/database@2.5.0
  - @deadlock-mods/shared@2.5.0
  - @deadlock-mods/feature-flags@0.2.12
  - @deadlock-mods/instrumentation@0.1.14

## 1.6.0

### Minor Changes

- 7fbc30f: Add /perfconfig to mark GameBanana uploads as performance configs
- 6ad2a4b: Allow English moderation across all current and future server channels.

### Patch Changes

- 7fbc30f: Keep Install for performance configs that also ship VPKs
- Updated dependencies [7fbc30f]
  - @deadlock-mods/shared@2.4.1

## 1.5.1

### Patch Changes

- Updated dependencies [4970162]
  - @deadlock-mods/shared@2.4.0

## 1.5.0

### Minor Changes

- 439da9f: Add a moderator command to clear reports by mod URL, member URL, or exact author name.
- ddfc7a5: Add /forum cleanup so forum staff can trigger the scheduled cleanup immediately.
- 4e0c11c: Add English-only channel moderation with warnings and repeat-message deletion
- cdec390: Add status tags, close and solve controls, and idle auto-close to forum posts

### Patch Changes

- cef25b0: Show total report counts when clearing reports and refresh stale counts.
- 3bd448c: Allow blacklist staff, including Moderators and Community Support, to clear mod reports.
- d5539c4: Show report-clearing results publicly in the channel.
- Updated dependencies [c1a5b52]
- Updated dependencies [439da9f]
- Updated dependencies [cdec390]
- Updated dependencies [c6b0443]
- Updated dependencies [cef25b0]
- Updated dependencies [a4d7103]
- Updated dependencies [cdec390]
- Updated dependencies [a153505]
- Updated dependencies [cdec390]
  - @deadlock-mods/common@1.3.1
  - @deadlock-mods/database@2.4.0
  - @deadlock-mods/vpk-parser@1.1.0
  - @deadlock-mods/queue@0.2.1
  - @deadlock-mods/feature-flags@0.2.11
  - @deadlock-mods/instrumentation@0.1.13
  - @deadlock-mods/shared@2.3.0

## 1.4.1

### Patch Changes

- 726bbf2: Disable AI support and privileged intents by default while review is postponed.
- Updated dependencies [8547a02]
- Updated dependencies [2f18d23]
- Updated dependencies [23af943]
- Updated dependencies [25a668d]
  - @deadlock-mods/database@2.3.0
  - @deadlock-mods/shared@2.3.0
  - @deadlock-mods/feature-flags@0.2.10
  - @deadlock-mods/instrumentation@0.1.12

## 1.4.0

### Minor Changes

- 34cbd98: Add provider-identity policy rules, a versioned policy manifest, desktop enforcement, legacy-rule backfill, and Mod/Sound blacklist management.
- 437e943: Detach reports, Lockdex ingestion, server requirements, website surfaces, statistics, and Discord announcements from the mirrored GameBanana catalog.

### Patch Changes

- cbab84a: Fix direct GameBanana downloads, catalog recovery, and policy metadata.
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
  - @deadlock-mods/feature-flags@0.2.9
  - @deadlock-mods/instrumentation@0.1.11

## 1.3.0

### Minor Changes

- 2cca7f5: Add reusable Discord quick answers with persistent image and video attachments

### Patch Changes

- Updated dependencies [2cca7f5]
  - @deadlock-mods/database@2.1.0
  - @deadlock-mods/feature-flags@0.2.8
  - @deadlock-mods/instrumentation@0.1.10
  - @deadlock-mods/shared@2.1.0

## 1.2.8

### Patch Changes

- Updated dependencies [9946781]
- Updated dependencies [700bfe8]
- Updated dependencies [2c9d7a0]
- Updated dependencies [0665051]
- Updated dependencies [2dfceee]
  - @deadlock-mods/shared@2.1.0
  - @deadlock-mods/common@1.3.0
  - @deadlock-mods/database@2.0.1
  - @deadlock-mods/feature-flags@0.2.7
  - @deadlock-mods/instrumentation@0.1.9
  - @deadlock-mods/queue@0.1.3
  - @deadlock-mods/vpk-parser@1.0.1

## 1.2.7

### Patch Changes

- 7bb1d98: Add wide event helpers and canonical log lines for the bot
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
  - @deadlock-mods/feature-flags@0.2.6
  - @deadlock-mods/instrumentation@0.1.8
  - @deadlock-mods/queue@0.1.2

## 1.2.6

### Patch Changes

- Updated dependencies [a8a0e2c]
  - @deadlock-mods/shared@1.8.1

## 1.2.5

### Patch Changes

- 3da6533: Fix Kubernetes liveness probe causing unnecessary pod restarts on dependency degradation
- 60cee2e: Fix critical and high security vulnerabilities by updating direct dependencies (hono, react-router, @langchain/core, langchain, next) and adding pnpm overrides for vulnerable transitive dependencies (fast-xml-parser, minimatch, tar, seroval, h3, rollup, @isaacs/brace-expansion)
- c817f44: Propagate Redis publish errors in report status updates instead of swallowing
- 3da6533: Fix unhandled rejection in pattern sync crashing bot on transient failures
- Updated dependencies [3da6533]
- Updated dependencies [87fa249]
- Updated dependencies [c61de94]
- Updated dependencies [3da6533]
- Updated dependencies [3da6533]
- Updated dependencies [3da6533]
  - @deadlock-mods/queue@0.1.1
  - @deadlock-mods/feature-flags@0.2.5
  - @deadlock-mods/common@1.2.1
  - @deadlock-mods/database@1.8.1
  - @deadlock-mods/instrumentation@0.1.7
  - @deadlock-mods/shared@1.8.0

## 1.2.4

### Patch Changes

- Updated dependencies [48f028f]
- Updated dependencies [cb40fc6]
  - @deadlock-mods/shared@1.8.0
  - @deadlock-mods/database@1.8.0
  - @deadlock-mods/feature-flags@0.2.4
  - @deadlock-mods/instrumentation@0.1.6

## 1.2.3

### Patch Changes

- 3414ada: Add Redis caching for mod listings and stats to reduce database egress bandwidth
- Updated dependencies [07b9688]
- Updated dependencies [3414ada]
- Updated dependencies [9c0bbf1]
- Updated dependencies [729e39c]
  - @deadlock-mods/database@1.7.1
  - @deadlock-mods/common@1.2.0
  - @deadlock-mods/feature-flags@0.2.3
  - @deadlock-mods/instrumentation@0.1.5
  - @deadlock-mods/shared@1.7.0

## 1.2.2

### Patch Changes

- Updated dependencies [f48352c]
  - @deadlock-mods/database@1.7.0
  - @deadlock-mods/shared@1.7.0
  - @deadlock-mods/feature-flags@0.2.2
  - @deadlock-mods/instrumentation@0.1.4

## 1.2.1

### Patch Changes

- Updated dependencies [3127b8d]
  - @deadlock-mods/database@1.6.0
  - @deadlock-mods/shared@1.6.0
  - @deadlock-mods/feature-flags@0.2.1
  - @deadlock-mods/instrumentation@0.1.3

## 1.2.0

### Minor Changes

- 1e128a5: Add health checks and improve bot reliability
- 0a2b9f4: Add message triage system to automatically detect and redirect bug reports and help requests to appropriate channels
- 0a2b9f4: Add bot command to manage message triage patterns
- 51c1afb: Add mod blacklist system with Discord admin commands
- 0a2b9f4: Add automatic support bot replies to bug report forum channel posts and replies
- 0a2b9f4: Add prompt syncing to Langfuse on bot startup

### Patch Changes

- 0a2b9f4: Fix bot crashes by adding global error handlers and improving error boundaries
- aff54c9: Fix bot pod crashes and health check timeouts in Kubernetes deployment
- Updated dependencies [f02f058]
- Updated dependencies [921a7a8]
- Updated dependencies [921a7a8]
- Updated dependencies [921a7a8]
- Updated dependencies [0a2b9f4]
- Updated dependencies [23e1528]
- Updated dependencies [51c1afb]
  - @deadlock-mods/feature-flags@0.2.0
  - @deadlock-mods/database@1.5.0
  - @deadlock-mods/shared@1.5.0
  - @deadlock-mods/instrumentation@0.1.2

## 1.1.0

### Minor Changes

- Reporting system

### Patch Changes

- Updated dependencies
  - @deadlock-mods/database@1.4.0
  - @deadlock-mods/instrumentation@0.1.1
  - @deadlock-mods/shared@1.4.0
