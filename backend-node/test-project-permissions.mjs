import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import express from 'express';

process.env.FIREBASE_SERVICE_ACCOUNT_PATH = './no-firebase.json';
process.env.JWT_SECRET = 'TestSecretKeyForProjectPerms_32CharsMinimum!';
process.env.SQLITE_PATH = ':memory:';

const { sequelize } = await import('./dist/config/database.js');
const { User, Role } = await import('./dist/models/index.js');
const projectRoutesMod = await import('./dist/routes/projectRoutes.js');
const projectRoutes = projectRoutesMod.default?.default || projectRoutesMod.default;

const run = async () => {
  await sequelize.sync({ force: true });

  const admin = await User.create({
    email: 'admin.proj@test.local',
    name: 'Admin Proj',
    role: Role.ROLE_ADMIN,
    status: 'active',
    organizationId: 'org_proj',
    password: 'x',
  });

  const manager = await User.create({
    email: 'lead.proj@test.local',
    name: 'Team Lead Proj',
    role: Role.ROLE_MANAGER,
    status: 'active',
    organizationId: 'org_proj',
    password: 'x',
  });

  const employee = await User.create({
    email: 'emp.proj@test.local',
    name: 'Emp Proj',
    role: Role.ROLE_EMPLOYEE,
    status: 'active',
    organizationId: 'org_proj',
    password: 'x',
  });

  const sign = (u) =>
    jwt.sign(
      { id: u.id, email: u.email, role: u.role, organizationId: u.organizationId, tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

  const app = express();
  app.use(express.json());
  app.use('/api/projects', projectRoutes);

  const server = app.listen(0);
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/api/projects`;

  try {
    // 1. Unauthenticated denied
    const unauthRes = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Unauth Project' }),
    });
    assert.equal(unauthRes.status, 401);
    console.log('PASS: Unauthenticated project creation rejected (401)');

    // 2. Employee denied
    const empRes = await fetch(base, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sign(employee)}`,
        'X-Organization-Id': 'org_proj',
      },
      body: JSON.stringify({ name: 'Emp Project' }),
    });
    assert.equal(empRes.status, 403);
    console.log('PASS: Employee project creation rejected (403)');

    // 3. Team Leader (ROLE_MANAGER) allowed
    const leadRes = await fetch(base, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sign(manager)}`,
        'X-Organization-Id': 'org_proj',
      },
      body: JSON.stringify({ name: 'Team Lead Portfolio Project', status: 'ACTIVE', priority: 'HIGH' }),
    });
    assert.equal(leadRes.status, 201);
    const leadProject = await leadRes.json();
    assert.equal(leadProject.name, 'Team Lead Portfolio Project');
    assert.equal(leadProject.organizationId, 'org_proj');
    console.log('PASS: Team Leader (ROLE_MANAGER) project creation succeeded (201)');

    // 4. Admin allowed
    const adminRes = await fetch(base, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sign(admin)}`,
        'X-Organization-Id': 'org_proj',
      },
      body: JSON.stringify({ name: 'Admin Portfolio Project' }),
    });
    assert.equal(adminRes.status, 201);
    console.log('PASS: Admin (ROLE_ADMIN) project creation succeeded (201)');

    // 5. Firebase-authenticated Team Leader (no SQLite user row -> synthetic id=900000) allowed without FK failure
    const { FirebaseAdminService } = await import('./dist/config/firebaseAdmin.js');
    FirebaseAdminService.verifyIdToken = async () => ({
      uid: 'fb_lead_uid_123',
      email: 'fb.lead@test.local',
      name: 'Firebase Team Lead',
    });
    FirebaseAdminService.getFirestoreUserDoc = async () => ({
      uid: 'fb_lead_uid_123',
      email: 'fb.lead@test.local',
      name: 'Firebase Team Lead',
      role: 'ROLE_MANAGER',
      active: true,
      organizationId: 'org_proj',
    });
    const fbLeadRes = await fetch(base, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer mock_firebase_id_token_for_lead',
        'X-Organization-Id': 'org_proj',
      },
      body: JSON.stringify({ name: 'Firebase Team Lead Project' }),
    });
    assert.equal(fbLeadRes.status, 201);
    const fbLeadProj = await fbLeadRes.json();
    assert.equal(fbLeadProj.name, 'Firebase Team Lead Project');
    console.log('PASS: Firebase-only Team Leader (synthetic id=900000) project creation succeeded (201)');

    // 6. Create 3 projects in same org (2 with identical names) & verify all 3 distinct IDs persist on GET
    const p1Res = await fetch(base, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sign(manager)}`,
        'X-Organization-Id': 'org_proj',
      },
      body: JSON.stringify({ name: 'Identical Alpha Project' }),
    });
    const p2Res = await fetch(base, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sign(manager)}`,
        'X-Organization-Id': 'org_proj',
      },
      body: JSON.stringify({ name: 'Identical Alpha Project' }),
    });
    const p3Res = await fetch(base, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sign(admin)}`,
        'X-Organization-Id': 'org_proj',
      },
      body: JSON.stringify({ name: 'Distinct Beta Project' }),
    });
    assert.equal(p1Res.status, 201);
    assert.equal(p2Res.status, 201);
    assert.equal(p3Res.status, 201);
    const p1 = await p1Res.json();
    const p2 = await p2Res.json();
    const p3 = await p3Res.json();
    assert.notEqual(String(p1.id), String(p2.id));
    assert.notEqual(String(p2.id), String(p3.id));

    const listAdminRes = await fetch(base, {
      headers: { Authorization: `Bearer ${sign(admin)}`, 'X-Organization-Id': 'org_proj' },
    });
    assert.equal(listAdminRes.status, 200);
    const adminList = await listAdminRes.json();
    const ids = new Set(adminList.map((x) => String(x.id)));
    assert.ok(ids.has(String(p1.id)) && ids.has(String(p2.id)) && ids.has(String(p3.id)));
    console.log('PASS: 3 synthetic projects (including 2 identical names) persisted with distinct IDs');

    console.log('ALL PROJECT PERMISSION TESTS PASSED');
  } finally {
    server.closeAllConnections?.();
    server.close();
    await sequelize.close();
  }
};

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
