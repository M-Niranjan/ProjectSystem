import { DeletionJob } from '../models/DeletionJob';
import { FirebaseAdminService, firebaseAdminAuth, firebaseFirestore } from '../config/firebaseAdmin';

export interface DeletionStageTiming {
  stage: string;
  durationMs: number;
  status: 'ok' | 'skipped' | 'timeout' | 'error';
  detail?: string;
}

const activeRetryTimers = new Map<string, NodeJS.Timeout>();
const RETRY_DELAYS_MS = [1500, 4000, 10000, 20000];

export class DeletionJobService {
  public static async executeCleanupAttempt(jobId: string): Promise<{ completed: boolean; error?: string }> {
    const job = await DeletionJob.findByPk(jobId);
    if (!job || job.status === 'COMPLETED') {
      return { completed: true };
    }

    if (!firebaseFirestore && !firebaseAdminAuth) {
      await job.update({
        status: 'COMPLETED',
        completedAt: new Date(),
        lastError: null,
      });
      return { completed: true };
    }

    const startMs = Date.now();
    let stages: DeletionStageTiming[] = [];
    try {
      stages = job.stagesJson ? JSON.parse(job.stagesJson) : [];
    } catch {}

    try {
      await FirebaseAdminService.deleteUserFromFirebase({
        uid: job.targetUid || job.targetId,
        email: job.targetEmail || undefined,
        organizationId: job.organizationId,
        timeoutMs: 4500,
      });

      stages.push({
        stage: `firebase_cleanup_attempt_${job.attempts + 1}`,
        durationMs: Date.now() - startMs,
        status: 'ok',
      });

      await job.update({
        status: 'COMPLETED',
        attempts: job.attempts + 1,
        stagesJson: JSON.stringify(stages),
        lastError: null,
        completedAt: new Date(),
      });
      console.log(`[DELETE:${job.correlationId}] Background Firebase cleanup COMPLETED in ${Date.now() - startMs}ms (job=${job.id})`);
      return { completed: true };
    } catch (err: any) {
      const errMsg = err?.message || 'Firebase cleanup error';
      const nextAttempts = job.attempts + 1;
      const isTimeout = errMsg.toLowerCase().includes('timed out');
      stages.push({
        stage: `firebase_cleanup_attempt_${nextAttempts}`,
        durationMs: Date.now() - startMs,
        status: isTimeout ? 'timeout' : 'error',
        detail: errMsg,
      });

      const isTerminal = nextAttempts >= RETRY_DELAYS_MS.length;
      await job.update({
        status: isTerminal ? 'FAILED' : 'CLEANING_FIREBASE',
        attempts: nextAttempts,
        stagesJson: JSON.stringify(stages),
        lastError: errMsg,
      });

      console.warn(
        `[DELETE:${job.correlationId}] Firebase cleanup attempt ${nextAttempts} failed (${Date.now() - startMs}ms): ${errMsg}`
      );
      return { completed: false, error: errMsg };
    }
  }

  public static scheduleBackgroundRetry(jobId: string, attemptIndex = 0) {
    if (activeRetryTimers.has(jobId)) return;
    if (attemptIndex >= RETRY_DELAYS_MS.length) return;

    const delayMs = RETRY_DELAYS_MS[attemptIndex];
    const timer = setTimeout(async () => {
      activeRetryTimers.delete(jobId);
      try {
        const res = await DeletionJobService.executeCleanupAttempt(jobId);
        if (!res.completed) {
          const job = await DeletionJob.findByPk(jobId);
          if (job && job.status === 'CLEANING_FIREBASE') {
            DeletionJobService.scheduleBackgroundRetry(jobId, job.attempts);
          }
        }
      } catch (err) {
        console.error(`Background deletion retry error for job ${jobId}:`, err);
      }
    }, delayMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    activeRetryTimers.set(jobId, timer);
  }

  public static async resumePendingJobs() {
    try {
      const pending = await DeletionJob.findAll({
        where: { status: ['CLEANING_FIREBASE', 'DELETING_LOCAL'] },
      });
      for (const job of pending) {
        DeletionJobService.scheduleBackgroundRetry(job.id, job.attempts);
      }
      if (pending.length > 0) {
        console.log(`Resumed ${pending.length} pending background deletion job(s).`);
      }
    } catch (err) {
      console.warn('Could not resume pending deletion jobs:', err);
    }
  }
}
