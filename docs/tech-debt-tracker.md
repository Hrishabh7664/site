# Tech debt tracker

| Date | Domain | Debt | Why deferred | Risk if unfixed | Trigger to fix |
| --- | --- | --- | --- | --- | --- |
| 2026-12-23 | Auth | Historical password accounts have access approval but no recorded mailbox ownership verification. | Preserving existing access during the email-verification migration. | Legacy access should be reviewed before strict student-only production use. | Before production admission policy is finalized. |
| 2026-12-22 | Results | `/api/session/result` returns 501; no result persistence. | Results are outside the lobby MVP. | Scores and rankings cannot be trusted or stored. | Before ranked play or leaderboard launch. |
| 2026-12-22 | Server boundaries | Room service accesses Redis directly; no provider seam. | Current service scope is small. | Tests and future storage changes couple to runtime clients. | When adding a second storage implementation or isolated service tests. |
| 2026-12-22 | Realtime game | Slither simulation is host-authoritative in the browser. | Matches the current peer handoff design. | A malicious host can manipulate match state. | Before ranked competition or prize-bearing play. |
