# 023 — block an account that hit its limit, and route around it

After this task, when a headless run on a Claude account dies because the account hit its limit, dandelion remembers it and stops routing there until the limit resets. A caller that just calls dandelion again lands on another account, or gets `none`.

Why: on 2026-11-17 an agent runner kept launching agents with `dandelion run --headless --prompt-file … --cwd … --timeout …` and no `--seat`, so dandelion picked the account. `claude-work`'s weekly window showed 2% left and reset at 17:00, so the evaporation rule kept choosing it (`evaporation: claude-work weekly 2% left resets 17:00 before midnight`). But the account had already hit its individual spend limit, which the usage probe cannot see. Every run went there, died mid-run with Claude Code's own error, dandelion exited 1, and calling it again picked `claude-work` again, until 17:00.

Claude Code's `--output-format json` result for such a run is one line on stdout holding `"type":"result"`, `"is_error":true`, `"terminal_reason":"api_error"` and

```
"result":"You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your weekly limit resets 5pm (Europe/London)"
```

An earlier one ended `· your 5-hour limit resets 6:20pm (Europe/London)`.

## Detect

`run --headless` passes the child's stdout and stderr through to dandelion's own, byte for byte, and keeps the tail of each. When the child exits non-zero on `claude`, `claude-work` or the anonymized historical alias `claude-team`, dandelion reads the final line of its stdout (then of its stderr) as Claude Code's JSON result. It is a limit hit when that object has `"type": "result"`, `"is_error": true` and a `result` whose first clause reads "You've hit your … limit". Anything else is not: a line merely containing those words, a result with `is_error` false, exit 0, a timeout, or another account. An agent can write that sentence in its own work, so the final result object is the only anchor. Other CLIs come in a later slice; the recogniser is kept per CLI so adding one is one entry.

## Remember

The account is blocked until the reset the message names: the next time that wall-clock time occurs in the named zone, so `5pm (Europe/London)` on 2026-11-17 at 14:05 London time is `2026-11-17T17:00:00.000Z`, and `6:20pm (Europe/London)` at 19:00 is the next day's 18:20. With no zone in brackets the local zone is used. When no time can be read, or the zone is unknown, it is blocked for one hour from when the run ended.

Blocks live in `blocked.json` beside the eligibility state file, as `{ "claude-work": "2026-11-17T17:00:00.000Z" }`. Several dandelion processes write at once, so each write re-reads the file, drops expired blocks, keeps the later time for an account already blocked, and replaces the file atomically, as `history.json` does. A missing or corrupt file blocks nothing, a block whose time has passed is ignored, and a failed write does not change the exit code.

## Exit

The run exits 75 and prints `dandelion: <account> hit its limit; not routed until <ISO time>` on stderr after the child's own output. dandelion does not retry; the caller decides.

## Route around it

`route`, `route --high`, `run`, `run --headless`, `seats` and the live dashboard's two route boxes skip a blocked account until its time passes, before evaporation, headroom and the `--high` chain, as they skip a `limited` one. `--json`, `--line` and `--waybar` follow, since their route is documented as exactly what `route` prints.

- `route --why` lists it first on its skipped line: `blocked: claude-work (hit its limit, back 17:00)`, the time in local time. `route --high --why` lists blocked chain accounts after the skipped ranks, in the same form. An account with routing off is listed as ineligible, not blocked.
- `seats` skips it with reason `blocked`, after `excluded` and `ineligible`, text `hit its limit` and `backAt` the block's time, so `--why` prints `# skip claude: hit its limit, back Tue 17:00`.
- `run --headless --seat "<line> claude-work"` on a blocked account exits 75 with the same stderr line and launches nothing. Usage errors, the routes file, the prompt file, `--cwd`, the account, the line and the template are still checked first.

## Must not change

- routes.json's format, every existing exit code and the signal forwarding of `run --headless`, the bytes the child writes, and every existing `--json` field.
- With no `blocked.json`, every command prints exactly what it printed before.
- Out of scope: other CLIs' limit messages, reset messages that name a date, a dashboard panel marker for a blocked account, and lifting a block early other than by editing or deleting `blocked.json`.
