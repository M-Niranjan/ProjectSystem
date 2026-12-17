import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const PORT = 8096;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.resolve('./test_comm_runtime.sqlite');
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
      JWT_SECRET: 'TestSecretKeyForCommRuntimeSuite_32CharsMinimum!',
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
      email: 'admin.comm@test.local',
      password: pwdHash,
      name: 'Admin Comm',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_comm',
      tokenVersion: 0,
    });
    const emp1 = await User.create({
      email: 'emp1.comm@test.local',
      password: pwdHash,
      name: 'Emp One',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_comm',
      tokenVersion: 0,
    });
    const emp2 = await User.create({
      email: 'emp2.comm@test.local',
      password: pwdHash,
      name: 'Emp Two',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_comm',
      tokenVersion: 0,
    });

    const login = async (email) => {
      const r = await api('POST', '/api/auth/login', null, { email, password: 'TestPass123!' });
      assert.equal(r.status, 200, `Login failed for ${email}: ${r.text}`);
      return r.json.accessToken;
    };

    const tokenAdmin = await login('admin.comm@test.local');
    const tokenEmp1 = await login('emp1.comm@test.local');
    const tokenEmp2 = await login('emp2.comm@test.local');

    // 1. Send DM via REST from emp1 -> emp2 with clientTempId idempotency
    const dmConvId = `dm_${Math.min(emp1.id, emp2.id)}_${Math.max(emp1.id, emp2.id)}`;
    const idemKey = 'idem_test_msg_1';
    const sendRes = await api(
      'POST',
      '/api/messages/send',
      tokenEmp1,
      {
        clientTempId: idemKey,
        conversationId: dmConvId,
        conversationType: 'dm',
        receiverId: String(emp2.id),
        recipientId: String(emp2.id),
        content: 'Hello from Emp One before deletion!',
      },
      { 'X-Organization-Id': 'org_comm' }
    );
    assert.ok(sendRes.status === 200 || sendRes.status === 201, `Send DM failed: ${sendRes.status} ${sendRes.text}`);
    const convId = sendRes.json.conversationId || sendRes.json.message?.conversationId || dmConvId;
    const msgId = sendRes.json.id || sendRes.json.message?.id;
    const msgStatus = sendRes.json.status || sendRes.json.message?.status;
    assert.ok(convId && msgId, 'Expected conversationId and message id');
    assert.equal(msgStatus, 'sent', 'Initial offline recipient status should be sent');

    const dupRes = await api(
      'POST',
      '/api/messages/send',
      tokenEmp1,
      {
        clientTempId: idemKey,
        conversationId: dmConvId,
        conversationType: 'dm',
        receiverId: String(emp2.id),
        recipientId: String(emp2.id),
        content: 'Hello from Emp One before deletion!',
      },
      { 'X-Organization-Id': 'org_comm' }
    );
    assert.ok(dupRes.status === 200 || dupRes.status === 201);
    const dupId = dupRes.json.id || dupRes.json.message?.id;
    assert.equal(dupId, msgId, 'Duplicate clientTempId must return same message ID');
    console.log('PASS: DM sent via REST + clientTempId idempotency verified', { convId, msgId });

    // 2. Emp2 connects via Socket.IO and tests SENT -> DELIVERED -> READ lifecycle
    const { io } = await import('../frontend/node_modules/socket.io-client/build/esm/index.js');
    const socketEmp2 = io(BASE_URL, {
      auth: { token: tokenEmp2, organizationId: 'org_comm' },
      transports: ['websocket', 'polling'],
    });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Socket.IO connect timeout')), 5000);
      socketEmp2.on('connect', () => { clearTimeout(t); resolve(); });
      socketEmp2.on('connect_error', (err) => { clearTimeout(t); reject(err); });
    });
    console.log('PASS: Socket.IO WebSocket connected cleanly');
    socketEmp2.disconnect();

    // Delivery ack by emp2
    const delivRes = await api(
      'POST',
      '/api/messages/delivered',
      tokenEmp2,
      { conversationId: convId, messageIds: [msgId] },
      { 'X-Organization-Id': 'org_comm' }
    );
    assert.equal(delivRes.status, 200);
    const infoAfterDeliv = await api('GET', `/api/messages/${encodeURIComponent(msgId)}/info`, tokenEmp1, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(infoAfterDeliv.status, 200);
    assert.equal(infoAfterDeliv.json.status, 'delivered');

    // Sender cannot mark own message as read
    await api('POST', `/api/messages/conversations/${encodeURIComponent(convId)}/read`, tokenEmp1, {}, { 'X-Organization-Id': 'org_comm' });
    const infoAfterSenderRead = await api('GET', `/api/messages/${encodeURIComponent(msgId)}/info`, tokenEmp1, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(infoAfterSenderRead.json.status, 'delivered', 'Sender read call must not advance status to read');

    // Recipient marks conversation read -> status becomes read
    const readRes = await api('POST', `/api/messages/conversations/${encodeURIComponent(convId)}/read`, tokenEmp2, {}, { 'X-Organization-Id': 'org_comm' });
    assert.equal(readRes.status, 200);
    const infoAfterRead = await api('GET', `/api/messages/${encodeURIComponent(msgId)}/info`, tokenEmp1, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(infoAfterRead.json.status, 'read');
    console.log('PASS: SENT -> DELIVERED -> READ lifecycle verified');

    // 3. Message interactions: edit, react, star, pin, and pagination
    const editRes = await api('PUT', `/api/messages/${encodeURIComponent(msgId)}/edit`, tokenEmp1, { content: 'Edited message text' }, { 'X-Organization-Id': 'org_comm' });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.json.isEdited, true);

    const forbiddenEdit = await api('PUT', `/api/messages/${encodeURIComponent(msgId)}/edit`, tokenEmp2, { content: 'Hijack' }, { 'X-Organization-Id': 'org_comm' });
    assert.equal(forbiddenEdit.status, 403);

    const reactRes = await api('POST', `/api/messages/${encodeURIComponent(msgId)}/react`, tokenEmp2, { emoji: '👍' }, { 'X-Organization-Id': 'org_comm' });
    assert.equal(reactRes.status, 200);
    const starRes = await api('POST', `/api/messages/${encodeURIComponent(msgId)}/star`, tokenEmp2, {}, { 'X-Organization-Id': 'org_comm' });
    assert.equal(starRes.status, 200);
    const pinMsgRes = await api('POST', `/api/messages/${encodeURIComponent(msgId)}/pin`, tokenEmp2, {}, { 'X-Organization-Id': 'org_comm' });
    assert.equal(pinMsgRes.status, 200);

    // Send 2 more messages to test cursor pagination (limit=2 + X-Has-More + before)
    const send2 = await api('POST', '/api/messages/send', tokenEmp1, { conversationId: dmConvId, conversationType: 'dm', receiverId: String(emp2.id), recipientId: String(emp2.id), content: 'Msg 2' }, { 'X-Organization-Id': 'org_comm' });
    const send3 = await api('POST', '/api/messages/send', tokenEmp1, { conversationId: dmConvId, conversationType: 'dm', receiverId: String(emp2.id), recipientId: String(emp2.id), content: 'Msg 3' }, { 'X-Organization-Id': 'org_comm' });
    assert.equal(send2.status, 201);
    assert.equal(send3.status, 201);

    const page1 = await api('GET', `/api/messages/conversations/${encodeURIComponent(convId)}/messages?limit=2`, tokenEmp2, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(page1.status, 200);
    assert.equal(page1.headers.get('x-has-more'), 'true');
    assert.equal(page1.json.length, 2);

    const page2 = await api('GET', `/api/messages/conversations/${encodeURIComponent(convId)}/messages?limit=2&before=${encodeURIComponent(page1.json[0].createdAt)}`, tokenEmp2, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(page2.status, 200);
    assert.ok(page2.json.length >= 1);
    console.log('PASS: Edit, react, star, pin, and cursor pagination (X-Has-More) verified');

    // 4. Conversation pin, unread, mute, archive, and delete modes
    const pinConvRes = await api('POST', `/api/messages/conversations/${encodeURIComponent(convId)}/pin`, tokenEmp2, {}, { 'X-Organization-Id': 'org_comm' });
    assert.equal(pinConvRes.status, 200);
    const unreadConvRes = await api('POST', `/api/messages/conversations/${encodeURIComponent(convId)}/unread`, tokenEmp2, {}, { 'X-Organization-Id': 'org_comm' });
    assert.equal(unreadConvRes.status, 200);
    const muteConvRes = await api('POST', `/api/messages/conversations/${encodeURIComponent(convId)}/mute`, tokenEmp2, { duration: '8h' }, { 'X-Organization-Id': 'org_comm' });
    assert.equal(muteConvRes.status, 200);
    assert.equal(muteConvRes.json.muteDuration, '8h');
    const archiveConvRes = await api('POST', `/api/messages/conversations/${encodeURIComponent(convId)}/archive`, tokenEmp2, {}, { 'X-Organization-Id': 'org_comm' });
    assert.equal(archiveConvRes.status, 200);

    // Clear Chat for emp2 preserves emp1's message history
    const clearChatRes = await api('POST', `/api/messages/conversations/${encodeURIComponent(convId)}/clear`, tokenEmp2, {}, { 'X-Organization-Id': 'org_comm' });
    assert.equal(clearChatRes.status, 200);
    const msgsEmp2AfterClear = await api('GET', `/api/messages/conversations/${encodeURIComponent(convId)}/messages`, tokenEmp2, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(msgsEmp2AfterClear.status, 200);
    assert.equal(msgsEmp2AfterClear.json.length, 0, 'Cleared chat must be empty for emp2');
    const msgsEmp1AfterClear = await api('GET', `/api/messages/conversations/${encodeURIComponent(convId)}/messages`, tokenEmp1, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(msgsEmp1AfterClear.status, 200);
    assert.ok(msgsEmp1AfterClear.json.length >= 1, 'Clear Chat must preserve emp1 conversation history');

    const msg2Id = send2.json.id || send2.json.message?.id;
    const msg3Id = send3.json.id || send3.json.message?.id;
    const delMeRes = await api('DELETE', `/api/messages/${encodeURIComponent(msg2Id)}?mode=me`, tokenEmp2, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(delMeRes.status, 200);
    const forbiddenDelEveryone = await api('DELETE', `/api/messages/${encodeURIComponent(msg3Id)}?mode=everyone`, tokenEmp2, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(forbiddenDelEveryone.status, 403);
    const delEveryoneRes = await api('DELETE', `/api/messages/${encodeURIComponent(msg3Id)}?mode=everyone`, tokenEmp1, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(delEveryoneRes.status, 200);
    console.log('PASS: Conversation pin/unread/mute/archive & delete modes verified');

    // 3. Delete emp1 and verify historical messages remain accessible to emp2 without crashing
    const delRes = await api('DELETE', `/api/teams/${emp1.id}`, tokenAdmin, null, { 'X-Organization-Id': 'org_comm' });
    assert.equal(delRes.status, 200);

    const msgsAfter = await api(
      'GET',
      `/api/messages/conversations/${encodeURIComponent(convId)}/messages`,
      tokenEmp2,
      null,
      { 'X-Organization-Id': 'org_comm' }
    );
    assert.equal(msgsAfter.status, 200);
    console.log('PASS: Historical messages endpoint remains 200 after sender deletion');

    // 4. Cross-org conversation access rejected
    const adminOther = await User.create({
      email: 'admin.other@test.local',
      password: pwdHash,
      name: 'Other Admin',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_other',
      tokenVersion: 0,
    });
    const tokenOther = await login('admin.other@test.local');
    const crossMsgs = await api(
      'GET',
      `/api/messages/conversations/${encodeURIComponent(convId)}/messages`,
      tokenOther,
      null,
      { 'X-Organization-Id': 'org_comm' }
    );
    assert.equal(crossMsgs.status, 403);
    console.log('PASS: Cross-org conversation access rejected (403)');

    console.log('ALL COMMUNICATION RUNTIME TESTS PASSED');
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
  console.error('COMMUNICATION RUNTIME TEST FAILED:', err);
  process.exit(1);
});
