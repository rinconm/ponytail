# This fork

Upstream keeps the live ponytail mode per project folder, so Claude Code sessions
started in one folder share it. This fork keeps it per session id
(`ponytail-modes/session-<id>`): band, compaction, resume and subagents follow the
session that set the mode. Without a session id the upstream behaviour applies.

`fork/BASE` names the upstream release the default branch `session-mode` is based on.
`fork/gate.sh` must exit 0 before anything is pushed to that branch.
