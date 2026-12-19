/**
 * Firestore Security Rules Emulator Acceptance Test Suite
 *
 * Run inside Firebase Emulator:
 *   npx firebase-tools emulators:exec --only firestore --project demo-pms-security-test "node backend-node/test-firestore-rules.mjs"
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = async () => {
  const testing = await import('@firebase/rules-unit-testing');
  const { initializeTestEnvironment, assertFails, assertSucceeds } = testing;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rulesPath = path.resolve(__dirname, '..', 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  const testEnv = await initializeTestEnvironment({
    projectId: 'demo-pms-security-test',
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8085,
    },
  });

  let passed = 0;
  let failed = 0;
  const check = async (name, fn) => {
    try {
      await fn();
      passed++;
      console.log(`PASS: ${name}`);
    } catch (err) {
      failed++;
      console.error(`FAIL: ${name}`, err);
    }
  };

  try {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.collection('users').doc('admin_a').set({ uid: 'admin_a', role: 'ROLE_ADMIN', organizationId: 'org_a', active: true, status: 'active' });
      await db.collection('users').doc('lead_a').set({ uid: 'lead_a', role: 'ROLE_MANAGER', organizationId: 'org_a', active: true, status: 'active' });
      await db.collection('users').doc('emp_a').set({ uid: 'emp_a', role: 'ROLE_EMPLOYEE', organizationId: 'org_a', active: true, status: 'active' });
      await db.collection('users').doc('revoked_a').set({ uid: 'revoked_a', role: 'ROLE_EMPLOYEE', organizationId: 'org_a', active: true, status: 'active' });
      await db.collection('users').doc('deleted_mem_a').set({ uid: 'deleted_mem_a', role: 'ROLE_EMPLOYEE', organizationId: 'org_a', active: true, status: 'active' });
      await db.collection('users').doc('inactive_a').set({ uid: 'inactive_a', role: 'ROLE_EMPLOYEE', organizationId: 'org_a', active: false, status: 'deactivated' });
      await db.collection('users').doc('emp_b').set({ uid: 'emp_b', role: 'ROLE_EMPLOYEE', organizationId: 'org_b', active: true, status: 'active' });

      await db.collection('organizationMembers').doc('org_a_admin_a').set({ organizationId: 'org_a', userId: 'admin_a', roleCode: 'ROLE_ADMIN', status: 'active', active: true });
      await db.collection('organizationMembers').doc('org_a_lead_a').set({ organizationId: 'org_a', userId: 'lead_a', roleCode: 'ROLE_MANAGER', status: 'active', active: true });
      await db.collection('organizationMembers').doc('org_a_emp_a').set({ organizationId: 'org_a', userId: 'emp_a', roleCode: 'ROLE_EMPLOYEE', status: 'active', active: true });
      await db.collection('organizationMembers').doc('org_a_revoked_a').set({ organizationId: 'org_a', userId: 'revoked_a', roleCode: 'ROLE_EMPLOYEE', status: 'revoked', active: false });
      await db.collection('organizationMembers').doc('org_b_emp_b').set({ organizationId: 'org_b', userId: 'emp_b', roleCode: 'ROLE_EMPLOYEE', status: 'active', active: true });

      await db.collection('projects').doc('proj_a').set({ organizationId: 'org_a', name: 'Project A', ownerId: 'admin_a' });
      await db.collection('tasks').doc('task_a').set({ organizationId: 'org_a', assigneeId: 'emp_a', creatorId: 'lead_a', status: 'TODO', progress: 0, title: 'Task A' });
      await db.collection('notifications').doc('notif_a').set({
        recipientUid: 'emp_a',
        organizationId: 'org_a',
        isRead: false,
        title: 'Test',
        message: 'Hello',
        createdAt: new Date().toISOString(),
      });
      await db.collection('conversations').doc('dm_1').set({
        organizationId: 'org_a',
        type: 'dm',
        participantIds: ['admin_a', 'emp_a'],
      });
      await db.collection('messages').doc('msg_1').set({
        conversationId: 'dm_1',
        organizationId: 'org_a',
        senderId: 'admin_a',
        text: 'Hi',
      });
      await db.collection('calls').doc('call_1').set({
        callerId: 'emp_a',
        receiverId: 'admin_a',
        participants: ['emp_a', 'admin_a'],
        organizationId: 'org_a',
        status: 'ringing',
      });
    });

    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const adminADb = testEnv.authenticatedContext('admin_a').firestore();
    const leadADb = testEnv.authenticatedContext('lead_a').firestore();
    const empADb = testEnv.authenticatedContext('emp_a').firestore();
    const revokedADb = testEnv.authenticatedContext('revoked_a').firestore();
    const deletedMemADb = testEnv.authenticatedContext('deleted_mem_a').firestore();
    const inactiveADb = testEnv.authenticatedContext('inactive_a').firestore();
    const empBDb = testEnv.authenticatedContext('emp_b').firestore();

    await check('1. Unauthenticated access denied', async () => {
      await assertFails(unauthDb.collection('notifications').doc('notif_a').get());
    });
    await check('2. Deactivated user access denied', async () => {
      await assertFails(inactiveADb.collection('projects').doc('proj_a').get());
    });
    await check('3. Revoked membership cannot restore access via user.organizationId', async () => {
      await assertFails(revokedADb.collection('projects').doc('proj_a').get());
    });
    await check('4. Deleted/missing membership cannot restore access via user.organizationId', async () => {
      await assertFails(deletedMemADb.collection('projects').doc('proj_a').get());
    });
    await check('5. Direct client deletion of organizationMembers denied', async () => {
      await assertFails(adminADb.collection('organizationMembers').doc('org_a_emp_a').delete());
    });
    await check('6. Unauthorized cross-organization access denied', async () => {
      await assertFails(empBDb.collection('projects').doc('proj_a').get());
      await assertFails(empBDb.collection('notifications').doc('notif_a').get());
    });
    await check('7. Employees cannot bypass task approval or create pre-completed tasks', async () => {
      await assertFails(empADb.collection('tasks').doc('task_a').update({ status: 'COMPLETED' }));
      await assertFails(empADb.collection('tasks').doc('task_a').update({ status: 'IN_REVIEW' }));
      await assertFails(empADb.collection('tasks').doc('task_fake').set({
        organizationId: 'org_a', creatorId: 'emp_a', assigneeId: 'emp_a', status: 'COMPLETED', progress: 100
      }));
      await assertSucceeds(empADb.collection('tasks').doc('task_a').update({ status: 'IN_PROGRESS', progress: 50 }));
      await assertSucceeds(empADb.collection('tasks').doc('task_a').update({ status: 'IN_REVIEW', progress: 90 }));
      await assertSucceeds(leadADb.collection('tasks').doc('task_a').update({ status: 'COMPLETED', progress: 100 }));
      await assertFails(empADb.collection('tasks').doc('task_a').update({ status: 'IN_PROGRESS' }));
    });
    await check('8. Employees, Team Leaders & Admins cannot create fraudulent approved submissions', async () => {
      await assertFails(empADb.collection('taskSubmissions').doc('sub_fake').set({
        organizationId: 'org_a', taskId: 'task_a', submittedBy: 'emp_a', status: 'APPROVED'
      }));
      await assertFails(leadADb.collection('taskSubmissions').doc('sub_fake_lead').set({
        organizationId: 'org_a', taskId: 'task_a', submittedBy: 'lead_a', status: 'APPROVED', approvedBy: 'lead_a'
      }));
      await assertFails(adminADb.collection('taskSubmissions').doc('sub_fake_admin').set({
        organizationId: 'org_a', taskId: 'task_a', submittedBy: 'admin_a', status: 'APPROVED'
      }));
      await assertSucceeds(empADb.collection('taskSubmissions').doc('sub_ok').set({
        organizationId: 'org_a', taskId: 'task_a', submittedBy: 'emp_a', status: 'PENDING'
      }));
    });
    await check('9. Cross-organization call creation denied', async () => {
      await assertFails(empADb.collection('calls').doc('call_cross').set({
        organizationId: 'org_a', callerId: 'emp_a', receiverId: 'emp_b', status: 'ringing'
      }));
    });
    await check('10. Invalid call state transitions & unauthorized signaling denied', async () => {
      // Direct call creation requires validDirectCallParticipants
      await assertFails(empADb.collection('calls').doc('call_bad_part').set({
        organizationId: 'org_a', callerId: 'emp_a', receiverId: 'admin_a', status: 'ringing'
      }));
      await assertSucceeds(empADb.collection('calls').doc('call_ok').set({
        organizationId: 'org_a', callerId: 'emp_a', receiverId: 'admin_a', participants: ['emp_a', 'admin_a'], status: 'ringing'
      }));
      // Caller cannot accept their own call
      await assertFails(empADb.collection('calls').doc('call_1').update({ status: 'accepted' }));
      // Receiver can accept
      await assertSucceeds(adminADb.collection('calls').doc('call_1').update({ status: 'accepted' }));
      // Cross-org user cannot write callerCandidates
      await assertFails(empBDb.collection('calls').doc('call_1').collection('callerCandidates').doc('c1').set({
        candidate: 'cand', sdpMid: '0', sdpMLineIndex: 0
      }));
      // Caller cannot write calleeCandidates; only receiver can
      await assertFails(empADb.collection('calls').doc('call_1').collection('calleeCandidates').doc('c_spoof').set({
        candidate: 'cand', sdpMid: '0', sdpMLineIndex: 0
      }));
      await assertSucceeds(adminADb.collection('calls').doc('call_1').collection('calleeCandidates').doc('c_rx').set({
        candidate: 'cand', sdpMid: '0', sdpMLineIndex: 0
      }));
      // Caller can add ICE candidate with valid fields
      await assertSucceeds(empADb.collection('calls').doc('call_1').collection('callerCandidates').doc('c1').set({
        candidate: 'cand', sdpMid: '0', sdpMLineIndex: 0
      }));
      // Receiver can end call; ended call cannot return to connected or accept new ICE candidates; delete denied
      await assertSucceeds(adminADb.collection('calls').doc('call_1').update({ status: 'ended' }));
      await assertFails(adminADb.collection('calls').doc('call_1').update({ status: 'connected' }));
      await assertFails(empADb.collection('calls').doc('call_1').collection('callerCandidates').doc('c_after_end').set({
        candidate: 'cand2', sdpMid: '0', sdpMLineIndex: 0
      }));
      await assertFails(adminADb.collection('calls').doc('call_1').delete());
    });
    await check('14. Invitation role escalation denied & org-scoped invitation update works', async () => {
      await assertFails(leadADb.collection('invitations').doc('inv_priv').set({
        organizationId: 'org_a', email: 'x@test.local', roleCode: 'ROLE_ADMIN'
      }));
      await assertSucceeds(leadADb.collection('invitations').doc('inv_emp').set({
        organizationId: 'org_a', email: 'x@test.local', roleCode: 'ROLE_EMPLOYEE'
      }));
      await assertSucceeds(leadADb.collection('invitations').doc('inv_emp').update({ status: 'resent' }));
      await assertFails(leadADb.collection('invitations').doc('inv_emp').update({ roleCode: 'ROLE_ADMIN' }));
      await assertFails(leadADb.collection('invitations').doc('inv_emp').update({ role: 'ROLE_ADMIN' }));
    });
    await check('11. Private messages & typing restricted to authorized participants', async () => {
      await assertSucceeds(empADb.collection('conversations').doc('dm_1').get());
      await assertSucceeds(empADb.collection('messages').doc('msg_1').get());
      await assertFails(empBDb.collection('messages').doc('msg_1').get());
      await assertFails(empBDb.collection('typing').doc('t1').set({
        userId: 'emp_b', organizationId: 'org_a', conversationId: 'dm_1', isTyping: true
      }));
      await assertSucceeds(empADb.collection('typing').doc('t_ok').set({
        userId: 'emp_a', organizationId: 'org_a', conversationId: 'dm_1', isTyping: true
      }));
      await assertSucceeds(empADb.collection('typing').doc('t_ok').update({ isTyping: false }));
      await assertFails(empADb.collection('typing').doc('t_ok').update({ spoof: true }));
    });
    await check('12. Realtime notifications work for recipient & block client C/D', async () => {
      await assertSucceeds(empADb.collection('notifications').doc('notif_a').get());
      await assertSucceeds(empADb.collection('notifications').doc('notif_a').update({ isRead: true }));
      await assertFails(empADb.collection('notifications').doc('notif_fake').set({ recipientUid: 'emp_a', organizationId: 'org_a' }));
      await assertFails(empADb.collection('notifications').doc('notif_a').delete());
    });
    await check('13. Legitimate Admin, Team Lead, Employee & FCM device ops work', async () => {
      await assertSucceeds(adminADb.collection('projects').doc('proj_a').update({ name: 'Project A2' }));
      await assertSucceeds(empADb.collection('userDevices').doc('emp_a_dev1').set({
        userId: 'emp_a', organizationId: 'org_a', token: 'fcm_tok', platform: 'android'
      }));
      await assertFails(empBDb.collection('userDevices').doc('emp_a_dev2').set({
        userId: 'emp_a', organizationId: 'org_a', token: 'hijack', platform: 'android'
      }));
    });
    await check('15. Global users collection blocks client create/delete & restricts updates', async () => {
      await assertFails(adminADb.collection('users').doc('new_u').set({
        organizationId: 'org_a', active: true, role: 'ROLE_EMPLOYEE'
      }));
      await assertFails(adminADb.collection('users').doc('emp_a').delete());
      await assertSucceeds(empADb.collection('users').doc('emp_a').update({ displayName: 'Emp A' }));
      await assertFails(empADb.collection('users').doc('emp_a').update({ role: 'ROLE_ADMIN' }));
    });
    await check('16. Task-to-project org validation blocks invalid project references', async () => {
      await assertFails(empADb.collection('tasks').doc('task_cross_proj').set({
        organizationId: 'org_a', projectId: 'proj_b_nonexistent', creatorId: 'emp_a', assigneeId: 'emp_a', status: 'TODO', progress: 0
      }));
    });
    await check('17. Membership update requires explicit active/status consistency & denies missing active', async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await db.collection('users').doc('legacy_no_active').set({ organizationId: 'org_a', active: true, role: 'ROLE_EMPLOYEE' });
        await db.collection('organizationMembers').doc('org_a_legacy_no_active').set({
          organizationId: 'org_a', userId: 'legacy_no_active', roleCode: 'ROLE_EMPLOYEE', status: 'active'
        });
      });
      const legacyDb = testEnv.authenticatedContext('legacy_no_active').firestore();
      await assertFails(legacyDb.collection('projects').doc('proj_a').get());
      await assertFails(adminADb.collection('organizationMembers').doc('org_a_legacy_no_active').update({ roleCode: 'ROLE_MANAGER' }));
      await assertFails(adminADb.collection('organizationMembers').doc('org_a_emp_a').update({ status: 'revoked', active: true }));
      await assertSucceeds(adminADb.collection('organizationMembers').doc('org_a_emp_a').update({ status: 'revoked', active: false }));
      await assertFails(empADb.collection('projects').doc('proj_a').get());
    });

    console.log(`SUMMARY: PASSED=${passed} FAILED=${failed}`);
    if (failed > 0) process.exit(1);
  } finally {
    await testEnv.cleanup();
  }
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
