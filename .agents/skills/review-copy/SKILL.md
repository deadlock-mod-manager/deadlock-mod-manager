---
name: review-copy
description: Reviews new or changed user-facing copy across the repo for accuracy, clarity and product voice. Use whenever writing or reviewing UI strings, hardcoded messages, website content, player docs, changesets or release notes, including during feature work and bug fixes.
---

# Review copy

Check every changed message in context before finishing the task.

## 1. Find the copy

- For implementation, include the task's staged, unstaged and new files. Leave unrelated edits alone. For a requested comparison, read both Git objects directly. Use the merge base to isolate a PR.
- Compare locale values by key, including array entries. Check rendered text outside locales too, including fallbacks, tooltips, accessible names, errors and notifications. Include player-facing docs, web pages, bot responses, What's New and changesets.
- Skip unchanged or moved text, generated duplicates, internal logs and test fixtures. Read adjacent labels and the screen or command that uses each message.

## 2. Check what players will understand

- Verify claims against the implementation at the revision under review. Follow defaults, permissions, timing, failure and undo paths. Check what gets shared, saved, overwritten or left behind. Cite the relevant code for any mismatch. Mark uncertainty if the behavior cannot be verified.
- Apply the [product voice](../../context/PRODUCT.md) and [humanizer](../humanizer/SKILL.md) rubric. Use the names players see in the app. Replace internal terms with the visible effect. Keep technical names needed to find a setting or fix a problem.
- Cut staged openings, empty closers, forced contrasts or lists, hype, filler and unnecessary em dashes. Preserve meaningful warnings and qualifications. Flag specific wording problems without guessing who wrote the copy.
- Never use a middle dot (`·`) as a separator, including in composed strings. In `apps/www`, omit closing call-to-action bands.

## 3. Finish the review

- **During implementation**, fix issues in the task's copy. Preserve localization keys, placeholders, plural forms, links and markup. Recheck the final diff, including any changeset added last. Verify changed locale files parse and interpolation still matches the callers.
- **For review-only tasks**, leave files untouched. Group findings by severity, with misleading behavior or privacy claims first. Give the key or file and line, current wording, one-line reason and proposed rewrite. Skip clean strings. For a copy audit, end with counts reviewed and flagged, and identify any gaps in coverage.

Example for a setting that blocks relay locations

> `serverPicker.description` reads "Choose your match server." Blocking relays influences routing but cannot guarantee the match server. Use "Block relay locations to influence matchmaking."
