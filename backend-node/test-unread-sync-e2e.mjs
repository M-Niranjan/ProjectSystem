import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const PORT = 8094;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.resolve('./test_unread_sync_e2e.sqlite');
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

const getTotalUnreadForUser = async (token, orgId) => {
  const r = await api('GET', '/api/messages/conversations', token, null, { 'X-Organization-Id': orgId });
  assert.equal(r.status, 200);
  const map = {};
  let total = 0;
  for (const conv of r.json) {
    const count = Number(conv.unreadCount || 0);
    if (count > 0) map[conv.conversationId] = count;
    total += count;
  }
  return { total, map, convs: r.json };
};

const run = async () => {
  const server = spawn('node', ['dist/server.js'], {
    cwd: path.resolve('.'),
    env: {
      ...process.env,
      PORT: String(PORT),
      SQLITE_STORAGE_PATH: DB_PATH,
      FIREBASE_SERVICE_ACCOUNT_PATH: './no-firebase.json',
      JWT_SECRET: 'TestSecretKeyForUnreadSyncE2E_32CharsMinimum!',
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
    const admin = await User.create({
      email: 'admin.unread@test.local',
      password: pwdHash,
      name: 'Admin Unread',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_unread',
      tokenVersion: 0,
    });
    const empA = await User.create({
      email: 'empa.unread@test.local',
      password: pwdHash,
      name: 'Employee A',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_unread',
      tokenVersion: 0,
    });
    const empB = await User.create({
      email: 'empb.unread@test.local',
      password: pwdHash,
      name: 'Employee B',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_unread',
      tokenVersion: 0,
    });
    const viewer = await User.create({
      email: 'viewer.unread@test.local',
      password: pwdHash,
      name: 'Viewer User',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_unread',
      tokenVersion: 0,
    });
    const otherOrgUser = await User.create({
      email: 'other.unread@test.local',
      password: pwdHash,
      name: 'Other Org',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_other',
      tokenVersion: 0,
    });

    const login = async (email) => {
      const r = await api('POST', '/api/auth/login', null, { email, password: 'TestPass123!' });
      assert.equal(r.status, 200);
      return r.json.accessToken;
    };

    const tokenAdmin = await login('admin.unread@test.local');
    const tokenA = await login('empa.unread@test.local');
    const tokenB = await login('empb.unread@test.local');
    const tokenViewer = await login('viewer.unread@test.local');
    const tokenOther = await login('other.unread@test.local');

    // Case 1: No unread messages -> total 0
    let state = await getTotalUnreadForUser(tokenViewer, 'org_unread');
    assert.equal(state.total, 0);
    console.log('PASS Case 1: Initial unread count is 0');

    // Case 2: Employee A sends 3 messages -> total 3
    const convA = `dm_${Math.min(empA.id, viewer.id)}_${Math.max(empA.id, viewer.id)}`;
    for (let i = 1; i <= 3; i++) {
      const r = await api(
        'POST',
        '/api/messages/send',
        tokenA,
        {
          clientTempId: `empA_${i}`,
          conversationId: convA,
          conversationType: 'dm',
          recipientId: String(viewer.id),
          content: `From A #${i}`,
        },
        { 'X-Organization-Id': 'org_unread' }
      );
      assert.equal(r.status, 201);
    }
    state = await getTotalUnreadForUser(tokenViewer, 'org_unread');
    assert.equal(state.total, 3);
    assert.equal(state.map[convA], 3);
    console.log('PASS Case 2: Employee A sends 3 messages -> unread total is 3');

    // Case 7: Duplicate clientTempId does not double-count
    const dupA = await api(
      'POST',
      '/api/messages/send',
      tokenA,
      {
        clientTempId: 'empA_1',
        conversationId: convA,
        conversationType: 'dm',
        recipientId: String(viewer.id),
        content: 'From A #1',
      },
      { 'X-Organization-Id': 'org_unread' }
    );
    assert.equal(dupA.status, 201);
    state = await getTotalUnreadForUser(tokenViewer, 'org_unread');
    assert.equal(state.total, 3);
    console.log('PASS Case 7: Duplicate retry does not inflate unread total');

    // Case 3: Employee B sends 2 messages -> total 5
    const convB = `dm_${Math.min(empB.id, viewer.id)}_${Math.max(empB.id, viewer.id)}`;
    for (let i = 1; i <= 2; i++) {
      const r = await api(
        'POST',
        '/api/messages/send',
        tokenB,
        {
          clientTempId: `empB_${i}`,
          conversationId: convB,
          conversationType: 'dm',
          recipientId: String(viewer.id),
          content: `From B #${i}`,
        },
        { 'X-Organization-Id': 'org_unread' }
      );
      assert.equal(r.status, 201);
    }
    state = await getTotalUnreadForUser(tokenViewer, 'org_unread');
    assert.equal(state.total, 5);
    assert.equal(state.map[convA], 3);
    assert.equal(state.map[convB], 2);
    console.log('PASS Case 3: Employee B sends 2 messages -> unread total is 5');

    // Case 6: Outgoing message from viewer does not increase viewer's unread total
    const outRes = await api(
      'POST',
      '/api/messages/send',
      tokenViewer,
      {
        clientTempId: 'viewer_out_1',
        conversationId: convB,
        conversationType: 'dm',
        recipientId: String(empB.id),
        content: 'Outgoing reply from Viewer',
      },
      { 'X-Organization-Id': 'org_unread' }
    );
    assert.equal(outRes.status, 201);
    state = await getTotalUnreadForUser(tokenViewer, 'org_unread');
    assert.equal(state.total, 5);
    console.log('PASS Case 6: Outgoing messages do not increase unread count');

    // Case 4: Open & read Employee A's messages -> total 2
    const readA = await api('POST', `/api/messages/conversations/${encodeURIComponent(convA)}/read`, tokenViewer, {}, { 'X-Organization-Id': 'org_unread' });
    assert.equal(readA.status, 200);
    state = await getTotalUnreadForUser(tokenViewer, 'org_unread');
    assert.equal(state.total, 2);
    assert.equal(state.map[convA] || 0, 0);
    assert.equal(state.map[convB], 2);
    console.log('PASS Case 4: Reading Employee A drops unread total to 2');

    // Case 5: Read Employee B's messages -> total 0
    const readB = await api('POST', `/api/messages/conversations/${encodeURIComponent(convB)}/read`, tokenViewer, {}, { 'X-Organization-Id': 'org_unread' });
    assert.equal(readB.status, 200);
    state = await getTotalUnreadForUser(tokenViewer, 'org_unread');
    assert.equal(state.total, 0);
    console.log('PASS Case 5: Reading Employee B drops unread total to 0');

    // Case 9 & 14: Unauthorized / deleted messages do not contribute to unread totals
    const convOther = `dm_${Math.min(empA.id, empB.id)}_${Math.max(empA.id, empB.id)}`;
    await api(
      'POST',
      '/api/messages/send',
      tokenA,
      { conversationId: convOther, conversationType: 'dm', recipientId: String(empB.id), content: 'Private A->B' },
      { 'X-Organization-Id': 'org_unread' }
    );
    state = await getTotalUnreadForUser(tokenViewer, 'org_unread');
    assert.equal(state.total, 0);
    assert.ok(!state.convs.some((c) => c.conversationId === convOther));
    const crossOrg = await api('GET', '/api/messages/conversations', tokenOther, null, { 'X-Organization-Id': 'org_unread' });
    assert.equal(crossOrg.status, 403);
    console.log('PASS Cases 9 & 14: Unauthorized & cross-org conversations excluded from unread totals');

    // Case 15: System notification counts remain independent of chat unread counts
    const notifs = await api('GET', '/api/notifications/unread', tokenViewer, null, { 'X-Organization-Id': 'org_unread' });
    assert.equal(notifs.status, 200);
    assert.equal(notifs.json.length, 0);
    console.log('PASS Case 15: System notifications remain independent (0 unread)');

    // Case 16: Deleted sender historical messages still readable (200)
    const delA = await api('DELETE', `/api/teams/${empA.id}`, tokenAdmin, null, { 'X-Organization-Id': 'org_unread' });
    assert.equal(delA.status, 200);
    const histA = await api('GET', `/api/messages/conversations/${encodeURIComponent(convA)}/messages`, tokenViewer, null, { 'X-Organization-Id': 'org_unread' });
    assert.equal(histA.status, 200);
    assert.ok(Array.isArray(histA.json) && histA.json.length >= 3);
    console.log('PASS Case 16: Historical messages from deleted employee preserved (200)');

    // Case 17 (Ram -> Vinay 10-message persistent read-receipt & re-login scenario)
    const ram = await User.create({
      email: 'ram.read@test.local',
      password: pwdHash,
      name: 'Ram',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_unread',
      tokenVersion: 0,
    });
    const vinay = await User.create({
      email: 'vinay.read@test.local',
      password: pwdHash,
      name: 'Vinay',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_unread',
      tokenVersion: 0,
    });
    const tokenRam = await login('ram.read@test.local');
    let tokenVinay = await login('vinay.read@test.local');
    const ramVinayConv = `dm_${Math.min(ram.id, vinay.id)}_${Math.max(ram.id, vinay.id)}`;

    let lastRamMsgId = '';
    for (let i = 1; i <= 10; i++) {
      const r = await api(
        'POST',
        '/api/messages/send',
        tokenRam,
        {
          clientTempId: `ram_msg_${i}`,
          conversationId: ramVinayConv,
          conversationType: 'dm',
          recipientId: String(vinay.id),
          content: `Ram message #${i}`,
        },
        { 'X-Organization-Id': 'org_unread' }
      );
      assert.equal(r.status, 201);
      lastRamMsgId = r.json.message.id;
    }

    let vinayState = await getTotalUnreadForUser(tokenVinay, 'org_unread');
    assert.equal(vinayState.map[ramVinayConv], 10);
    const revBeforeRead = vinayState.convs.find((c) => c.conversationId === ramVinayConv)?.revision;
    assert.ok(Number.isSafeInteger(revBeforeRead) && revBeforeRead >= 10);

    const vinayReadRes = await api(
      'POST',
      `/api/messages/conversations/${encodeURIComponent(ramVinayConv)}/read`,
      tokenVinay,
      { lastReadMessageId: lastRamMsgId },
      { 'X-Organization-Id': 'org_unread' }
    );
    assert.equal(vinayReadRes.status, 200);
    assert.equal(vinayReadRes.json.unreadCount, 0);
    assert.ok(vinayReadRes.json.revision > revBeforeRead);

    // Switch conversation / refresh / re-login -> unread stays 0
    vinayState = await getTotalUnreadForUser(tokenVinay, 'org_unread');
    assert.equal(vinayState.map[ramVinayConv] || 0, 0);
    tokenVinay = await login('vinay.read@test.local');
    vinayState = await getTotalUnreadForUser(tokenVinay, 'org_unread');
    assert.equal(vinayState.map[ramVinayConv] || 0, 0);

    // Ram sends 1 new message -> unread becomes exactly 1
    const rNew = await api(
      'POST',
      '/api/messages/send',
      tokenRam,
      {
        clientTempId: 'ram_msg_11',
        conversationId: ramVinayConv,
        conversationType: 'dm',
        recipientId: String(vinay.id),
        content: 'Ram message #11',
      },
      { 'X-Organization-Id': 'org_unread' }
    );
    assert.equal(rNew.status, 201);
    vinayState = await getTotalUnreadForUser(tokenVinay, 'org_unread');
    assert.equal(vinayState.map[ramVinayConv], 1);
    console.log('PASS Case 17: Ram->Vinay 10-message read persistence, re-login, and +1 new message verified');

    console.log('ALL UNREAD SYNC E2E TESTS PASSED');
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
  console.error('UNREAD SYNC E2E FAILED:', err);
  process.exit(1);
});
