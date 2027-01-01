import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const secret = () => randomBytes(32).toString('hex');
const project = 'guild-prod-smoke-' + randomBytes(8).toString('hex');
const pgPassword = secret();
const env = {
  ...process.env,
  GUILD_SMOKE_PG_PASSWORD: pgPassword,
  DATABASE_URL: `postgres://guild_test:${pgPassword}@postgres:5432/guild_test`,
  MIGRATION_DATABASE_URL: `postgres://guild_test:${pgPassword}@postgres:5432/guild_test`,
  REDIS_URL: 'redis://redis:6379',
  PUBLIC_URL: 'https://guild.example.test',
  COLLEGE_EMAIL_DOMAINS: 'guild.example.test',
  JWT_SECRET: secret(),
  AUTH_CHALLENGE_SECRET: secret(),
  GAME_INTERNAL_SECRET: secret(),
  SMTP_HOST: 'smtp.example.test',
  SMTP_USER: 'guild@example.test',
  SMTP_PASS: secret(),
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  SMTP_FROM: 'Guild <guild@example.test>',
  MEDIA_STORAGE_PROVIDER: 'local',
  GCS_BUCKET: '',
};
const compose = (args, capture = false) => execFileSync('docker', [
  'compose', '--env-file', '.env.example', '-p', project, '-f', 'compose.production.yml',
  '-f', 'infra/compose.production-test.yml', ...args,
], { env, stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit', encoding: 'utf8' });
const exec = (service, ...args) => compose(['exec', '-T', service, ...args], true).trim();

// A unique project and private, disposable databases keep the drill away from live data.
try {
  compose(['up', '-d', '--build', '--wait', '--wait-timeout', '180']);
  for (const service of ['gateway', 'web', 'server', 'game-server', 'game-server-2']) {
    assert.notEqual(exec(service, 'id', '-u'), '0', `${service} must run as non-root`);
  }
  for (const service of ['server', 'game-server']) {
    exec(service, 'sh', '-c', 'if command -v npm >/dev/null; then exit 1; fi');
  }
  exec('server', 'test', '-w', '/app/uploads');
  assert.equal(exec('server', 'node', '-e', `
    const { spawnSync } = require('node:child_process');
    const cases = [
      {JWT_SECRET:'development-only-change-me'},
      {AUTH_CHALLENGE_SECRET:process.env.JWT_SECRET},
      {EMAIL_PROVIDER:'mailpit'},
      {PUBLIC_URL:'http://guild.example.test'},
    ];
    for (const overrides of cases) {
      const run = spawnSync(process.execPath, ['dist/config.js'], {
        env: {...process.env, ...overrides},
        stdio: 'ignore',
      });
      if (run.status !== 1) process.exit(1);
    }
    process.stdout.write('ok');
  `), 'ok');
  const addr = compose(['port', 'gateway', '8080'], true).trim();
  const base = 'http://' + addr;
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.match(await page.text(), /Guild/);
  const health = await fetch(base + '/api/health', { headers: { 'x-request-id': 'client-supplied' } });
  assert.deepEqual(await health.json(), { ok: true, redis: true, db: true });
  assert.match(health.headers.get('x-request-id') ?? '', /^[a-f0-9-]{36}$/);
  assert.equal((await fetch(base + '/api/health/live')).status, 200);
  assert.equal((await fetch(base + '/api/internal/metrics')).status, 404);
  const forbidden = await fetch(base + '/api/auth/register', {
    method: 'POST',
    headers: { origin: 'https://unrelated.example.test' },
  });
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).error.code, 'FORBIDDEN_ORIGIN');
  assert.equal(exec('server', 'node', '-e', `
    const test = async () => {
      const url = 'http://127.0.0.1:3000/api/internal/metrics';
      const denied = await fetch(url);
      if (denied.status !== 403) throw Error('Missing metrics authorization');
      const allowed = await fetch(url, {headers:{'x-game-internal-secret':process.env.GAME_INTERNAL_SECRET}});
      if (!allowed.ok || !(await allowed.json()).pool) throw Error('Missing API metrics');
      const game = await fetch('http://game-server:3100/metrics');
      if (game.status !== 403) throw Error('Missing game metrics authorization');
      process.stdout.write('ok');
    };
    test().catch(error => { console.error(error.message); process.exitCode = 1; });
  `), 'ok');

  // Apply the same migrations twice, then restore a custom-format backup into a fresh DB.
  compose(['run', '--rm', '--no-deps', '-T', 'migrate']);
  const sql = (db, statement) => exec('postgres', 'psql', '-U', 'guild_test', '-d', db, '-v', 'ON_ERROR_STOP=1', '-Atc', statement);
  const count = sql('guild_test', 'SELECT count(*) FROM drizzle.__drizzle_migrations');
  assert.ok(Number(count) > 0);
  sql('guild_test', "CREATE TABLE backup_probe (value text); INSERT INTO backup_probe VALUES ('restored')");
  exec('postgres', 'pg_dump', '-U', 'guild_test', '-d', 'guild_test', '-Fc', '-f', '/tmp/guild.dump');
  exec('postgres', 'createdb', '-U', 'guild_test', 'guild_restore');
  exec('postgres', 'pg_restore', '--exit-on-error', '-U', 'guild_test', '-d', 'guild_restore', '/tmp/guild.dump');
  assert.equal(sql('guild_restore', 'SELECT value FROM backup_probe'), 'restored');
  assert.equal(sql('guild_restore', 'SELECT count(*) FROM drizzle.__drizzle_migrations'), count);
  console.log(`Production startup, ingress, private metrics and PostgreSQL backup/restore passed with ${count} migrations.`);
} finally {
  compose(['down', '--timeout', '40', '--volumes', '--rmi', 'local', '--remove-orphans']);
}
