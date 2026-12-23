## Docs checklist

<!-- From kevyn-docs-standard. Tick what applies; explain anything left unticked. -->

- [ ] Docs updated for every behaviour, config, CLI, API, deploy or UI change, or: **no docs impact** because ...
- [ ] Commands and examples in changed pages were run and work
- [ ] `Last reviewed` updated on touched pages
- [ ] CHANGELOG `Unreleased` updated (if users or operators will notice)
- [ ] New pages linked from `docs/README.md` (and wiki `_Sidebar`), with breadcrumbs, See also, Linked from
- [ ] Flowchart for any new or changed process; tables for comparisons; emoji + word for status
- [ ] Australian spelling, no em dashes, no hype (docs lint clean)
- [ ] Safety notices use DANGER / WARNING / CAUTION / NOTICE format, placed before the step
- [ ] No secrets, internal IPs, hostnames, ports or real rig, well or client data in public or mirrored content
- [ ] `python3 scripts/docs_lint.py . --fix-backlinks` passes
