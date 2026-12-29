#!/usr/bin/env bash
# Manages one cmux pane per subagent inside the Orchestrator workspace.
# Usage: pane.sh <open|close|slots|list> <run-id> [slot]
set -euo pipefail

CMUX="${CMUX_BIN:-/home/jonev/.cmux/bin/cmux}"
ORCH_WORKSPACE="${ORCH_WORKSPACE:-Orchestrator}"
MAX_SLOTS="${MAX_SLOTS:-9}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

die() { printf 'pane.sh: %s\n' "$1" >&2; exit "${2:-1}"; }

[ -x "$CMUX" ] || die "cmux not found at $CMUX; set CMUX_BIN" 2

json_field() {
  python3 -c '
import json,sys
key, want = sys.argv[1], sys.argv[2]
data = json.load(sys.stdin)
for item in data:
    if item.get(key) == want:
        print(json.dumps(item)); break
' "$1" "$2"
}

resolve_pane() {
  local ws_id screen pane
  ws_id="$("$CMUX" workspace list --json | json_field name "$ORCH_WORKSPACE" \
    | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')" \
    || die "workspace '$ORCH_WORKSPACE' not found" 4
  screen="$("$CMUX" screen list --json \
    | python3 -c '
import json,sys
ws = sys.argv[1]
for s in json.load(sys.stdin):
    if s.get("workspace_id") == ws:
        print(json.dumps(s)); break
' "$ws_id")" || die "no screen in workspace '$ORCH_WORKSPACE'" 4
  pane="$(printf '%s' "$screen" | python3 -c 'import json,sys; print(json.load(sys.stdin)["layout"]["active_pane_id"])')"
  printf '%s' "$pane"
}

run_dir() { printf '%s/.agents/runs/%s' "$ROOT" "$1"; }

slot_count() {
  local f
  f="$(run_dir "$1")/panes.tsv"
  [ -f "$f" ] || { printf '0'; return; }
  wc -l < "$f" | tr -d ' '
}

cmd_open() {
  local run_id="$1" slot="$2" dir log pane new_pane count
  [ -n "$slot" ] || die "open needs a slot name, e.g. spec-1" 64
  dir="$(run_dir "$run_id")"
  mkdir -p "$dir"
  log="$dir/$slot.log"
  touch "$log"

  count="$(slot_count "$run_id")"
  if [ "$count" -ge "$MAX_SLOTS" ]; then
    die "slot cap reached ($count/$MAX_SLOTS); close a pane before opening $slot" 3
  fi

  pane="$(resolve_pane)"
  new_pane="$("$CMUX" pane "$pane" split --right --cwd "$ROOT" --json \
    | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["value"]["pane_id"])')" \
    || die "pane split failed" 5

  "$CMUX" pane "$new_pane" run --on-exit keep -- tail -n +1 -f "$log" >/dev/null \
    || die "could not start tail in $new_pane" 5

  printf '%s\t%s\t%s\n' "$slot" "$new_pane" "$log" >> "$dir/panes.tsv"
  printf 'opened %s pane=%s log=%s (%s/%s slots)\n' "$slot" "$new_pane" "$log" "$((count + 1))" "$MAX_SLOTS"
}

cmd_close() {
  local run_id="$1" slot="$2" dir f pane
  dir="$(run_dir "$run_id")"
  f="$dir/panes.tsv"
  [ -f "$f" ] || die "no panes recorded for $run_id" 4
  pane="$(awk -F'\t' -v s="$slot" '$1==s {print $2}' "$f" | tail -1)"
  [ -n "$pane" ] || die "no open pane for slot $slot" 4
  "$CMUX" pane "$pane" close >/dev/null 2>&1 || printf 'pane.sh: pane %s already gone\n' "$pane" >&2
  awk -F'\t' -v s="$slot" '$1!=s' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
  printf 'closed %s pane=%s (%s/%s slots)\n' "$slot" "$pane" "$(slot_count "$run_id")" "$MAX_SLOTS"
}

cmd_slots() { printf '%s\n' "$(slot_count "$1")"; }
cmd_list() {
  local f
  f="$(run_dir "$1")/panes.tsv"
  [ -f "$f" ] && cat "$f" || printf 'no panes for %s\n' "$1"
}

[ $# -ge 2 ] || die "usage: pane.sh <open|close|slots|list> <run-id> [slot]" 64
action="$1"; shift
case "$action" in
  open)  cmd_open "$@" ;;
  close) cmd_close "$@" ;;
  slots) cmd_slots "$@" ;;
  list)  cmd_list "$@" ;;
  *) die "unknown action '$action'" 64 ;;
esac
