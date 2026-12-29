# Subagents

Six subagent definitions the `task` tool can call by name. The CLI loads every `.md` in
`.agents/agents/` at startup, so a new file there becomes a valid `subagent_type` with no
other wiring.

| Agent | Role | Writes |
| --- | --- | --- |
| `orchestrator` | Runs the loop, orders tasks, enforces the 9-slot cap | `.agents/runs/**` |
| `planner` | Request to `PLAN.md` and `TASKS.md` | `PLAN.md`, `TASKS.md` |
| `spec` | One task to an implementable spec | `.agents/specs/<task-id>.md` |
| `tdd` | Spec to code, test-first | product code and tests |
| `testing` | Runs unit, integration, E2E and performance suites | test reports |
| `review` | Adversarial defect hunt, read-only | report only |

## Frontmatter

```yaml
---
name: lowercase-hyphens        # must not collide with a builtin: explore, plan, general, product-guide
description: when to use it    # this is what the orchestrator routes on
tools:                         # optional allowlist, YAML block list only
  - bash
  - file_read
disallowedTools:               # optional denylist, same form
  - file_write
---
```

The body is the agent's instructions. Keep it under 64 KB. A file with no valid frontmatter
is skipped with a reason rather than loaded, so keep non-agent docs out of that folder.

Two parser rules that cost a debugging pass each:

- `tools` must be a YAML block list. `tools: bash, file_read` is rejected as
  "its tool list is not a list".
- The allowlist vocabulary is smaller than the live toolset. `bash`, `file_read`,
  `file_write`, `file_str_replace`, `grep` and `glob` are accepted. `task`, `task_followup`,
  `todo_write`, `batch_file_read` and `stop` are rejected as unknown. That is why
  `orchestrator` carries no allowlist: it needs `task` and cannot name it.

A skipped definition logs its reason. To see them:

```bash
abacusai -p --debug "hi" 2>&1 | grep -oE '/home/jonev/\.abacusai/logs/[^ ]+\.log'
grep -i skipped <that log>
```

Keep non-agent docs out of `.agents/agents/`: a `.md` there with no valid frontmatter is
skipped with a warning on every startup.

## Flow

```
user -> steering agent -> orchestrator (returns a dispatch plan)
                            |- planner  -> PLAN.md, TASKS.md
                            |- spec     -> .agents/specs/T1.md
                            |- tdd      -> code + tests
                            |- testing  -> pass/fail per criterion
                            '- review   -> findings by severity
                                 |
                                 '- blocking findings -> new tdd -> testing + review -> ...
```

A subagent has no `task` tool, so nothing nests. The orchestrator returns an ordered
dispatch plan and the steering agent makes each `task` call. The loop repeats per task until
`testing` and `review` both come back clean, then the task is marked `done` in `TASKS.md` and
the next ready task is dispatched.

## Panes

```bash
bash scripts/agents/pane.sh open  <run-id> <slot>   # split a pane, tail that slot's log
bash scripts/agents/pane.sh slots <run-id>          # current count
bash scripts/agents/pane.sh close <run-id> <slot>   # close one
bash scripts/agents/pane.sh list  <run-id>          # slot, pane id, log path
```

The cap is 9 and `open` refuses to create a tenth. Panes are created in the Orchestrator
workspace, resolved by name, so the workspace id is not hardcoded.

## Run layout

```
.agents/runs/<run-id>/
  run.md        confirmed request
  panes.tsv     slot, pane id, log path
  spec-1.log    one log per slot
.agents/specs/T1.md
```
