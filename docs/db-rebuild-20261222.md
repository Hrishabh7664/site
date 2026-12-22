# Local database reconciliation — 2026-12-22

The local Compose database was rebuilt from the repository's current base schema and two Drizzle migrations. This record describes the one-time operation; it is not a migration for other environments.

## Backup and restore proof

- Full custom-format dump: `backups/campus-pre-rebuild-20261222-234318.dump` (gitignored, 74,985 bytes).
- SHA-256: `470d8f01699f5462f19eb08dfc1c87791c223df190b37ca054fcb7dd6c97aef7`.
- Restored into temporary `restore_test`: 28 public tables, 15 users, 6 users with a password hash. The temporary database was then dropped.
- Six-account transfer file: `backups/password-accounts-20261222-234318.csv` (gitignored, header plus six rows). It contains password hashes and must be kept private.

## `users` column mapping

Source columns: `id`, `email`, `username`, `visible_name`, `first_name`, `last_name`, `branch_code`, `branch_name`, `admission_year`, `year_number`, `year_label`, `password_hash`, `email_verified`, `otp_secret`, `otp_expires_at`, `role`, `bio`, `profile_picture_url`, `gaming_avatar_url`, `use_gaming_avatar`, `academic_score`, `community_score`, `gaming_score`, `privacy`, `division`, `flair`, `created_at`, `updated_at`, `name`, `branch`, `avatar_url`.

Fresh target columns: `id`, `username`, `visible_name`, `avatar_url`, `flair`, `created_at`, `email`, `password_hash`, `name`, `first_name`, `last_name`, `branch`, `admission_year`.

| Mapping | Columns |
| --- | --- |
| Copied by identical name | `id`, `username`, `visible_name`, `avatar_url`, `flair`, `created_at`, `email`, `password_hash`, `name`, `first_name`, `last_name`, `branch`, `admission_year` |
| Source-only; retained in full backup but absent from fresh schema | `branch_code`, `branch_name`, `year_number`, `year_label`, `email_verified`, `otp_secret`, `otp_expires_at`, `role`, `bio`, `profile_picture_url`, `gaming_avatar_url`, `use_gaming_avatar`, `academic_score`, `community_score`, `gaming_score`, `privacy`, `division`, `updated_at` |
| Target-only; schema defaults | None |

The six password accounts had non-null email, password hash, name, visible name, branch, admission year, and avatar URL. The nine passwordless accounts, 18 old sessions, and all orphan tables remain only in the full backup.

## Commands and result

After verifying the full dump restored successfully, the API was stopped with `docker compose stop server`. On `campus_arcade`, the approved SQL was run: `DROP SCHEMA public CASCADE; DROP SCHEMA drizzle CASCADE; CREATE SCHEMA public;`. The base schema was reapplied from `/docker-entrypoint-initdb.d/001-schema.sql`, followed by `docker compose run --rm --no-deps migrate` using the current migration image. The six rows were copied from the transfer file into `users` in one `BEGIN`/`COMMIT` transaction. `docker compose up -d server` restarted the API. No Docker volume or Redis data was removed.

After restore: `public` contains exactly `users` and `user_sessions`; `drizzle.__drizzle_migrations` contains two rows. `users` contains six complete password accounts and `user_sessions` contains zero rows. One email and visible name were checked against the transfer file.
