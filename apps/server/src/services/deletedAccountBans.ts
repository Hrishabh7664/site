import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import { challengeSecret, jwtSecret } from '../config.js';

export function bannedEmailDigest(email: string) {
  return createHmac('sha256', challengeSecret || jwtSecret)
    .update('guild:deleted-account-ban:')
    .update(email.toLowerCase())
    .digest('hex');
}

export async function lockRegistrationEmail(client: PoolClient, email: string) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`guild:registration:${email.toLowerCase()}`]);
}
