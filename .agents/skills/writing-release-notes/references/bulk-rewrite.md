# Rewriting published releases

Use when the owner asks for release notes that are already published to be rewritten.

1. **List both places.** Gitea: `GET /api/v1/repos/kevyn/drill-rig-model-fable/releases`. GitHub: `gh api repos/AtticusG3/drill-rig-model-fable/releases`. The branch sync does not copy releases. Report tags with no release, and don't create releases for them unless asked.
2. **Back up first.** Save every current body with its id, tag and name outside the repo. That file is the rollback.
3. **Draft from the code.** Work from a fresh clone, one file per release, following the main skill page. Keep a list of doubts.
4. **Review.** Read each draft against its diff. Search for em dashes, private hostnames, internal addresses and leftover placeholders. Get the owner's OK before publishing.
5. **Check nothing moved.** Fetch each live body again and compare it with the backup. Skip and report any release edited since.
6. **Publish the body only.** `PATCH /repos/{owner}/{repo}/releases/{id}` on Gitea, `gh release edit <tag> --notes-file <file>` on GitHub. Never move a tag, re-create a release, or change titles or files.
7. **Fix the GitHub copy.** Point links at GitHub, and add a line saying issue and PR numbers refer to the Gitea repo. GitHub would otherwise link `#N` to unrelated issues.
8. **Read it back.** Confirm each body, and that each tag still points at the same commit.
