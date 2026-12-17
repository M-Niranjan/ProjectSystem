import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const PORT = 8099;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.resolve('./test_multi_org.sqlite');
process.env.SQLITE_STORAGE_PATH = DB_PATH;

for (const suffix of ['', '-wal', '-shm', '-journal']) {
  const f = DB_PATH + suffix;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

const waitForHealth = async (retries = 80) => {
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
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
  };
  const res = await fetch(`${BASE_URL}${urlPath}`, opts);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text, json, headers: res.headers };
};

const run = async () => {
  const server = spawn('node', ['dist/server.js'], {
    cwd: path.resolve('.'),
    env: {
      ...process.env,
      PORT: String(PORT),
      SQLITE_STORAGE_PATH: DB_PATH,
      FIREBASE_SERVICE_ACCOUNT_PATH: './no-firebase.json',
      JWT_SECRET: 'TestSecretKeyForMultiOrgSecuritySuite_32CharsMinimum!',
      ADMIN_SEED_PASSWORD: 'SeedAdminPassword123!',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
  server.stderr.on('data', (d) => process.stderr.write(`[server:err] ${d}`));

  try {
    await waitForHealth();
    console.log('Server ready on port', PORT);

    // Import Sequelize User model after server initialized schema
    const { sequelize } = await import('./dist/config/database.js');
    const { User, Role } = await import('./dist/models/User.js');
    await sequelize.authenticate();

    const pwdHash = await bcrypt.hash('TestPass123!', 10);
    const adminA = await User.create({
      email: 'admin.alpha@test.local',
      password: pwdHash,
      name: 'Admin Alpha',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_alpha',
      tokenVersion: 0,
    });
    const empA = await User.create({
      email: 'emp.alpha@test.local',
      password: pwdHash,
      name: 'Employee Alpha',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_alpha',
      tokenVersion: 0,
    });
    const adminB = await User.create({
      email: 'admin.beta@test.local',
      password: pwdHash,
      name: 'Admin Beta',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_beta',
      tokenVersion: 0,
    });

    const login = async (email, password = 'TestPass123!') => {
      const r = await api('POST', '/api/auth/login', null, { email, password });
      assert.equal(r.status, 200, `Login failed for ${email}: ${r.text}`);
      return r.json.accessToken;
    };

    const tokenAdminA = await login('admin.alpha@test.local');
    let tokenEmpA = await login('emp.alpha@test.local');
    const tokenAdminB = await login('admin.beta@test.local');

    // 1. Cross-org header spoofing blocked (Admin B trying to access org_alpha)
    const spoofRes = await api('GET', '/api/projects', tokenAdminB, null, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(spoofRes.status, 403, `Expected 403 for cross-org header spoof, got ${spoofRes.status}`);
    console.log('PASS: Cross-org X-Organization-Id spoofing by ROLE_ADMIN rejected (403)');

    // 2. Create Project & Task in org_alpha by Admin A
    const projRes = await api('POST', '/api/projects', tokenAdminA, { name: 'Alpha Secret Project' }, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(projRes.status, 201, `Project creation failed: ${projRes.text}`);
    const projectId = projRes.json.id;

    const taskRes = await api('POST', '/api/tasks', tokenAdminA, {
      title: 'Alpha Task',
      projectId,
      assigneeId: empA.id,
    }, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(taskRes.status, 201, `Task creation failed: ${taskRes.text}`);
    const taskId = taskRes.json.id;

    // 3. Cross-org IDOR tests from Admin B (with Admin B's own org_beta header)
    const idorChecks = [
      await api('GET', `/api/projects/${projectId}`, tokenAdminB, null, { 'X-Organization-Id': 'org_beta' }),
      await api('PUT', `/api/projects/${projectId}`, tokenAdminB, { name: 'Hacked' }, { 'X-Organization-Id': 'org_beta' }),
      await api('DELETE', `/api/projects/${projectId}`, tokenAdminB, null, { 'X-Organization-Id': 'org_beta' }),
      await api('POST', `/api/projects/${projectId}/members`, tokenAdminB, { email: 'emp.alpha@test.local' }, { 'X-Organization-Id': 'org_beta' }),
      await api('GET', `/api/tasks/${taskId}`, tokenAdminB, null, { 'X-Organization-Id': 'org_beta' }),
      await api('PUT', `/api/tasks/${taskId}`, tokenAdminB, { title: 'Hacked' }, { 'X-Organization-Id': 'org_beta' }),
      await api('DELETE', `/api/tasks/${taskId}`, tokenAdminB, null, { 'X-Organization-Id': 'org_beta' }),
      await api('POST', `/api/tasks/${taskId}/comments`, tokenAdminB, { content: 'Hacked' }, { 'X-Organization-Id': 'org_beta' }),
      await api('GET', `/api/reports/project/${projectId}/pdf`, tokenAdminB, null, { 'X-Organization-Id': 'org_beta' }),
      await api('GET', `/api/reports/project/${projectId}/excel`, tokenAdminB, null, { 'X-Organization-Id': 'org_beta' }),
      await api('GET', `/api/chat/project/${projectId}`, tokenAdminB, null, { 'X-Organization-Id': 'org_beta' }),
      await api('POST', `/api/chat`, tokenAdminB, { projectId, content: 'Hacked' }, { 'X-Organization-Id': 'org_beta' }),
      await api('GET', `/api/users/${empA.id}`, tokenAdminB, null, { 'X-Organization-Id': 'org_beta' }),
    ];
    for (const check of idorChecks) {
      assert.equal(check.status, 403, `Expected 403 for cross-org IDOR, got ${check.status}: ${check.text}`);
    }
    console.log('PASS: All 13 cross-org IDOR endpoints rejected Admin B with 403');

    // 4. Employee cannot forge audit logs
    const forgeAudit = await api('POST', '/api/admin/audit-logs', tokenEmpA, { action: 'FAKE' }, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(forgeAudit.status, 403, `Expected 403 for employee audit log creation, got ${forgeAudit.status}`);
    console.log('PASS: Employee audit log forgery rejected (403)');

    // 5. File upload validation & signed URLs
    const badHtmlForm = new FormData();
    badHtmlForm.append('file', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'xss.html');
    const badHtmlRes = await api('POST', '/api/attachments/upload', tokenAdminA, badHtmlForm, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(badHtmlRes.status, 400, `Expected 400 for .html upload, got ${badHtmlRes.status}`);

    const spoofPdfForm = new FormData();
    spoofPdfForm.append('file', new Blob(['NOT_A_PDF'], { type: 'application/pdf' }), 'spoof.pdf');
    const spoofPdfRes = await api('POST', '/api/attachments/upload', tokenAdminA, spoofPdfForm, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(spoofPdfRes.status, 400, `Expected 400 for spoofed PDF magic bytes, got ${spoofPdfRes.status}`);

    const validPdfForm = new FormData();
    validPdfForm.append('file', new Blob(['%PDF-1.4\n%test'], { type: 'application/pdf' }), 'evidence.pdf');
    validPdfForm.append('projectId', String(projectId));
    const validPdfRes = await api('POST', '/api/attachments/upload', tokenAdminA, validPdfForm, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(validPdfRes.status, 200, `Valid PDF upload failed: ${validPdfRes.text}`);
    assert.ok(validPdfRes.json.fileUrl.includes('sig='), 'Expected signed URL with sig=');
    assert.ok(!validPdfRes.json.fileUrl.includes('token='), 'Must NOT include reusable JWT token= in URL');

    const signedFetch = await fetch(`${BASE_URL}${validPdfRes.json.fileUrl}`);
    assert.equal(signedFetch.status, 200, `Signed URL fetch failed: ${signedFetch.status}`);

    const uploadPathOnly = validPdfRes.json.fileUrl.split('?')[0];
    const tokenQueryFetch = await fetch(`${BASE_URL}${uploadPathOnly}?token=${encodeURIComponent(tokenAdminA)}`);
    assert.equal(tokenQueryFetch.status, 401, `Reusable ?token= must be rejected with 401, got ${tokenQueryFetch.status}`);

    const tamperedFetch = await fetch(`${BASE_URL}${validPdfRes.json.fileUrl}00`);
    assert.equal(tamperedFetch.status, 401, `Tampered signature must be rejected with 401, got ${tamperedFetch.status}`);
    console.log('PASS: File upload signature validation, signed URLs, and ?token= rejection verified');

    // 6. Session revocation on role change & deactivation
    const profBefore = await api('GET', '/api/users/profile', tokenEmpA);
    assert.equal(profBefore.status, 200);

    const promoteRes = await api('PUT', `/api/teams/${empA.id}/role`, tokenAdminA, { role: 'ROLE_MANAGER' }, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(promoteRes.status, 200, `Role promotion failed: ${promoteRes.text}`);

    const profAfterRole = await api('GET', '/api/users/profile', tokenEmpA);
    assert.equal(profAfterRole.status, 401, `Old token should be revoked (401) after role change, got ${profAfterRole.status}`);

    tokenEmpA = await login('emp.alpha@test.local');
    const deactivateRes = await api('PUT', `/api/teams/${empA.id}/status`, tokenAdminA, { status: 'deactivated' }, { 'X-Organization-Id': 'org_alpha' });
    assert.equal(deactivateRes.status, 200, `Deactivation failed: ${deactivateRes.text}`);

    const profAfterDeact = await api('GET', '/api/users/profile', tokenEmpA);
    assert.equal(profAfterDeact.status, 403, `Deactivated user token must be rejected (403), got ${profAfterDeact.status}`);
    const loginDeact = await api('POST', '/api/auth/login', null, { email: 'emp.alpha@test.local', password: 'TestPass123!' });
    assert.equal(loginDeact.status, 403, `Deactivated user login must be rejected (403), got ${loginDeact.status}`);
    console.log('PASS: Session revocation on role change and deactivation verified');

    console.log('ALL MULTI-ORG SECURITY TESTS PASSED');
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
  console.error('MULTI-ORG SECURITY TEST FAILED:', err);
  process.exit(1);
});
