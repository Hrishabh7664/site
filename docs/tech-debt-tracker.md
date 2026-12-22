# Tech debt tracker

| Date | Domain | Debt | Why deferred | Risk if unfixed | Trigger to fix |
| --- | --- | --- | --- | --- | --- |
| 2026-12-22 | Auth | Development username login is the only implemented auth route. | Current checkout is an arcade MVP. | No student identity verification or production account lifecycle. | Before student-only production use. |
| 2026-12-22 | Results | `/api/session/result` returns 501; no result persistence. | Results are outside the lobby MVP. | Scores and rankings cannot be trusted or stored. | Before ranked play or leaderboard launch. |
| 2026-12-22 | Server boundaries | Room service accesses Redis directly; no provider seam. | Current service scope is small. | Tests and future storage changes couple to runtime clients. | When adding a second storage implementation or isolated service tests. |
| 2026-12-22 | Realtime game | Slither simulation is host-authoritative in the browser. | Matches the current peer handoff design. | A malicious host can manipulate match state. | Before ranked competition or prize-bearing play. |
