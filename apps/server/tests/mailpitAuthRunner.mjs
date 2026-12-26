import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { spawn } from 'node:child_process';
import { authRoutes, session } from '../dist/auth.js';
import { jwtSecret } from '../dist/config.js';
import { pool, redis } from '../dist/db/clients.js';
import { profileRoutes } from '../dist/profile.js';
import { socialGraphRoutes } from '../dist/socialGraph.js';

if (process.env.EMAIL_PROVIDER !== 'mailpit') throw new Error('Auth regression runner requires EMAIL_PROVIDER=mailpit');
const app = Fastify();
await app.register(cookie);
await app.register(jwt, { secret: jwtSecret, sign: { expiresIn: '15m' } });
authRoutes(app);
profileRoutes(app);
socialGraphRoutes(app);
app.get('/api/me', async (request, reply) => (await session(app, request)) ?? reply.code(401).send({ error: { code: 'UNAUTHORIZED' } }));

try {
  await app.listen({ port: 3001, host: '127.0.0.1' });
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--test', ...(process.argv.slice(2).length ? process.argv.slice(2) : ['tests/auth.integration.test.mjs'])], {
      stdio: 'inherit',
      env: { ...process.env, TEST_API_BASE: 'http://127.0.0.1:3001' }
    });
    child.once('error', reject);
    child.once('exit', exitCode => resolve(exitCode ?? 1));
  });
  process.exitCode = code;
} finally {
  await app.close();
  await pool.end();
  redis.disconnect();
}
