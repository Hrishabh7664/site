# Guild Master administration

The administrator is a separate account at `guild3935@gmail.com`. Student registration and login still require a configured college email. The database permits only one `super_admin`, tied to the designated email, and prevents deleting, demoting, banning or suspending that account. Admin APIs must check both the current session and this database identity.

## First-time bootstrap

Put a unique password of at least 16 characters in the ignored local `.env.admin` file as `ADMIN_BOOTSTRAP_PASSWORD=...`. Keep existing SMTP configuration in the ignored `.env` file. Run `docker compose --env-file .env --env-file .env.admin run --rm admin-bootstrap`. The one-shot tool hashes the password with Argon2id, creates an unverified private account, and sends a five-minute verification code to the designated mailbox. It never prints the password or code. Enter the code through `POST /api/admin/auth/verify-email` or the administrator login screen. If the code expires, the screen can resend it after the bootstrap password is entered; the resend endpoint checks that password and enforces the cooldown. Re-running bootstrap does not replace an already verified account or password.

Admin login uses `POST /api/admin/auth/login` with email and password, then `POST /api/admin/auth/confirm` with the email code. Codes are HMAC-hashed in PostgreSQL, expire after five minutes, have a 60-second resend cooldown and at most five attempts. Login and confirmation have per-IP limits. The existing short access token, revocable session row, and HTTP-only refresh cookie are reused. An unverified admin cannot sign in.

After mailbox verification, the account owner can choose a lasting password from `/admin/login` using **Set or reset password**. The backend sends a separate recovery code to the designated mailbox, requires that code plus a new password of at least 16 characters, hashes it with Argon2id, revokes existing sessions and audits the change. The bootstrap password in `.env.admin` is only needed until the owner has set a new password.

## Portal and API

Open `/admin/login` for password plus emailed sign-in code, then `/admin` for the dashboard. The portal uses the existing revocable session and never accepts a student session for administration. Every `/api/admin/*` management route checks the designated verified account in PostgreSQL. A reason is required for every mutation; destructive actions require a typed confirmation. Audit records persist in `admin_audit`.

The overview reports student, content, presence and report counts and database/Redis/API/web/gateway/game-server health. The latter three probes use backend-only `ADMIN_*_HEALTH_URL` values configured for Compose and can be overridden in another deployment. Management sections provide report decisions, scoped message report excerpts, reasoned anonymous author disclosure, student restrictions/roles/flairs/session revocation, game availability, waiting-room closure, match leaderboard exclusion, community editing/moderators/eligibility/pins, tournament scheduling and enrollment, platform settings, and audit history. Reports on feed, forums, confessions and College Corner use the shared `post_reports` table. Reported private messages expose only the reported message excerpt; the portal cannot browse arbitrary conversations. The sole Guild Master account and its flair are protected by database constraints and a trigger.

Platform settings are stored in `platform_settings`. The backend checks maintenance, registration, messaging, uploads, post creation, anonymous posting, content size, community creation, auth rate multiplier and game availability. Competitive game modes require both global and per-game switches. The tournament control currently schedules, opens and cancels enrollment; brackets and automated progression are not implemented.

The bootstrap and positive administrator workflow require the account owner to enter the emailed verification code. Until then, the negative authorization tests and browser fixture tests verify access restrictions and interface behavior, but cannot establish a real administrator session. Never commit `.env` or `.env.admin`.
