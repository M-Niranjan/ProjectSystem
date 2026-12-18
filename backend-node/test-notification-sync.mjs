import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const PORT = 8093;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.resolve('./test_notification_sync.sqlite');
process.env.SQLITE_STORAGE_PATH = DB_PATH;

const cleanupDb = () => {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const f = DB_PATH + suffix;
    if (fs.existsSync(f)) {
      try {
        fs.unlinkSync(f);
      } catch {}
    }
  }
};

cleanupDb();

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
      JWT_SECRET: 'TestSecretKeyForNotificationSync_32CharsMin!',
      ADMIN_SEED_PASSWORD: 'SeedAdminPassword123!',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth();
    const { sequelize } = await import('./dist/config/database.js');
    const { User, Role } = await import('./dist/models/index.js');
    await sequelize.authenticate();

    const pwdHash = await bcrypt.hash('TestPass123!', 10);
    await User.create({
      email: 'admin.a@notif.test',
      password: pwdHash,
      name: 'Admin A',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_notif_a',
      tokenVersion: 0,
    });
    const empA = await User.create({
      email: 'emp.a@notif.test',
      password: pwdHash,
      name: 'Employee A',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_notif_a',
      tokenVersion: 0,
    });
    await User.create({
      email: 'admin.b@notif.test',
      password: pwdHash,
      name: 'Admin B',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_notif_b',
      tokenVersion: 0,
    });

    const login = async (email) => {
      const r = await api('POST', '/api/auth/login', null, { email, password: 'TestPass123!' });
      assert.equal(r.status, 200, `Login failed for ${email}: ${r.text}`);
      return r.json.accessToken;
    };

    const tokenAdminA = await login('admin.a@notif.test');
    const tokenEmpA = await login('emp.a@notif.test');
    const tokenAdminB = await login('admin.b@notif.test');

    // 1. Initial empty state
    const initAll = await api('GET', '/api/notifications', tokenEmpA, null, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(initAll.status, 200);
    assert.equal(initAll.json.length, 0);
    const initUnread = await api('GET', '/api/notifications/unread', tokenEmpA, null, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(initUnread.status, 200);
    assert.equal(initUnread.json.length, 0);
    console.log('PASS: Initial notification state is empty (0 total, 0 unread)');

    // 2. Dispatch two notifications to Employee A
    const create1 = await api(
      'POST',
      '/api/notifications',
      tokenAdminA,
      {
        title: 'Task Assigned',
        message: 'Review API contract',
        type: 'SYSTEM_ALERT',
        recipientId: empA.id,
        recipientEmail: empA.email,
        entityId: 'task-101',
      },
      { 'X-Organization-Id': 'org_notif_a' }
    );
    assert.equal(create1.status, 201, `Create 1 failed: ${create1.text}`);

    const create2 = await api(
      'POST',
      '/api/notifications',
      tokenAdminA,
      {
        title: 'Sprint Update',
        message: 'Deploy checklist ready',
        type: 'SYSTEM_ALERT',
        recipientId: empA.id,
        recipientEmail: empA.email,
        entityId: 'task-102',
      },
      { 'X-Organization-Id': 'org_notif_a' }
    );
    assert.equal(create2.status, 201, `Create 2 failed: ${create2.text}`);

    // 3. Verify counts match between /notifications and /notifications/unread
    const afterCreateAll = await api('GET', '/api/notifications', tokenEmpA, null, { 'X-Organization-Id': 'org_notif_a' });
    const afterCreateUnread = await api('GET', '/api/notifications/unread', tokenEmpA, null, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(afterCreateAll.status, 200);
    assert.equal(afterCreateUnread.status, 200);
    assert.equal(afterCreateAll.json.length, 2);
    assert.equal(afterCreateUnread.json.length, 2);
    const notif1Id = afterCreateAll.json[0].id;
    console.log('PASS: Dispatched 2 notifications; all & unread endpoints synchronized');

    // 4. Cross-org isolation check
    const crossList = await api('GET', '/api/notifications', tokenAdminB, null, { 'X-Organization-Id': 'org_notif_b' });
    assert.equal(crossList.status, 200);
    assert.equal(crossList.json.length, 0);
    const crossRead = await api('PUT', `/api/notifications/${notif1Id}/read`, tokenAdminB, {}, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(crossRead.status, 403);
    console.log('PASS: Cross-org notification access & mutation rejected (403)');

    // 5. Mark as read / unread
    const markRead = await api('PUT', `/api/notifications/${notif1Id}/read`, tokenEmpA, {}, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(markRead.status, 200);
    const unreadAfterOne = await api('GET', '/api/notifications/unread', tokenEmpA, null, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(unreadAfterOne.json.length, 1);

    const markUnread = await api('PUT', `/api/notifications/${notif1Id}/unread`, tokenEmpA, {}, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(markUnread.status, 200);
    const unreadAfterUndo = await api('GET', '/api/notifications/unread', tokenEmpA, null, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(unreadAfterUndo.json.length, 2);
    console.log('PASS: Individual markAsRead and markAsUnread synchronized');

    // 6. Mark all as read
    const markAll = await api('PUT', '/api/notifications/read-all', tokenEmpA, {}, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(markAll.status, 200);
    const unreadAfterAll = await api('GET', '/api/notifications/unread', tokenEmpA, null, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(unreadAfterAll.json.length, 0);
    console.log('PASS: markAllAsRead cleared all unread notifications');

    // 7. Delete notification
    const del = await api('DELETE', `/api/notifications/${notif1Id}`, tokenEmpA, null, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(del.status, 200);
    const listAfterDel = await api('GET', '/api/notifications', tokenEmpA, null, { 'X-Organization-Id': 'org_notif_a' });
    assert.equal(listAfterDel.json.length, 1);
    console.log('PASS: deleteNotification removed target notification cleanly');

    console.log('ALL NOTIFICATION SYNC TESTS PASSED');
  } finally {
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    cleanupDb();
  }
};

run().catch((err) => {
  console.error('TEST FAILED:', err);
  cleanupDb();
  process.exit(1);
});
