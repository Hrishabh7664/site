# Guild production operations

## Deployment configuration

`compose.production.yml` builds an unprivileged Nginx gateway and static frontend, one Fastify API process, two authoritative game-server instances and a one-shot migration job. PostgreSQL and Redis are external. App containers have read-only root filesystems, writable temporary directories and service-level CPU and memory limits. The API and migration images share the same code. The API alone mounts a writable media volume when using local storage. Set `MEDIA_STORAGE_PROVIDER=gcs` and use a private bucket with workload credentials for deployments that need shared durable object storage.

Copy the relevant variables in `.env.example` into an ignored `.env.production` or inject them via a managed secret mechanism. Use a canonical HTTPS `PUBLIC_URL` and distinct randomly generated secrets for JWTs, authentication challenges and trusted game operations. Set `DATABASE_URL` to a private verified PostgreSQL connection, `MIGRATION_DATABASE_URL` to its migration role, and `REDIS_URL` to an authenticated encrypted Redis connection reachable from the Docker host. Configure authenticated SMTP with TLS and an authorized sender. The bootstrap job can be run with `docker compose --env-file .env.production -f compose.production.yml run --rm -e ADMIN_BOOTSTRAP_PASSWORD admin-bootstrap` after loading the password into the operator's environment.

The gateway binds to the host loopback interface. Run an HTTPS edge on the same host and configure WebSocket upgrades and timeouts for the two indexed room-owner paths. Set HSTS at that edge. The Fastify API trusts one forwarding hop and the gateway replaces incoming forwarded client addresses. With a separate TLS proxy in front of Nginx, authenticate that proxy and explicitly configure Nginx real-IP handling for its exact source addresses before enabling IP-based registration quotas for a campus. Check that browser traffic and IP-based limits work through the actual edge. Plan independent API scaling separately because lobby Socket.IO subscriptions and some presence state are held in the API process.

Build and start the configuration with `docker compose --env-file .env.production -f compose.production.yml up -d --build --wait`. For a new installation, first run the locally isolated `node scripts/smoke-production.mjs` drill. In a real release, verify prefix routing, live SMTP inbox delivery, private media reads/deletion and database access from the target network.

## Jobs and data handling

Media deletion is queued in the application transaction. Workers inside the API claim batches with PostgreSQL row locking, retry after backoff and reclaim jobs after a process stops mid-run. Object deletion treats missing keys as success. Expired student session rows become eligible for deletion 30 days after expiry, in batches of up to 1,000 each hour. Match results use the game server's Redis retry queue and idempotent PostgreSQL writes. Tournament advancement runs in its existing result transaction. During an OTP flow Guild waits for SMTP acceptance to report delivery failure immediately. Notification and achievement processing remain in their existing workflows until a measured or operational need warrants a separate worker.

Students can download their own profile, academic status and consent, authored posts/comments and sent message text under **My profile**. Content exports are paginated in 100-item parts. The export excludes other participants' messages, attachment bytes, staff evidence references, credentials, session material and moderator records. Anonymous content remains linked to its author for this self-service view and for explicitly authorized audited moderation. Instruct students to store their downloaded copies privately. See the [Guild Master deletion policy](guild-deletion-policy.md) for shared conversations, audit records and ban retention. Before deployment, the college must approve a retention schedule for backups, audit records, messages, academic evidence and bans, and designate staff for access and deletion requests.

## Backup and restore

Use provider point-in-time recovery and encrypted backups on the deployment network. An additional portable PostgreSQL backup can be made from an authorized backup host using a PostgreSQL client at least as recent as the database major version.

```sh
pg_dump --dbname=service=guild_backup --format=custom --file=backups/guild.dump
pg_restore --list backups/guild.dump
pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname=service=guild_restore backups/guild.dump
```

Define `guild_backup` and `guild_restore` in the PostgreSQL client service file and supply passwords through the operator's secret tooling. Write backups to a restricted encrypted destination. The restore target must be a newly provisioned database accessible only to the restore operator. Restore the corresponding object snapshot into an isolated media location, verify row counts and migration journal, and test the application against the recovery copy before a cutover. Coordinate database and media capture with writes paused or provider snapshots aligned to a known recovery time. Keep the authentication challenge secret available securely across recovery so existing ban fingerprints still match. The local automated drill exercises a PostgreSQL backup, fresh restore, migration reapplication and a data sentinel. Measure managed recovery time and verify bucket restoration in an authorized deployment drill.

## Logs and metrics

The API emits structured route-template logs with generated request IDs, response status and timing. Nginx logs method, status and timing without query strings. The public API has `/api/health/live` and `/api/health`. Readiness checks PostgreSQL and Redis. Send `X-Game-Internal-Secret` from a private collector to the API's `/api/internal/metrics` and each game instance's `/metrics`. Never put that header on public traffic. Collect request counts, duration totals, slow-request counters, socket count, pool occupancy, event-loop lag, media queue oldest age, room counts, active players, tick timings and missed ticks.

On Google Cloud, route container stdout/stderr to Cloud Logging with the platform integration or Ops Agent on Compute Engine. Adapt the private JSON metrics to OpenTelemetry or Prometheus format before collection. Use approved service identities with minimal logging and monitoring permissions. Keep game-server labels coarse and drop per-match identifiers at export. Alert on elevated API errors, stale media jobs, database pool waits, unavailable instances and sustained missed ticks. This configuration requires verification in the target cloud environment. [Ops Agent configuration](https://docs.cloud.google.com/monitoring/agent/ops-agent/configuration) · [Prometheus metrics collection](https://docs.cloud.google.com/monitoring/agent/ops-agent/prometheus)
