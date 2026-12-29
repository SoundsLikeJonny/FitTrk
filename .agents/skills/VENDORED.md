# Vendored skills

Both skills are copied verbatim from upstream. Do not edit them here: a local change makes the
next update a merge instead of a copy. Record a needed change as an issue against the upstream
repository.

Vendoring is deliberate. An agent must be able to read a skill with no network, so a skill is
never fetched at runtime.

## asd-ste100

- Source: https://github.com/nuelcyoung/asd-ste100
- Version: 0.5.0
- Licence: MIT. `LICENSE` is kept beside `SKILL.md` because MIT requires the notice.
- Files: `SKILL.md` and the seven files under `references/`.
- Copied: 2026-12-29.

## i-have-adhd

- Source: https://github.com/ayghri/i-have-adhd
- Path upstream: `skills/i-have-adhd/SKILL.md`
- Licence: MIT, declared in the frontmatter `license` field.
- Files: `SKILL.md`.
- Copied: 2026-12-29.

`i-have-adhd` sets `disable-model-invocation: true`, so the model cannot invoke it as a skill. The
agents read the file by path instead, which works regardless of that flag. The flag is left as
upstream wrote it.

## Not imported

`ucs-conformance` from the same source repository is not vendored here. It documents the
`fixtures/golden/predictions.jsonl` corpus and the pinned `ttucs` reference for Universal Category
System audio filenames. FitTrk has no UCS taxonomy, no `ttucs` dependency and no golden corpus, so
the skill would describe files that do not exist in this repository.

## Updating

Replace the file with the upstream copy and update the version and date above. Do not reformat,
and do not translate the text into Simplified Technical English: the skill defines the standard, so
it is the one document that must stay as its author wrote it.
