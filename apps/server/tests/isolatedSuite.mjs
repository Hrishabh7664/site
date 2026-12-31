import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';

if (process.env.GUILD_ISOLATED_TEST_STACK !== '1' || process.env.EMAIL_PROVIDER !== 'mailpit') {
  throw Error('Use a dedicated Compose test project with Mailpit and GUILD_ISOLATED_TEST_STACK=1');
}
const env = {
  ...process.env,
  TEST_API_BASE: process.env.TEST_API_BASE ?? 'http://server:3000',
  TEST_MAILPIT_BASE: process.env.TEST_MAILPIT_BASE ?? 'http://mailpit:8025',
  TEST_COLLEGE_DOMAIN: process.env.TEST_COLLEGE_DOMAIN ?? 'tsdcem.ac.in'
};
const { pool, redis } = await import('../dist/db/clients.js');
const password = randomBytes(20).toString('hex');

async function fixture(role = 'student', clubMember = false) {
  const email = `suite.fixture${randomBytes(6).toString('hex')}_it_2025@${env.TEST_COLLEGE_DOMAIN}`;
  const auth = (route, body) => fetch(`${env.TEST_API_BASE}/api/auth/${route}`, {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)
  });
  if ((await auth('register',{email,password})).status !== 202) throw Error('Fixture registration failed');
  const response = await fetch(`${env.TEST_MAILPIT_BASE}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  const code = response.ok ? (await response.text()).match(/\b\d{6}\b/)?.[0] : undefined;
  if (!code || !(await auth('verification/confirm',{email,code})).ok) throw Error('Fixture verification failed');
  if (role !== 'student') await pool.query('UPDATE users SET role=$1 WHERE email=$2',[role,email]);
  if (clubMember) {
    await pool.query(`INSERT INTO community_memberships(community_id,user_id)
      SELECT c.id,u.id FROM communities c CROSS JOIN users u
      WHERE c.slug='tech-hub' AND u.email=$1 ON CONFLICT DO NOTHING`,[email]);
  }
  return email;
}

try {
  for (const key of ['PROFILE','SECOND','COLLEGE_REP']) {
    env[`TEST_${key}_EMAIL`] = await fixture('student');
    env[`TEST_${key}_PASSWORD`] = password;
  }
  // Other test files make the primary and secondary accounts friends.
  env.TEST_PROFILE_VIEWER_EMAIL = env.TEST_COLLEGE_REP_EMAIL;
  env.TEST_PROFILE_VIEWER_PASSWORD = password;
  env.TEST_DISCOVERY_EMAIL_A = await fixture();
  env.TEST_DISCOVERY_EMAIL_B = await fixture();
  env.TEST_DISCOVERY_PASSWORD = password;
  env.TEST_TECH_EMAIL_A = await fixture('student',true);
  env.TEST_TECH_EMAIL_B = await fixture('student',false);
  env.TEST_TECH_ADMIN_EMAIL = await fixture('student',true);
  env.TEST_TECH_PASSWORD = password;
  for (const flag of ['ACADEMIC_ACCESS','ACADEMIC_COMMUNITIES','PROFILE_SGPA','GAME_RESULTS','GAME_ALLOCATION','PRESENCE_SOCKETS']) {
    env[`TEST_${flag}`] = '1';
  }
  const files = process.argv.slice(2);
  if (files.length === 1 && files[0] === '--browser-fixtures') {
    console.log(JSON.stringify({
      TEST_PROFILE_EMAIL: env.TEST_PROFILE_EMAIL, TEST_PROFILE_PASSWORD: password,
      TEST_SECOND_EMAIL: env.TEST_SECOND_EMAIL, TEST_SECOND_PASSWORD: password,
      TEST_PROFILE_DEFAULT_EMAIL: env.TEST_PROFILE_EMAIL, TEST_PROFILE_DEFAULT_PASSWORD: password,
      TEST_DISCOVERY_EMAIL_A: env.TEST_DISCOVERY_EMAIL_A, TEST_DISCOVERY_EMAIL_A_MOBILE: env.TEST_DISCOVERY_EMAIL_A,
      TEST_DISCOVERY_EMAIL_B: env.TEST_DISCOVERY_EMAIL_B, TEST_DISCOVERY_EMAIL_B_MOBILE: env.TEST_DISCOVERY_EMAIL_B,
      TEST_DISCOVERY_PASSWORD: password, TEST_TECH_EMAIL_A: env.TEST_TECH_EMAIL_A, TEST_TECH_EMAIL_MOBILE: env.TEST_TECH_EMAIL_B,
      TEST_TECH_ADMIN_EMAIL: env.TEST_TECH_ADMIN_EMAIL, TEST_TECH_PASSWORD: password,
    }));
  } else {
    process.exitCode = await new Promise((resolve,reject) => {
      const child = spawn(process.execPath,['--test','--test-concurrency=1','--test-timeout=60000',
        ...(files.length ? files : ['tests/*.integration.test.mjs'])],{env,stdio:'inherit'});
      child.once('error',reject);
      child.once('exit',status=>resolve(status??1));
    });
  }
} finally {
  redis.disconnect();
  await pool.end();
}
