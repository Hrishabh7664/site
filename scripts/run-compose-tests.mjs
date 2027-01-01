import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [suite, ...args] = process.argv.slice(2);
const loadArgs = suite === 'load' && args.length > 0;
const validLoad = args.length === 3 && ['slither', 'paperio'].includes(args[0])
  && /^(?:[1-9]|1[0-9]|20)$/.test(args[1])
  && /^\d+$/.test(args[2]) && Number(args[2]) >= 1000 && Number(args[2]) <= 60000;
if (!['api', 'browser', 'game', 'arcade', 'load'].includes(suite) ||
    (['game', 'arcade'].includes(suite) && args.length) || (loadArgs && !validLoad)) {
  console.error('Usage: node scripts/run-compose-tests.mjs api|browser|game|arcade [selectors], or load [slither|paperio rooms duration-ms]');
  process.exit(2);
}

const root = fileURLToPath(new URL('..', import.meta.url));
const project = 'guild-test-' + randomBytes(8).toString('hex');
const password = randomBytes(24).toString('hex');
const folder = await mkdtemp(join(tmpdir(), project + '-'));
const envFile = join(folder, 'compose.env');
const compose = ['compose', '--project-name', project, '--env-file', envFile,
  '-f', 'docker-compose.yml', '-f', 'infra/compose.test.yml'];
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^TEST_/i.test(key)));
let active;
let interrupted;
let started = false;

function run(command, options, { capture = false, environment = env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, options, { cwd: root, env: environment,
      stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'] });
    active = child;
    let output = '';
    child.stdout?.setEncoding('utf8').on('data', chunk => { output += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      active = undefined;
      if (code === 0) resolve(output.trim());
      else reject(new Error(command + ' ' + options[0] + ' failed (' + (signal ?? code) + ')'));
    });
  });
}

const docker = (options, config) => run('docker', [...compose, ...options], config);

function interrupt(signal) {
  if (interrupted) return;
  interrupted = signal;
  active?.kill(signal);
}

function checkInterrupted() {
  if (interrupted) throw Error('Test run interrupted');
}

async function port(service, containerPort) {
  const binding = await docker(['port', service, containerPort], { capture: true });
  const match = /^127\.0\.0\.1:(\d+)$/.exec(binding);
  if (!match) throw Error('Expected a loopback test port for ' + service);
  return 'http://127.0.0.1:' + match[1];
}

async function start() {
  checkInterrupted();
  started = true;
  await docker(['up', '-d', '--build', '--wait', '--wait-timeout', '90']);
  checkInterrupted();
}

async function stop() {
  if (!started) return;
  await docker(['--profile', '*', 'down', '--remove-orphans', '--rmi', 'local']);
  started = false;
}

const runTestApi = (options, config) => docker(['run', '--rm', '--no-deps', '-T', '--build', ...options], config);

async function bootstrapAdmin() {
  await runTestApi(['admin-bootstrap']);
  checkInterrupted();
}

async function apiBatches() {
  if (args.length) return [args];
  // These tests need enough signups to exceed one production-sized IP quota when mixed with the main suite.
  const signupHeavy = new Set(['emptyRooms', 'permanentDeletion', 'profileDefault', 'socialGraph']
    .map(name => 'tests/' + name + '.integration.test.mjs'));
  // Tournament tests reuse eight sign-in fixtures. A separate stack keeps earlier login quotas and friendships from affecting them.
  const tournaments = new Set(['tournamentBrackets','tournamentRegistration']
    .map(name => 'tests/' + name + '.integration.test.mjs'));
  const files = (await readdir(join(root, 'apps/server/tests')))
    .filter(name => name.endsWith('.integration.test.mjs')).sort().map(name => 'tests/' + name);
  return [
    files.filter(file => !signupHeavy.has(file) && !tournaments.has(file)),
    files.filter(file => signupHeavy.has(file)),
    files.filter(file => tournaments.has(file))
  ];
}

async function verifyBatches(batches, callback) {
  for (const selectors of batches) {
    await start();
    try {
      await bootstrapAdmin();
      await callback(selectors);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
    await stop();
    checkInterrupted();
  }
}

const sigint = () => interrupt('SIGINT');
const sigterm = () => interrupt('SIGTERM');
process.on('SIGINT', sigint);
process.on('SIGTERM', sigterm);
try {
  await writeFile(envFile, 'COLLEGE_EMAIL_DOMAINS=tsdcem.ac.in\nGUILD_TEST_SECRET=' + randomBytes(32).toString('hex')
    + '\nGUILD_TEST_ADMIN_PASSWORD=' + password + '\n', { mode: 0o600 });
  // Compose environment files have lower priority than inherited process variables.
  delete env.GUILD_TEST_SECRET;
  delete env.GUILD_TEST_ADMIN_PASSWORD;
  if (suite === 'game') {
    await start();
    await docker(['run', '--build', '--rm', '--no-deps', '-T', 'test-game']);
  } else if (suite === 'load') {
    await start();
    await docker(['build', 'test-game']);
    const output = await runTestApi(['test-api', 'node', 'tests/isolatedSuite.mjs', '--browser-fixtures'], { capture: true });
    const fixtures = JSON.parse(output.split(/\r?\n/).at(-1));
    const login = await fetch((await port('gateway', '80')) + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: fixtures.TEST_PROFILE_EMAIL, password: fixtures.TEST_PROFILE_PASSWORD }),
      signal: AbortSignal.timeout(10000),
    });
    if (!login.ok) throw Error('Could not start authenticated feed probe');
    env.LOAD_API_TOKEN = (await login.json()).token;
    for (const game of loadArgs ? [args[0]] : ['slither', 'paperio']) {
      for (const rooms of loadArgs ? [args[1]] : ['1', '5', '10', '20']) {
        checkInterrupted();
        try {
          const duration = loadArgs ? args[2] : rooms === '1' ? 30000 : 12000;
          await docker(['run', '--rm', '--no-deps', '-T', '-e', `LOAD_GAME=${game}`,
            '-e', `LOAD_ROOMS=${rooms}`, '-e', `LOAD_DURATION_MS=${duration}`, '-e',
            'LOAD_API_BASE=http://gateway', '-e', 'LOAD_API_TOKEN', 'test-game', 'node', 'tests/load.mjs']);
        } catch (error) {
          console.error(`${game} ${rooms} rooms: ${error.message}`);
          process.exitCode = 1;
        }
      }
    }
    for (const game of loadArgs ? [] : ['slither', 'paperio']) {
      checkInterrupted();
      try {
        console.log(`Two-instance benchmark for ${game}`);
        await docker(['run', '--rm', '--no-deps', '-T', '-e', `LOAD_GAME=${game}`,
          '-e', 'LOAD_ROOMS=1', '-e', 'LOAD_DURATION_MS=12000', '-e', 'LOAD_API_BASE=http://gateway',
          '-e', 'LOAD_API_TOKEN',
          'test-game', 'sh', '-c', [
            'LOAD_PORT=33181 node tests/load.mjs & first=$!',
            'LOAD_PORT=33182 node tests/load.mjs & second=$!',
            'first_status=0; wait "$first" || first_status=$?',
            'second_status=0; wait "$second" || second_status=$?',
            'test "$first_status" -eq 0 && test "$second_status" -eq 0',
          ].join('\n')]);
      } catch (error) {
        console.error(`${game} two instances: ${error.message}`);
        process.exitCode = 1;
      }
    }
  } else if (suite === 'arcade') {
    await start();
    await runTestApi(['-e', 'TEST_ARCADE_LIVE=1', '-e', 'TEST_CHESS_TIMEOUT=1',
      'test-api', 'node', '--test', 'tests/arcadeLive.integration.test.mjs', 'tests/chessTimeout.integration.test.mjs']);
  } else if (suite === 'api') {
    await verifyBatches(await apiBatches(), selectors =>
      runTestApi(['test-api', 'node', 'tests/isolatedSuite.mjs', ...selectors]));
  } else {
    const batches = args.some(arg => arg === '--project' || arg.startsWith('--project='))
      ? [args] : ['desktop', 'mobile-390'].map(browser => [...args, '--project=' + browser]);
    await verifyBatches(batches, async selectors => {
      const base = await port('gateway', '80');
      const mailpit = await port('mailpit', '8025');
      checkInterrupted();
      const output = await runTestApi(['test-api', 'node', 'tests/isolatedSuite.mjs', '--browser-fixtures'], { capture: true });
      let fixtures;
      try {
        fixtures = JSON.parse(output.split(/\r?\n/).at(-1));
      } catch {
        throw Error('Could not read isolated browser fixtures');
      }
      await run(process.execPath, ['apps/web/node_modules/playwright/cli.js', 'test',
        '--config', 'apps/web/playwright.config.ts', '--output', join('apps/web/test-results', project, selectors.at(-1).includes('mobile') ? 'mobile' : 'desktop'), ...selectors], { environment: {
        ...env, ...fixtures, TEST_API_BASE: base, TEST_MAILPIT_BASE: mailpit, TEST_COLLEGE_DOMAIN: 'tsdcem.ac.in',
        TEST_GUILD_MASTER_PASSWORD: password, TEST_CHESS_LIVE: '1', TEST_TANKS_LIVE: '1',
      } });
    });
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  try {
    await stop();
  } catch (error) {
    console.error('Cleanup failed for ' + project + '. Stop that Compose project when Docker is available.');
    process.exitCode = 1;
  } finally {
    await unlink(envFile).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rmdir(folder);
    process.off('SIGINT', sigint);
    process.off('SIGTERM', sigterm);
    if (interrupted) process.exitCode = interrupted === 'SIGINT' ? 130 : 143;
  }
}
