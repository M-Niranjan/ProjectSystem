import assert from 'node:assert/strict';

process.env.FIREBASE_SERVICE_ACCOUNT_PATH = './no-firebase.json';
process.env.JWT_SECRET = 'TestSecretKeyForPresenceAuthSuite_32CharsMinimum!';

const { authenticateToken, verifyAuthToken } = await import('./dist/middleware/auth.js');
const { FirebaseAdminService } = await import('./dist/config/firebaseAdmin.js');

const run = async () => {
  const mockDocs = {
    uid_offline_active_admin: {
      uid: 'uid_offline_active_admin',
      email: 'offline.admin@test.local',
      name: 'Offline Active Admin',
      active: true,
      role: 'ROLE_ADMIN',
      status: 'offline',
      isOnline: false,
      organizationId: 'org_default',
    },
    uid_online_disabled_admin: {
      uid: 'uid_online_disabled_admin',
      email: 'disabled.admin@test.local',
      name: 'Online Disabled Admin',
      active: false,
      role: 'ROLE_ADMIN',
      status: 'online',
      isOnline: true,
      organizationId: 'org_default',
    },
    uid_deactivated_status_admin: {
      uid: 'uid_deactivated_status_admin',
      email: 'deact.admin@test.local',
      name: 'Deactivated Status Admin',
      active: true,
      role: 'ROLE_ADMIN',
      status: 'deactivated',
      isOnline: false,
      organizationId: 'org_default',
    },
  };

  FirebaseAdminService.verifyIdToken = async (token) => ({
    uid: token,
    email: mockDocs[token].email,
    name: mockDocs[token].name,
  });
  FirebaseAdminService.getFirestoreUserDoc = async (uid) => mockDocs[uid] || null;

  const invokeAuth = async (token) => {
    const req = { headers: { authorization: `Bearer ${token}` } };
    let statusCode = 200;
    let body = null;
    let nextCalled = false;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
    };
    await authenticateToken(req, res, () => {
      nextCalled = true;
    });
    return { statusCode, body, nextCalled, user: req.user };
  };

  // 1. Active admin with status: 'offline', isOnline: false, active: true MUST succeed
  const resOffline = await invokeAuth('uid_offline_active_admin');
  assert.equal(resOffline.nextCalled, true, `Offline active admin should pass auth: ${JSON.stringify(resOffline)}`);
  assert.equal(resOffline.user.role, 'ROLE_ADMIN');
  assert.equal(resOffline.user.organizationId, 'org_default');
  const verifiedOffline = await verifyAuthToken('uid_offline_active_admin');
  assert.ok(verifiedOffline, 'verifyAuthToken must accept active admin with offline presence');
  console.log('PASS: Active admin with status=offline & isOnline=false authenticated cleanly');

  // 2. Disabled admin with active: false MUST be rejected (403) even if status=online
  const resDisabled = await invokeAuth('uid_online_disabled_admin');
  assert.equal(resDisabled.nextCalled, false);
  assert.equal(resDisabled.statusCode, 403);
  assert.equal(await verifyAuthToken('uid_online_disabled_admin'), null);
  console.log('PASS: Disabled admin with active=false rejected (403)');

  // 3. Deactivated admin with status='deactivated' MUST be rejected (403)
  const resDeact = await invokeAuth('uid_deactivated_status_admin');
  assert.equal(resDeact.nextCalled, false);
  assert.equal(resDeact.statusCode, 403);
  assert.equal(await verifyAuthToken('uid_deactivated_status_admin'), null);
  console.log('PASS: Deactivated admin with status=deactivated rejected (403)');

  console.log('ALL PRESENCE VS ACTIVATION AUTH TESTS PASSED');
};

run().catch((err) => {
  console.error('PRESENCE AUTH TEST FAILED:', err);
  process.exit(1);
});
