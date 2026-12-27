# Guild Master administration

The administrator is a separate account at `guild3935@gmail.com`. Student registration and login still require a configured college email. The database permits only one `super_admin`, tied to the designated email, and prevents deleting, demoting, banning or suspending that account. Admin APIs must check both the current session and this database identity.

## First-time bootstrap

Put a unique password of at least 16 characters in the ignored local `.env.admin` file as `ADMIN_BOOTSTRAP_PASSWORD=...`. Keep existing SMTP configuration in the ignored `.env` file. Run `docker compose --env-file .env --env-file .env.admin run --rm admin-bootstrap`. The one-shot tool hashes the password with Argon2id, creates an unverified private account, and sends a five-minute verification code to the designated mailbox. It never prints the password or code. Enter the code through `POST /api/admin/auth/verify-email` or the administrator login screen after it is available. Re-running bootstrap does not replace an already verified account or password.

Admin login uses `POST /api/admin/auth/login` with email and password, then `POST /api/admin/auth/confirm` with the email code. Codes are HMAC-hashed in PostgreSQL, expire after five minutes, have a 60-second resend cooldown and at most five attempts. Login and confirmation have per-IP limits. The existing short access token, revocable session row, and HTTP-only refresh cookie are reused. An unverified admin cannot sign in.

The portal's current implementation status and route contract will be updated as management milestones land. Never commit `.env` or `.env.admin`.
