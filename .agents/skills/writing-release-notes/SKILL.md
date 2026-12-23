---
name: writing-release-notes
description: Use when writing a changelog or release body. Reader-first.
license: MIT (adapted from osmontero/opencode-skills writing-release-notes)
---

# Writing release notes

Adapted from `osmontero/opencode-skills` `skills/writing-release-notes` (MIT). The owner rejects both extremes: a body that pastes the changelog (refactor entries, 300-character bullets, a SemVer lecture) and a body so trimmed he can't see which issues it closed. The target is reader-first and complete.

Rewriting releases that are already published: follow `references/bulk-rewrite.md`.

## The rule

**Every entry says what changed for the reader, not what changed in the code.** "Refactored the auth middleware" is a commit message; "Sessions now survive a restart" is a release note. An entry with no reader-visible effect is left out: file splits, archived scripts, template conversions, internal renames, test and CI churn. The commit log is one click away.

The reader is deciding two things: should I upgrade, and what breaks if I do. Every line serves one of those or goes.

## Three documents, not one

- **CHANGELOG.md** section: terse, one line per change, grouped by type. The audit trail.
- **Release body** (Gitea release): a two-line opener, an Upgrade block, highlights in a sentence or two each, then the short list. Not a paste of the changelog.
- **Upgrade guide**: only when a breaking change needs more than three steps; link it, don't inline it.

## Issues and PRs closed (required)

The owner reads a release to see which tickets it closed out. A body without them is too sparse, even when every entry is reader-first.

- Every entry carries its issue number, and its PR number when they differ: `(#247, PR #253)`. Work with no issue cites the PR.
- End the body with a `## Closed in this release` section listing every issue the release closed, one per line: `#N` plus the issue title as plain words, PR in brackets. Then a line for merged PRs with no issue (UI series, research docs, syncs), grouped by theme.
- Build the list from data, not memory. Take the merged PRs from `git log --first-parent vPREV..vNEW` (`(#N) from` in merge subjects), or from the PR API filtered by `git merge-base --is-ancestor <merge_sha> <tag>` and not an ancestor of the previous release tag; read each PR body for `Closes/Fixes/Resolves #N`; cross-check against issues whose `closed_at` falls in the window. An issue closed in the window but not linked by any PR is not listed unless the code at the tag proves it shipped.
- The window runs from the previous **release's** tag, not the previous tag: repos often carry tags with no release, and their changes belong to the next release.
- An issue closed a second or two after a tag commit belongs to the release whose tag commit merged its PR; go by commits, not timestamps.
- Repos without issues or PRs (direct commits) say `No tracked issues; changes were committed directly.` and cite short commit shas on entries.
- Changelog entries carry the issue numbers too; the changelog section has no separate closed list.

## Sparse is also wrong

Reader-first doesn't mean one line per feature. Each highlight answers: what it does, when it kicks in, how to turn it on (config key or route), and any limit or default worth knowing (sizes, intervals, what stays off). Two to four sentences. The Upgrade block gives the exact check and fix. Only internal-only changes are dropped.

## Gather

```bash
git log --first-parent --oneline vPREV..HEAD
git diff --stat vPREV..HEAD -- src/telemetry/ src/ui.js src/layout.js README.md package.json
```

The second command finds telemetry, control and script changes that commit subjects skip. For each candidate ask: what can the reader do now that they couldn't, or what behaves differently? No answer, drop it.

## Order and categories

Security, Breaking, Added, Changed, Deprecated, Removed, Fixed. Omit empty ones. Security and Breaking always lead.

- **Security:** state who was affected and whether action is needed.
- **Breaking:** old behaviour, new behaviour, who is affected, and the exact fix (a command or a config diff). "Update your integrations" is not a fix.
- **Fixed:** describe the symptom the reader saw, not the code fault ("`/v1/models` returned `null` with no models", not "guarded Preview bounds").
- **Deprecated:** name the version or date it goes.

## Entry rules

- One line in the changelog; one or two sentences for a release-body highlight.
- Lead with the effect, then the config key or route that turns it on.
- Quantify only with a measurement.
- Say when action is required; most entries need none, so the ones that do stand out.
- Active voice, no marketing.
- Group dependency bumps unless one carries a security or behaviour change.

## Conventions for this repo

- Australian English, no em-dashes, dates ISO in the changelog.
- Keep Keep-a-Changelog headings (`## [X.Y.Z] - YYYY-MM-DD`) so the file stays parseable.
- Release body: no hostnames, node names, LAN or tailnet IPs, or machine names; say "a node" or "the runner host". Build provenance (commit, sha256, build flags) goes in one short closing line, not the opener; keep a sha256 only when the old body or a recomputed asset hash backs it, never invent one.
- A CHANGELOG link points at the file at the tag (`src/tag/<tag>/CHANGELOG.md` on Gitea, `blob/<tag>/CHANGELOG.md` on GitHub); check it exists there first, else link the branch copy or omit it.
- First release of a project: `## Install` (real steps from the README) replaces `## Upgrade`, and there is no Diff link.
- The version choice is one line at most in the body; the number speaks for itself.
- Pre-1.0 projects say so in the changelog header; a breaking change bumps the minor.
- Rewriting a published release body or a released changelog section is a docs change: commit it with `docs(changelog): ...`; never move or re-create the tag.

## Before handing over

Read each entry against its diff, not its PR title. Check every breaking change has a fix line. Check no internal-only entry survived. Check every closed issue appears in the Closed section and next to its entry, and that the count matches the data. Grep the drafts for U+2014, fleet hostnames, IP prefixes and leftover placeholders (`<...-port>`, TODO, TBD); fill a placeholder from the repo's README or compose defaults rather than shipping it.

When the CHANGELOG and the code disagree, the body follows the code and the CHANGELOG line gets flagged for a fix.
