# @deadlock-mods/auth

## 1.2.3

### Patch Changes

- 0b1bee2: Finish requests in progress before the API and auth stop for a deploy

## 1.2.2

### Patch Changes

- 55d2924: Trace each request as one Sentry transaction and keep request secrets out of it
- ad0b660: Update Better Auth to 1.7.16 with its latest security fixes
- 56938d2: Identify service builds by Git revision in diagnostics and error reports
- Updated dependencies [f93c634]
- Updated dependencies [eac0355]
- Updated dependencies [da57863]
- Updated dependencies [56938d2]
  - @deadlock-mods/instrumentation@0.1.17
  - @deadlock-mods/database@2.7.0
  - @deadlock-mods/shared@2.7.0
  - @deadlock-mods/common@1.4.0
  - @deadlock-mods/logging@0.2.1
  - @deadlock-mods/feature-flags@0.2.15

## 1.2.1

### Patch Changes

- Updated dependencies [0a05843]
- Updated dependencies [072b9fe]
- Updated dependencies [9fab2e1]
  - @deadlock-mods/shared@2.6.0
  - @deadlock-mods/database@2.6.1
  - @deadlock-mods/feature-flags@0.2.14
  - @deadlock-mods/instrumentation@0.1.16

## 1.2.0

### Minor Changes

- 167143d: Upgrade Better Auth to 1.7 and move sign-in to the new OAuth provider

### Patch Changes

- b765db4: Reject Steam signup with an email already in use and show clearer sign-in errors.
- Updated dependencies [d16b676]
- Updated dependencies [167143d]
- Updated dependencies [7fd9a1a]
  - @deadlock-mods/database@2.6.0
  - @deadlock-mods/feature-flags@0.2.13
  - @deadlock-mods/instrumentation@0.1.15
  - @deadlock-mods/shared@2.5.0

## 1.1.7

### Patch Changes

- Updated dependencies [4b36850]
- Updated dependencies [19e8ec5]
- Updated dependencies [75477e2]
  - @deadlock-mods/database@2.5.0
  - @deadlock-mods/shared@2.5.0
  - @deadlock-mods/ui@0.3.2
  - @deadlock-mods/feature-flags@0.2.12
  - @deadlock-mods/instrumentation@0.1.14

## 1.1.6

### Patch Changes

- Updated dependencies [7fbc30f]
  - @deadlock-mods/shared@2.4.1

## 1.1.5

### Patch Changes

- Updated dependencies [4970162]
  - @deadlock-mods/shared@2.4.0

## 1.1.4

### Patch Changes

- Updated dependencies [c1a5b52]
- Updated dependencies [439da9f]
- Updated dependencies [cdec390]
- Updated dependencies [c6b0443]
- Updated dependencies [cef25b0]
- Updated dependencies [a4d7103]
- Updated dependencies [cdec390]
  - @deadlock-mods/common@1.3.1
  - @deadlock-mods/database@2.4.0
  - @deadlock-mods/feature-flags@0.2.11
  - @deadlock-mods/instrumentation@0.1.13
  - @deadlock-mods/shared@2.3.0

## 1.1.3

### Patch Changes

- Updated dependencies [8547a02]
- Updated dependencies [2f18d23]
- Updated dependencies [23af943]
- Updated dependencies [25a668d]
  - @deadlock-mods/database@2.3.0
  - @deadlock-mods/shared@2.3.0
  - @deadlock-mods/feature-flags@0.2.10
  - @deadlock-mods/instrumentation@0.1.12

## 1.1.2

### Patch Changes

- Updated dependencies [1f98b35]
- Updated dependencies [cbab84a]
- Updated dependencies [34cbd98]
- Updated dependencies [55be2ff]
- Updated dependencies [437e943]
- Updated dependencies [cbab84a]
- Updated dependencies [fd4234f]
  - @deadlock-mods/database@2.2.0
  - @deadlock-mods/shared@2.2.0
  - @deadlock-mods/feature-flags@0.2.9
  - @deadlock-mods/instrumentation@0.1.11

## 1.1.1

### Patch Changes

- Updated dependencies [2cca7f5]
  - @deadlock-mods/database@2.1.0
  - @deadlock-mods/feature-flags@0.2.8
  - @deadlock-mods/instrumentation@0.1.10
  - @deadlock-mods/shared@2.1.0

## 1.1.0

### Minor Changes

- c7c5502: Add Sign in with Discord on the auth login page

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

## 1.0.6

### Patch Changes

- Updated dependencies [795024d]
- Updated dependencies [0687f21]
- Updated dependencies [2c60dab]
- Updated dependencies [7bb1d98]
- Updated dependencies [82ec280]
- Updated dependencies [791de90]
- Updated dependencies [7bb1d98]
- Updated dependencies [7074850]
- Updated dependencies [bca8aae]
- Updated dependencies [88b55b8]
- Updated dependencies [b573253]
  - @deadlock-mods/database@2.0.0
  - @deadlock-mods/shared@2.0.0
  - @deadlock-mods/logging@0.2.0
  - @deadlock-mods/ui@0.3.1
  - @deadlock-mods/feature-flags@0.2.6
  - @deadlock-mods/instrumentation@0.1.8

## 1.0.5

### Patch Changes

- Updated dependencies [a8a0e2c]
  - @deadlock-mods/shared@1.8.1

## 1.0.4

### Patch Changes

- 3da6533: Fix Steam trusted origins wildcard to restrict single-level subdomains only
- 60cee2e: Fix critical and high security vulnerabilities by updating direct dependencies (hono, react-router, @langchain/core, langchain, next) and adding pnpm overrides for vulnerable transitive dependencies (fast-xml-parser, minimatch, tar, seroval, h3, rollup, @isaacs/brace-expansion)
- 3da6533: Fix health endpoint 503 on degraded status causing unnecessary Kubernetes restarts
- Updated dependencies [87fa249]
- Updated dependencies [c61de94]
- Updated dependencies [3da6533]
- Updated dependencies [3da6533]
  - @deadlock-mods/feature-flags@0.2.5
  - @deadlock-mods/common@1.2.1
  - @deadlock-mods/database@1.8.1
  - @deadlock-mods/instrumentation@0.1.7
  - @deadlock-mods/shared@1.8.0

## 1.0.3

### Patch Changes

- Updated dependencies [48f028f]
- Updated dependencies [cb40fc6]
  - @deadlock-mods/shared@1.8.0
  - @deadlock-mods/database@1.8.0
  - @deadlock-mods/feature-flags@0.2.4
  - @deadlock-mods/instrumentation@0.1.6

## 1.0.2

### Patch Changes

- Updated dependencies [07b9688]
- Updated dependencies [3414ada]
- Updated dependencies [9c0bbf1]
- Updated dependencies [729e39c]
  - @deadlock-mods/database@1.7.1
  - @deadlock-mods/common@1.2.0
  - @deadlock-mods/feature-flags@0.2.3
  - @deadlock-mods/instrumentation@0.1.5
  - @deadlock-mods/shared@1.7.0

## 1.0.1

### Patch Changes

- Auth refactor
