import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const PORT = 8098;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.resolve('./test_data_integrity.sqlite');
process.env.SQLITE_STORAGE_PATH = DB_PATH;

for (const suffix of ['', '-wal', '-shm', '-journal']) {
  const f = DB_PATH + suffix;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

const waitForHealth = async (retries = 120) => {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server failed to start within timeout');
};

const api = async (method, urlPath, token, body, headers = {}) => {
  const opts = {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  };
  const res = await fetch(`${BASE_URL}${urlPath}`, opts);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text, json };
};

const run = async () => {
  const server = spawn('node', ['dist/server.js'], {
    cwd: path.resolve('.'),
    env: {
      ...process.env,
      PORT: String(PORT),
      SQLITE_STORAGE_PATH: DB_PATH,
      FIREBASE_SERVICE_ACCOUNT_PATH: './no-firebase.json',
      JWT_SECRET: 'TestSecretKeyForDataIntegritySuite_32CharsMinimum!',
      ADMIN_SEED_PASSWORD: 'SeedAdminPassword123!',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
  server.stderr.on('data', (d) => process.stderr.write(`[server:err] ${d}`));

  try {
    await waitForHealth();
    const { sequelize } = await import('./dist/config/database.js');
    const { User, Role } = await import('./dist/models/User.js');
    await sequelize.authenticate();

    const pwdHash = await bcrypt.hash('TestPass123!', 10);
    await User.create({
      email: 'admin.empty@test.local',
      password: pwdHash,
      name: 'Admin Empty',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_empty',
      tokenVersion: 0,
    });
    const adminAlpha = await User.create({
      email: 'admin.alpha@test.local',
      password: pwdHash,
      name: 'Admin Alpha',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_alpha',
      tokenVersion: 0,
    });
    const leadAlpha = await User.create({
      email: 'lead.alpha@test.local',
      password: pwdHash,
      name: 'Lead Alpha',
      role: Role.ROLE_MANAGER,
      status: 'active',
      organizationId: 'org_alpha',
      tokenVersion: 0,
    });
    const emp1 = await User.create({
      email: 'emp1.alpha@test.local',
      password: pwdHash,
      name: 'Employee One',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_alpha',
      tokenVersion: 0,
    });
    const emp2 = await User.create({
      email: 'emp2.alpha@test.local',
      password: pwdHash,
      name: 'Employee Two',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_alpha',
      tokenVersion: 0,
    });

    const login = async (email) => {
      const r = await api('POST', '/api/auth/login', null, { email, password: 'TestPass123!' });
      assert.equal(r.status, 200, `Login failed for ${email}: ${r.text}`);
      return r.json.accessToken;
    };

    const tokenEmpty = await login('admin.empty@test.local');
    const tokenAlphaAdmin = await login('admin.alpha@test.local');
    const tokenAlphaLead = await login('lead.alpha@test.local');
    const tokenAlphaEmp1 = await login('emp1.alpha@test.local');

    // 1. Empty organization must return 0 for all counts and 0 productivityScore (never 100 or 98)
    const emptyAnalytics = await api('GET', '/api/reports/analytics', tokenEmpty, null, { 'X-Organization-Id': 'org_empty' });
    assert.equal(emptyAnalytics.status, 200);
    assert.deepEqual(
      {
        totalProjects: emptyAnalytics.json.totalProjects,
        totalTasks: emptyAnalytics.json.totalTasks,
        completedTasks: emptyAnalytics.json.completedTasks,
        pendingTasks: emptyAnalytics.json.pendingTasks,
        productivityScore: emptyAnalytics.json.productivityScore,
      },
      { totalProjects: 0, totalTasks: 0, completedTasks: 0, pendingTasks: 0, productivityScore: 0 }
    );
    console.log('PASS: Empty organization returns strict zeros and 0 productivityScore');

    // 2. Create 1 project with 4 tasks (1 COMPLETED, 3 incomplete) in org_alpha
    const projRes = await api('POST', '/api/projects', tokenAlphaLead, { name: 'Integrity Project' }, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(projRes.status, 201);
    const projectId = projRes.json.id;

    const t1 = await api('POST', '/api/tasks', tokenAlphaLead, { title: 'Task 1', projectId, status: 'COMPLETED', assigneeId: emp1.id }, { 'X-Organization-Id': 'org_alpha' });
    const t2 = await api('POST', '/api/tasks', tokenAlphaLead, { title: 'Task 2', projectId, status: 'IN_PROGRESS', assigneeId: emp1.id }, { 'X-Organization-Id': 'org_alpha' });
    const t3 = await api('POST', '/api/tasks', tokenAlphaLead, { title: 'Task 3', projectId, status: 'TO_DO', assigneeId: emp1.id }, { 'X-Organization-Id': 'org_alpha' });
    const t4 = await api('POST', '/api/tasks', tokenAlphaLead, { title: 'Task 4', projectId, status: 'TO_DO', assigneeId: emp2.id }, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(t1.status, 201);
    assert.equal(t4.status, 201);

    const alphaStats1 = await api('GET', '/api/reports/analytics', tokenAlphaAdmin, null, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(alphaStats1.json.totalProjects, 1);
    assert.equal(alphaStats1.json.totalTasks, 4);
    assert.equal(alphaStats1.json.completedTasks, 1);
    assert.equal(alphaStats1.json.pendingTasks, 3);
    assert.equal(alphaStats1.json.productivityScore, 25);
    console.log('PASS: 1 project + 4 tasks (1 completed, 3 incomplete) => 25% productivityScore');

    // 3. Complete t2, reassign t3 to emp2, and delete t4
    const compT2 = await api('PUT', `/api/tasks/${t2.json.id}`, tokenAlphaLead, { status: 'COMPLETED' }, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(compT2.status, 200);
    const reassT3 = await api('PUT', `/api/tasks/${t3.json.id}`, tokenAlphaLead, { assigneeId: emp2.id }, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(reassT3.status, 200);
    assert.equal(reassT3.json.assigneeId, emp2.id);
    const delT4 = await api('DELETE', `/api/tasks/${t4.json.id}`, tokenAlphaLead, null, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(delT4.status, 200);

    const alphaStats2 = await api('GET', '/api/reports/analytics', tokenAlphaAdmin, null, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(alphaStats2.json.totalTasks, 3);
    assert.equal(alphaStats2.json.completedTasks, 2);
    assert.equal(alphaStats2.json.pendingTasks, 1);
    assert.equal(alphaStats2.json.productivityScore, 67);
    console.log('PASS: Completed, reassigned, and deleted task updates => 67% productivityScore (2/3)');

    // 4. Multi-org isolation: org_empty still sees zero & cannot access org_alpha
    const emptyAnalyticsAfter = await api('GET', '/api/reports/analytics', tokenEmpty, null, { 'X-Organization-Id': 'org_empty' });
    assert.equal(emptyAnalyticsAfter.json.totalProjects, 0);
    assert.equal(emptyAnalyticsAfter.json.totalTasks, 0);
    assert.equal(emptyAnalyticsAfter.json.productivityScore, 0);

    const crossOrgEmp = await api('GET', '/api/tasks', tokenAlphaEmp1, null, { 'X-Organization-Id': 'org_empty' });
    assert.equal(crossOrgEmp.status, 403);
    console.log('PASS: Multi-org isolation & role-scoped rejection verified');

    // 5. Unauthenticated / invalid token returns 401 (never disguised as empty 200)
    const unauth = await api('GET', '/api/reports/analytics', 'invalid.token.value', null, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(unauth.status, 401);
    console.log('PASS: Invalid token / API failure returns 401 (not disguised zero data)');

    console.log('ALL DATA INTEGRITY TESTS PASSED');
    await sequelize.close();
  } finally {
    server.kill('SIGTERM');
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      const f = DB_PATH + suffix;
      if (fs.existsSync(f)) {
        try { fs.unlinkSync(f); } catch {}
      }
    }
  }
};

run().catch((err) => {
  console.error('DATA INTEGRITY TEST FAILED:', err);
  process.exit(1);
});
