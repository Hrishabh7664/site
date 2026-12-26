# Tech debt tracker

| Date | Domain | Debt | Why deferred | Risk if unfixed | Trigger to fix |
| --- | --- | --- | --- | --- | --- |
| 2026-12-23 | Auth | Historical password accounts have access approval but no recorded mailbox ownership verification. | Preserving existing access during the email-verification migration. | Legacy access should be reviewed before strict student-only production use. | Before production admission policy is finalized. |
| 2026-12-26 | Results | Aggregate leaderboards and production result delivery failure testing remain open. | Phase 3 result pipeline stores per-match outcomes and retries failed submissions. | Rankings are unavailable until aggregation and failure tests are complete. | Before ranked play or tournament launch. |
| 2026-12-22 | Server boundaries | Room service accesses Redis directly; no provider seam. | Current service scope is small. | Tests and future storage changes couple to runtime clients. | When adding a second storage implementation or isolated service tests. |
| 2026-12-26 | Realtime game | Authenticated browser gameplay and sustained, real-network load tests remain open. | Short synthetic load tests passed at 40 players/room; [measured limits](phase3-load-report.md) informed the three-room local cap. | Performance and reconnect quality over full matches and real networks remain unproven. | Before public arcade launch. |
