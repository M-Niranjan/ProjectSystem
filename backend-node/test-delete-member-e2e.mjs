import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const PORT = 8097;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.resolve('./test_delete_member.sqlite');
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
      JWT_SECRET: 'TestSecretKeyForDeleteMemberSuite_32CharsMinimum!',
      ADMIN_SEED_PASSWORD: 'SeedAdminPassword123!',
      ADMIN_EMAIL: 'primary.admin@test.local',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth();
    const { sequelize } = await import('./dist/config/database.js');
    const { User, Role, Project, Task, Comment, Notification } = await import('./dist/models/index.js');
    await sequelize.authenticate();

    const pwdHash = await bcrypt.hash('TestPass123!', 10);
    const primaryAdmin = await User.findOne({ where: { email: 'primary.admin@test.local' } });
    assert.ok(primaryAdmin, 'Seeded primaryAdmin should exist');
    primaryAdmin.organizationId = 'org_a';
    await primaryAdmin.save();
    const adminA = await User.create({
      email: 'admin.a@test.local',
      password: pwdHash,
      name: 'Admin A',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_a',
      tokenVersion: 0,
    });
    const leadA = await User.create({
      email: 'lead.a@test.local',
      password: pwdHash,
      name: 'Lead A',
      role: Role.ROLE_MANAGER,
      status: 'active',
      organizationId: 'org_a',
      tokenVersion: 0,
    });
    const empWithData = await User.create({
      email: 'emp.data@test.local',
      password: pwdHash,
      name: 'Emp With Data',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_a',
      tokenVersion: 0,
    });
    const bulk1 = await User.create({
      email: 'bulk1@test.local',
      password: pwdHash,
      name: 'Bulk One',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_a',
      tokenVersion: 0,
    });
    const bulk2 = await User.create({
      email: 'bulk2@test.local',
      password: pwdHash,
      name: 'Bulk Two',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_a',
      tokenVersion: 0,
    });
    const inactiveEmp = await User.create({
      email: 'inactive.emp@test.local',
      password: pwdHash,
      name: 'Inactive Emp',
      role: Role.ROLE_EMPLOYEE,
      status: 'deactivated',
      organizationId: 'org_a',
      tokenVersion: 0,
    });
    const disabledAdmin = await User.create({
      email: 'disabled.admin@test.local',
      password: pwdHash,
      name: 'Disabled Admin',
      role: Role.ROLE_ADMIN,
      status: 'deactivated',
      organizationId: 'org_a',
      tokenVersion: 0,
    });
    const adminB = await User.create({
      email: 'admin.b@test.local',
      password: pwdHash,
      name: 'Admin B',
      role: Role.ROLE_ADMIN,
      status: 'active',
      organizationId: 'org_b',
      tokenVersion: 0,
    });
    const empB = await User.create({
      email: 'emp.b@test.local',
      password: pwdHash,
      name: 'Emp B',
      role: Role.ROLE_EMPLOYEE,
      status: 'active',
      organizationId: 'org_b',
      tokenVersion: 0,
    });

    // Attach owned project, assigned task, comment, and notification to empWithData
    const proj = await Project.create({
      name: 'Owned By Emp Project',
      ownerId: empWithData.id,
      organizationId: 'org_a',
    });
    const task = await Task.create({
      title: 'Assigned & Created Task',
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      projectId: proj.id,
      assigneeId: empWithData.id,
      creatorId: empWithData.id,
    });
    await Comment.create({ content: 'Work update', taskId: task.id, userId: empWithData.id });
    await Notification.create({
      notificationId: 'notif_del_test_1',
      recipientId: empWithData.id,
      recipientUid: String(empWithData.id),
      organizationId: 'org_a',
      type: 'TASK_ASSIGNED',
      title: 'Test',
      message: 'Test',
    });

    const login = async (email) => {
      const r = await api('POST', '/api/auth/login', null, { email, password: 'TestPass123!' });
      assert.equal(r.status, 200, `Login failed for ${email}: ${r.text}`);
      return r.json.accessToken;
    };

    const tokenAdminA = await login('admin.a@test.local');
    const tokenLeadA = await login('lead.a@test.local');
    const tokenAdminB = await login('admin.b@test.local');
    const tokenEmpWithData = await login('emp.data@test.local');

    // 1. Team Leader / Employee cannot delete members (403)
    const leadDel = await api('DELETE', `/api/teams/${empWithData.id}`, tokenLeadA, null, { 'X-Organization-Id': 'org_a' });
    assert.equal(leadDel.status, 403);
    console.log('PASS: Non-admin (Team Leader) blocked from deleting members (403)');

    // 2. Cross-organization deletion blocked (Admin B trying to delete empWithData in org_a)
    const crossDel = await api('DELETE', `/api/teams/${empWithData.id}`, tokenAdminB, null, { 'X-Organization-Id': 'org_b' });
    assert.equal(crossDel.status, 403);
    console.log('PASS: Cross-organization deletion blocked (403)');

    // 3. Self-deletion & primary admin deletion blocked (400)
    const selfDel = await api('DELETE', `/api/teams/${adminA.id}`, tokenAdminA, null, { 'X-Organization-Id': 'org_a' });
    assert.equal(selfDel.status, 400);
    const primaryDel = await api('DELETE', `/api/teams/${primaryAdmin.id}`, tokenAdminA, null, { 'X-Organization-Id': 'org_a' });
    assert.equal(primaryDel.status, 400);
    console.log('PASS: Self-deletion and primary administrator deletion blocked (400)');

    // 4. Delete employee with assigned project, task, comment, notification
    const delEmpRes = await api('DELETE', `/api/teams/${empWithData.id}`, tokenAdminA, null, { 'X-Organization-Id': 'org_a' });
    assert.equal(delEmpRes.status, 200, `Expected 200 deleting empWithData, got ${delEmpRes.status}: ${delEmpRes.text}`);
    assert.ok(delEmpRes.json.correlationId, 'Expected correlationId in delete response');
    assert.ok(delEmpRes.json.jobId, 'Expected jobId in delete response');
    assert.ok(Array.isArray(delEmpRes.json.stages) && delEmpRes.json.stages.length >= 4, 'Expected stage timings');
    const jobCheck = await api('GET', `/api/teams/deletion-jobs/${delEmpRes.json.jobId}`, tokenAdminA, null, { 'X-Organization-Id': 'org_a' });
    assert.equal(jobCheck.status, 200);
    assert.equal(jobCheck.json.status, 'COMPLETED');
    console.log(`PASS: Deletion correlationId=${delEmpRes.json.correlationId} totalDurationMs=${delEmpRes.json.totalDurationMs}ms stages=${delEmpRes.json.stages.map(s=>`${s.stage}:${s.durationMs}ms`).join(',')}`);

    // Verify old session of deleted employee is rejected (401)
    const oldSessionCheck = await api('GET', '/api/users/profile', tokenEmpWithData);
    assert.equal(oldSessionCheck.status, 401);

    // Verify project and task history are preserved & ownership reassigned to adminA
    const preservedProj = await Project.findByPk(proj.id);
    const preservedTask = await Task.findByPk(task.id);
    assert.ok(preservedProj, 'Project must be preserved');
    assert.equal(preservedProj.ownerId, adminA.id, 'Project ownerId reassigned to deleting admin');
    assert.ok(preservedTask, 'Task must be preserved');
    assert.equal(preservedTask.assigneeId, null, 'Task assigneeId cleared');
    assert.equal(preservedTask.creatorId, adminA.id, 'Task creatorId reassigned to deleting admin');
    console.log('PASS: Employee with projects/tasks deleted cleanly while preserving project & task history');

    // 5. Idempotent retry on already-deleted account returns 200
    const retryDel = await api('DELETE', `/api/teams/${empWithData.id}`, tokenAdminA, null, { 'X-Organization-Id': 'org_a' });
    assert.equal(retryDel.status, 200);
    assert.equal(retryDel.json.alreadyDeleted, true);
    console.log('PASS: Idempotent retry on already-deleted account returns 200');

    // 6. Delete Team Leader & Inactive Employee
    const delLead = await api('DELETE', `/api/teams/${leadA.id}`, tokenAdminA, null, { 'X-Organization-Id': 'org_a' });
    assert.equal(delLead.status, 200);
    const delInactive = await api('DELETE', `/api/teams/${inactiveEmp.id}`, tokenAdminA, null, { 'X-Organization-Id': 'org_a' });
    assert.equal(delInactive.status, 200);
    console.log('PASS: Team Leader and inactive/deactivated employee deleted cleanly (200)');

    // 6b. Disabled administrator login/access rejected (403) & employee deletion rejected (403)
    const disabledLogin = await api('POST', '/api/auth/login', null, { email: 'disabled.admin@test.local', password: 'TestPass123!' });
    assert.equal(disabledLogin.status, 403);
    const empToken = await login('bulk1@test.local');
    const empDel = await api('DELETE', `/api/teams/${bulk2.id}`, empToken, null, { 'X-Organization-Id': 'org_a' });
    assert.equal(empDel.status, 403);
    console.log('PASS: Disabled admin rejected (403) and unauthorized employee deletion rejected (403)');

    // 7. Bulk delete with partial cross-org failure returns 207 and deletes only authorized users
    const bulkRes = await api(
      'POST',
      '/api/teams/bulk-delete',
      tokenAdminA,
      {
        users: [
          { id: String(bulk1.id), email: bulk1.email },
          { id: String(empB.id), email: empB.email }, // cross-org -> 403
          { id: String(bulk2.id), email: bulk2.email },
        ],
      },
      { 'X-Organization-Id': 'org_a' }
    );
    assert.equal(bulkRes.status, 207, `Expected 207 for partial bulk delete, got ${bulkRes.status}: ${bulkRes.text}`);
    assert.equal(bulkRes.json.deletedCount, 2);
    assert.equal(bulkRes.json.failedCount, 1);
    assert.ok(await User.findByPk(empB.id), 'Cross-org user empB must NOT be deleted');
    assert.equal(await User.findByPk(bulk1.id), null, 'bulk1 must be deleted');
    assert.equal(await User.findByPk(bulk2.id), null, 'bulk2 must be deleted');
    console.log('PASS: Bulk deletion with per-user status & partial failure (207) verified');

    console.log('ALL DELETE MEMBER E2E TESTS PASSED');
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
  console.error('DELETE MEMBER E2E TEST FAILED:', err);
  process.exit(1);
});
