# Local events and skill integration

The sidebar reads explicitly registered Teammode workspaces. It never reads private Codex chat storage and cannot send, stop, or wake an agent. Native Codex collaboration tools remain the transport. Message events are explicit mirrors recorded **after** a successful native delivery, so historical or omitted messages are not inferred.

The default registry is `CODEX_HOME/teammode-ui/workspaces.json`, or `~/.codex/teammode-ui/workspaces.json` if CODEX_HOME is unset. CLI commands accept `--registry ABS`; `TEAMMODE_UI_REGISTRY` is also honored by the CLI. Match the server's registry configuration. Paths must be absolute. Registration returns the canonical workspace path; use that returned path in subsequent commands. No workspace is registered automatically.

```powershell
node scripts/event.mjs register --workspace 'C:/path/to/workspace'
node scripts/event.mjs list
node scripts/event.mjs snapshot --workspace 'C:/path/to/workspace' --team team-12345678
node scripts/event.mjs record --workspace 'C:/path/to/workspace' --team team-12345678 --type message --from A --to leader --text 'Exact text of the successfully delivered message'
```

`--team` is the `.omo/teams/<session_id>` directory name, not the UUID in team.json. Senders and recipients use roster member IDs (A, B, C), with `leader` for the coordinator. `--to A,B` records one delivery to multiple actual recipients. Other event types: `assignment`, `progress`, `status`, `blocker`, `verification`. Optional flags: `--member-id`, `--status`. Status events report observations; changing upstream team state remains the upstream `team.mjs set-status` command's job.

For multiline text or shell-sensitive characters, write a UTF-8 JSON file in the task's scratch directory and use `record --input ABS_JSON`. Its shape matches the store recordEvent argument:

```json
{"workspace":"C:/path/to/workspace","teamId":"team-12345678","type":"message","from":"A","to":["leader"],"text":"Exact successfully delivered message"}
```

The CLI prints the committed record only after file sync and atomic rename. Each team stores numbered immutable JSON records under `.omo/teams/<session_id>/ui-events/`. Concurrent processes serialize through `.write.lock`; sequence numbers are unique and contiguous, and timestamps increase with commit order. Team lifecycle entries are exposed as `lifecycle`, never `message`. The existing team.json and guide.md remain unchanged. Event IDs are stable within a team; use workspace + team ID + event ID as a global identity.

Malformed committed events, sequence gaps, invalid participants, missing teams, traversal, hard links, and symlink/junction components are rejected. A failed team in `list` produces a visible warning while other teams remain available. Snapshot failures throw explicit errors. An unfinished `.tmp` file is ignored with a warning. Do not rename it into the log without inspecting it. A crashed writer can leave `.write.lock`; after the 10-second timeout, the error identifies the lock. Inspect its `owner.json` and verify that process has stopped before removing that task's lock. Never remove a live writer's lock. This is a cooperative local store: it checks path components repeatedly but cannot protect against a privileged adversary concurrently replacing directories between OS calls.

## Reversible skill integration

This installer is separate from plugin installation. It edits only the selected skill's `SKILL.md` and `scripts/team-guide.mjs`, adding coordinator instructions and generated member bootstrap instructions with absolute CLI/registry paths. Generated commands use PowerShell single-quoted arguments, doubling embedded apostrophes. Registration passes only the explicit workspace; all message fields go into a UTF-8 JSON payload written with a file-writing tool and passed via `--input`. This preserves dollar signs, backticks, quotes, newlines and free-form member IDs without shell interpolation. It does not hook or pretend to intercept native transport. New member bootstraps carry the instructions; already-running members must be told about event mirroring by the coordinator.

After successful team initialization or resumption and registration of its current workspace, the coordinator explicitly binds that team to the current leader conversation, then discovers the session's native `teammode_open` plugin tool and uses its live scoped schema (`conversationId`, `workspace`, `teamId`). Never call a stale unscoped `{}` entrypoint. The user does not need a separate request for the initial authorized sidebar startup. This is an agent instruction in the installed skill, not an OS background service. Only the coordinator attempts startup; members do not open panels. An already-open panel for the same team or a user-closed panel is not repeatedly reopened. A regenerated team keeps the same conversationId and persists its new binding even while the panel is closed; follow the installed coordinator rules for an authorized opening request.

记录归档不关闭native代理，也不刷新上下文；事件镜像与宿主运行状态分开。阶段换代、同会话历史保留及当前工具能力见[代理生命周期](agent-lifecycle.md)。

If the native tool is missing, the coordinator explains once that refreshing or restarting Codex may be needed to load the installed plugin and continues the team's work. Failures are reported once without repeated polling or retries. Shell/direct MCP calls cannot substitute for the host UI action; an opening request alone must not be described as verified display.

```powershell
node scripts/integrate-skill.mjs apply --skill-root 'C:/Users/you/.codex/skills/teammode'
node scripts/integrate-skill.mjs status --skill-root 'C:/Users/you/.codex/skills/teammode'
node scripts/integrate-skill.mjs restore --skill-root 'C:/Users/you/.codex/skills/teammode'
```

`apply` is idempotent for the same absolute CLI and registry. Reapplying this version over the earlier mirror-only integration upgrades its coordinator instructions while preserving the original pre-install backups and their hashes. The manifest records hashes of the new installed files, so `restore` still restores the original files after an upgrade. Optional `--cli ABS --registry ABS` fixes a deployed location. Keep that installation directory available. Original files and SHA-256 hashes are preserved in `.teammode-ui-backup`; restore checks current and backup hashes before changing anything and refuses to overwrite subsequent user edits. Backups remain after restoration. Review the files before applying to a real skill installation. No global installation is changed by tests.
