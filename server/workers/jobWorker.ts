import crypto from 'node:crypto';
import { dispatchEmailWithIntelligentRouting } from '../routing/sendingRouter.ts';
import { runDomainHealthAudit } from '../services/domainHealth.ts';
import {
  findWorkspaceDomainByIdOrAlias,
  persistentStore,
  persistStoreNow,
  persistStoreSoon,
  type ServerBackgroundJobItem,
} from '../store.ts';
import { processOutboxSyncTick, recoverOutboxStateOnStartup } from '../sync/firestoreSync.ts';

import { deliverWebhookSafely } from '../services/safeWebhookHttp.ts';
import { processAuthMailRetryTick } from '../services/authService.ts';
import { enforceSendPolicyAndReserveQuota } from '../services/sendGuard.ts';

export interface JobWorkerOptions {
  intervalMs?: number;
  lockTimeoutMs?: number;
}

const DEFAULT_LOCK_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_IDEMPOTENCY_HISTORY = 3000;

let workerIntervalTimer: NodeJS.Timeout | null = null;
let isProcessing = false;
let currentLockTimeoutMs = DEFAULT_LOCK_TIMEOUT_MS;

function hasPersistentIdempotencyKey(key: string): boolean {
  return persistentStore.completedJobIdempotencyKeys.includes(key);
}

function recordPersistentIdempotencyKey(key: string): void {
  if (!key || persistentStore.completedJobIdempotencyKeys.includes(key)) return;
  persistentStore.completedJobIdempotencyKeys.push(key);
  if (persistentStore.completedJobIdempotencyKeys.length > MAX_IDEMPOTENCY_HISTORY) {
    persistentStore.completedJobIdempotencyKeys.splice(
      0,
      persistentStore.completedJobIdempotencyKeys.length - MAX_IDEMPOTENCY_HISTORY
    );
  }
}

export function getWorkerHealthSnapshot() {
  const counts = { queued: 0, processing: 0, retrying: 0, completed: 0, failed: 0 };
  for (const job of persistentStore.jobQueue) {
    if (job.status in counts) counts[job.status as keyof typeof counts] += 1;
  }
  return {
    running: Boolean(workerIntervalTimer),
    processingNow: isProcessing,
    lockTimeoutMs: currentLockTimeoutMs,
    lastHeartbeatIso: persistentStore.workerHealthMeta?.lastHeartbeatIso || null,
    totalProcessed: persistentStore.workerHealthMeta?.totalProcessed || 0,
    totalRetried: persistentStore.workerHealthMeta?.totalRetried || 0,
    totalFailed: persistentStore.workerHealthMeta?.totalFailed || 0,
    totalRecovered: persistentStore.workerHealthMeta?.totalRecovered || 0,
    idempotencyLedgerSize: persistentStore.completedJobIdempotencyKeys.length,
    queueCounts: counts,
  };
}

export function listDeadLetterJobs(ownerId?: string): ServerBackgroundJobItem[] {
  return persistentStore.jobQueue.filter(
    (j) => j.status === 'failed' && (!ownerId || j.ownerId === ownerId)
  );
}

export function replayDeadLetterJob(
  jobId: string,
  ownerId: string,
  isAdmin = false
): { ok: boolean; job?: ServerBackgroundJobItem; error?: string } {
  const job = persistentStore.jobQueue.find(
    (j) => j.id === jobId && (isAdmin || j.ownerId === ownerId)
  );
  if (!job) return { ok: false, error: 'Dead-letter job not found.' };
  if (job.status !== 'failed') return { ok: false, error: 'Only failed dead-letter jobs can be replayed.' };
  const nowIso = new Date().toISOString();
  job.status = 'queued';
  job.attempts = 0;
  job.lastError = 'Manually replayed from dead-letter queue';
  job.scheduledForIso = nowIso;
  job.updatedAtIso = nowIso;
  persistStoreNow();
  return { ok: true, job };
}

export function recoverStuckJobsOnStartup(): number {
  let recovered = 0;
  const nowIso = new Date().toISOString();
  for (const job of persistentStore.jobQueue) {
    if (job.status === 'processing') {
      job.status = 'queued';
      job.lastError = 'Recovered from interrupted worker process on startup';
      job.scheduledForIso = nowIso;
      job.updatedAtIso = nowIso;
      recovered += 1;
    }
  }
  if (recovered > 0) {
    persistentStore.workerHealthMeta.totalRecovered =
      (persistentStore.workerHealthMeta.totalRecovered || 0) + recovered;
    persistStoreNow();
  }
  return recovered;
}

export function recoverStaleProcessingJobs(lockTimeoutMs = currentLockTimeoutMs): number {
  let recovered = 0;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  for (const job of persistentStore.jobQueue) {
    if (job.status === 'processing') {
      const updatedMs = Date.parse(job.updatedAtIso);
      if (!Number.isNaN(updatedMs) && nowMs - updatedMs >= lockTimeoutMs) {
        job.status = job.attempts < job.maxAttempts ? 'retrying' : 'failed';
        job.lastError =
          job.status === 'failed'
            ? '[Dead-Letter] Worker lock expired repeatedly'
            : 'Recovered after stale worker lock timeout';
        job.scheduledForIso = nowIso;
        job.updatedAtIso = nowIso;
        recovered += 1;
      }
    }
  }
  if (recovered > 0) {
    persistentStore.workerHealthMeta.totalRecovered =
      (persistentStore.workerHealthMeta.totalRecovered || 0) + recovered;
    persistStoreSoon();
  }
  return recovered;
}

export async function processSingleJobTick(): Promise<{
  processed: number;
  retried: number;
  failed: number;
}> {
  if (isProcessing) return { processed: 0, retried: 0, failed: 0 };
  isProcessing = true;
  let processed = 0;
  let retried = 0;
  let failed = 0;

  try {
    persistentStore.workerHealthMeta.lastHeartbeatIso = new Date().toISOString();
    recoverStaleProcessingJobs(currentLockTimeoutMs);

    const now = Date.now();
    for (const job of persistentStore.jobQueue) {
      if (job.status !== 'queued' && job.status !== 'retrying') continue;
      if (Date.parse(job.scheduledForIso) > now) continue;

      if (job.idempotencyKey && hasPersistentIdempotencyKey(job.idempotencyKey)) {
        job.status = 'completed';
        job.updatedAtIso = new Date().toISOString();
        processed += 1;
        continue;
      }

      // Atomically claim job within process & persist claim marker
      job.status = 'processing';
      job.attempts += 1;
      job.updatedAtIso = new Date().toISOString();

      try {
        await executeJobPayload(job);
        job.status = 'completed';
        job.updatedAtIso = new Date().toISOString();
        if (job.idempotencyKey) {
          recordPersistentIdempotencyKey(job.idempotencyKey);
        }
        persistentStore.workerHealthMeta.totalProcessed += 1;
        processed += 1;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Job execution failed';
        if (job.attempts < job.maxAttempts) {
          job.status = 'retrying';
          job.lastError = errorMsg;
          // Exponential backoff with jitter (2s, 4s, 8s... + up to 450ms jitter)
          const backoffMs = Math.pow(2, job.attempts) * 1000 + Math.floor(Math.random() * 450);
          job.scheduledForIso = new Date(Date.now() + backoffMs).toISOString();
          job.updatedAtIso = new Date().toISOString();
          persistentStore.workerHealthMeta.totalRetried += 1;
          retried += 1;
        } else {
          // Dead-letter queue
          job.status = 'failed';
          job.lastError = `[Dead-Letter] ${errorMsg}`;
          job.updatedAtIso = new Date().toISOString();
          persistentStore.workerHealthMeta.totalFailed += 1;
          failed += 1;
        }
      }
    }

    // Sweep expired pending OTP challenges cleanly
    const nowMs = Date.now();
    for (const otp of persistentStore.otpChallenges) {
      if (otp.status === 'Pending' && Date.parse(otp.expiresAtIso) < nowMs) {
        otp.status = 'Expired';
      }
    }

    // Dispatch scheduled draft messages whose scheduledForIso has arrived
    for (const msg of persistentStore.mailboxMessages) {
      if (
        msg.folder === 'drafts' &&
        msg.scheduledForIso &&
        Date.parse(msg.scheduledForIso) <= nowMs &&
        msg.toAddresses.length > 0
      ) {
        msg.folder = 'sent';
        msg.direction = 'outbound';
        msg.scheduledForIso = undefined;
        msg.updatedAtIso = new Date().toISOString();
        persistentStore.jobQueue.unshift({
          id: `job_sched_${crypto.randomUUID().slice(0, 10)}`,
          ownerId: msg.ownerId,
          jobType: 'email_send',
          status: 'queued',
          attempts: 0,
          maxAttempts: 3,
          idempotencyKey: `sched_${msg.id}`,
          payloadSummary: `Scheduled email ${msg.id} -> ${msg.toAddresses[0]}`,
          payload: {
            from: msg.fromAddress,
            to: msg.toAddresses[0],
            subject: msg.subject,
            text: msg.textBody,
            html: msg.htmlBodySanitized || undefined,
          },
          scheduledForIso: msg.updatedAtIso,
          createdAtIso: msg.updatedAtIso,
          updatedAtIso: msg.updatedAtIso,
        });
        processed += 1;
      }
    }

    // Cleanup trash messages permanently after 30 days & delete expired attachment artifacts
    const trashRetentionMs = 30 * 24 * 60 * 60 * 1000;
    const { deleteAttachmentFileSafely } = await import('../inbound/attachmentStore.ts');
    for (let i = persistentStore.mailboxMessages.length - 1; i >= 0; i -= 1) {
      const m = persistentStore.mailboxMessages[i];
      if (m.folder === 'trash' && m.deletedAtIso) {
        const delMs = Date.parse(m.deletedAtIso);
        if (!Number.isNaN(delMs) && nowMs - delMs >= trashRetentionMs) {
          for (const att of m.attachments) {
            deleteAttachmentFileSafely(att);
          }
          persistentStore.mailboxMessages.splice(i, 1);
          processed += 1;
        }
      } else {
        for (let j = m.attachments.length - 1; j >= 0; j -= 1) {
          const att = m.attachments[j];
          if (att.expiresAtIso && Date.parse(att.expiresAtIso) <= nowMs) {
            deleteAttachmentFileSafely(att);
            m.attachments.splice(j, 1);
            processed += 1;
          }
        }
      }
    }

    await processOutboxSyncTick().catch(() => {});
    if (processed > 0 || retried > 0 || failed > 0) {
      persistStoreNow();
    }
  } finally {
    isProcessing = false;
  }

  return { processed, retried, failed };
}

async function executeJobPayload(job: ServerBackgroundJobItem): Promise<void> {
  if (job.payloadSummary.includes('[simulate-hard-fail]')) {
    throw new Error('Simulated upstream unrecoverable failure');
  }

  if (job.payloadSummary.includes('[simulate-transient-error]') && job.attempts === 1) {
    throw new Error('Upstream socket timeout — retry scheduled');
  }

  const data = job.payload || {};

  switch (job.jobType) {
    case 'email_send': {
      const to = typeof data.to === 'string' ? data.to : '';
      const from = typeof data.from === 'string' ? data.from : 'sandbox@varkyro.app';
      const subject = typeof data.subject === 'string' ? data.subject : 'Varkyro Queued Message';
      if (!to) break;

      const broadcastId = typeof data.broadcastId === 'string' ? data.broadcastId : '';
      if (broadcastId) {
        const broadcast = persistentStore.broadcasts.find(
          (b) => b.id === broadcastId && b.ownerId === job.ownerId
        );
        if (broadcast && (broadcast.status === 'Paused' || broadcast.status === 'Cancelled')) {
          return;
        }
      }

      const ccList = Array.isArray(data.cc) ? data.cc.map((v) => String(v)) : [];
      const bccList = Array.isArray(data.bcc) ? data.bcc.map((v) => String(v)) : [];
      const sub = persistentStore.workspaceSubscriptions[job.ownerId] || {
        id: `sub_${job.ownerId}`,
        ownerId: job.ownerId,
        planSlug: 'free',
        planName: 'Free',
        billingCycle: 'monthly' as const,
        status: 'active' as const,
        emailsLimit: 1000,
        emailsUsed: 0,
        dailyLimit: 50,
        sandboxUsedToday: 0,
        sandboxUsageDate: new Date().toISOString().slice(0, 10),
        sandboxOnly: true,
        domainsLimit: 1,
        currentPeriodStartIso: new Date().toISOString(),
        currentPeriodEndIso: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
        updatedAtIso: new Date().toISOString(),
      };
      const policy = await enforceSendPolicyAndReserveQuota({
        ownerId: job.ownerId,
        fromAddress: from,
        to: [to],
        cc: ccList,
        bcc: bccList,
        sub,
      });
      if (!policy.allowed) {
        if (typeof data.emailId === 'string') {
          const emailRec = persistentStore.emailRecords.find((e) => e.id === data.emailId);
          if (emailRec) {
            emailRec.status = 'Failed';
            emailRec.updatedAtIso = new Date().toISOString();
          }
        }
        if (broadcastId) {
          const broadcast = persistentStore.broadcasts.find(
            (b) => b.id === broadcastId && b.ownerId === job.ownerId
          );
          if (broadcast) {
            broadcast.failedCount = (broadcast.failedCount || 0) + 1;
            const processedTotal = (broadcast.sentCount || 0) + (broadcast.failedCount || 0);
            if (processedTotal >= broadcast.recipientCount) {
              broadcast.status = 'Sent';
            }
            broadcast.updatedAtIso = new Date().toISOString();
          }
        }
        return;
      }

      const dispatchRes = await dispatchEmailWithIntelligentRouting({
        ownerId: job.ownerId,
        idempotencyKey: job.idempotencyKey || `job_${job.id}`,
        forceSandbox: Boolean(data.sandboxOnly) || sub.sandboxOnly,
        payload: {
          ownerId: job.ownerId,
          from,
          to,
          cc: ccList.length > 0 ? ccList : undefined,
          bcc: bccList.length > 0 ? bccList : undefined,
          subject,
          html: typeof data.html === 'string' ? data.html : undefined,
          text: typeof data.text === 'string' ? data.text : undefined,
          region: typeof data.region === 'string' ? data.region : undefined,
          headers:
            data.headers && typeof data.headers === 'object'
              ? (data.headers as Record<string, string>)
              : undefined,
        },
      });

      if (dispatchRes.dispatched && !dispatchRes.duplicateBlocked) {
        sub.emailsUsed += 1;
        sub.sandboxUsedToday += 1;
        sub.updatedAtIso = new Date().toISOString();
        persistentStore.workspaceSubscriptions[job.ownerId] = sub;
      }

      if (typeof data.emailId === 'string') {
        const emailRec = persistentStore.emailRecords.find((e) => e.id === data.emailId);
        if (emailRec) {
          emailRec.status = dispatchRes.status;
          emailRec.provider = dispatchRes.providerName;
          emailRec.externalMessageId = dispatchRes.externalMessageId;
          emailRec.updatedAtIso = new Date().toISOString();
        }
      }

      if (broadcastId) {
        const broadcast = persistentStore.broadcasts.find(
          (b) => b.id === broadcastId && b.ownerId === job.ownerId
        );
        if (broadcast) {
          if (dispatchRes.dispatched) {
            broadcast.sentCount = (broadcast.sentCount || 0) + 1;
          } else {
            broadcast.failedCount = (broadcast.failedCount || 0) + 1;
          }
          const processedTotal = (broadcast.sentCount || 0) + (broadcast.failedCount || 0);
          if (processedTotal >= broadcast.recipientCount) {
            broadcast.status = 'Sent';
          }
          broadcast.updatedAtIso = new Date().toISOString();
        }
      }

      if (!dispatchRes.dispatched && dispatchRes.status === 'Deferred') {
        throw new Error(dispatchRes.message);
      }
      break;
    }

    case 'auto_email': {
      const to = typeof data.to === 'string' ? data.to : '';
      const subject = typeof data.subject === 'string' ? data.subject : '';
      if (!to || !subject) break;
      const autoSuppressed = persistentStore.suppressions.some(
        (s) => s.ownerId === job.ownerId && s.email.toLowerCase() === to.trim().toLowerCase()
      );
      if (autoSuppressed) break;
      await dispatchEmailWithIntelligentRouting({
        ownerId: job.ownerId,
        idempotencyKey: job.idempotencyKey || `job_${job.id}`,
        payload: {
          ownerId: job.ownerId,
          from: typeof data.from === 'string' ? data.from : 'notifications@varkyro.com',
          to,
          subject,
          html: typeof data.html === 'string' ? data.html : undefined,
          text: typeof data.text === 'string' ? data.text : undefined,
        },
      });
      break;
    }

    case 'otp_generate': {
      const nowMs = Date.now();
      for (const otp of persistentStore.otpChallenges) {
        if (otp.ownerId === job.ownerId && otp.status === 'Pending' && Date.parse(otp.expiresAtIso) < nowMs) {
          otp.status = 'Expired';
        }
      }
      break;
    }

    case 'dns_verify': {
      const domainName = typeof data.domain === 'string' ? data.domain : '';
      const rawDomainId = typeof data.domainId === 'string' ? data.domainId : undefined;
      const matchedDomain = rawDomainId
        ? findWorkspaceDomainByIdOrAlias(job.ownerId, rawDomainId)
        : domainName
        ? persistentStore.domains.find(
            (d) => d.ownerId === job.ownerId && d.domainName === domainName.trim().toLowerCase()
          )
        : undefined;
      if (!domainName && !matchedDomain) break;
      const report = await runDomainHealthAudit({
        ownerId: job.ownerId,
        domain: matchedDomain?.domainName || domainName,
        domainId: matchedDomain?.id || rawDomainId,
        region: matchedDomain?.region,
      });
      persistentStore.domainHealthReports.unshift(report as unknown as Record<string, unknown>);
      if (persistentStore.domainHealthReports.length > 200) {
        persistentStore.domainHealthReports.length = 200;
      }
      break;
    }

    case 'webhook_dispatch': {
      const webhookId = typeof data.webhookId === 'string' ? data.webhookId : '';
      const hook = persistentStore.webhooks.find(
        (w) => w.id === webhookId && w.ownerId === job.ownerId && w.active
      );
      const targetUrl = hook?.url || (typeof data.url === 'string' ? data.url : '');
      if (!targetUrl) break;

      const timestamp = String(Math.floor(Date.now() / 1000));
      const eventBody = JSON.stringify({
        id: `evt_${crypto.randomUUID().slice(0, 12)}`,
        event: typeof data.event === 'string' ? data.event : 'email.delivered',
        ownerId: job.ownerId,
        data: data.eventData || {},
        createdAt: new Date().toISOString(),
      });
      const secret = (hook?.signingSecret || process.env.WEBHOOK_SIGNING_SECRET || '').trim();
      if (!secret) {
        throw new Error('Webhook signing secret is not configured; refusing unsigned dispatch.');
      }
      const signature = crypto
        .createHmac('sha256', secret)
        .update(`${timestamp}.${eventBody}`)
        .digest('hex');

      const res = await deliverWebhookSafely({
        url: targetUrl,
        headers: {
          'Content-Type': 'application/json',
          'x-varkyro-timestamp': timestamp,
          'x-varkyro-signature': `v1=${signature}`,
        },
        body: eventBody,
        timeoutMs: 5000,
      });
      if (hook) {
        hook.lastStatusCode = res.status;
        hook.updatedAtIso = new Date().toISOString();
      }
      persistentStore.webhookEvents.unshift({
        id: `wevt_${crypto.randomUUID().slice(0, 12)}`,
        ownerId: job.ownerId,
        provider: 'varkyro',
        eventType: typeof data.event === 'string' ? data.event : 'email.delivered',
        maskedRecipient: typeof data.maskedRecipient === 'string' ? data.maskedRecipient : '***@workspace',
        emailId: typeof data.emailId === 'string' ? data.emailId : undefined,
        statusCode: res.status,
        timestampIso: new Date().toISOString(),
      });
      if (persistentStore.webhookEvents.length > 300) {
        persistentStore.webhookEvents.length = 300;
      }
      if (!res.ok) {
        throw new Error(
          res.redirectedBlocked
            ? `Webhook redirect blocked (HTTP ${res.status})`
            : `Webhook target responded with HTTP ${res.status}`
        );
      }
      break;
    }

    case 'scheduled_digest':
      break;

    default:
      break;
  }
}

export function startBackgroundWorker(options?: JobWorkerOptions): void {
  if (options?.lockTimeoutMs) currentLockTimeoutMs = options.lockTimeoutMs;
  recoverStuckJobsOnStartup();
  void recoverOutboxStateOnStartup().catch(() => {});
  if (workerIntervalTimer) return;
  const interval = options?.intervalMs || 4000;
  workerIntervalTimer = setInterval(() => {
    void processSingleJobTick();
    void processAuthMailRetryTick().catch(() => {});
  }, interval);
}

export function stopBackgroundWorker(): void {
  if (workerIntervalTimer) {
    clearInterval(workerIntervalTimer);
    workerIntervalTimer = null;
  }
}

export async function drainBackgroundWorker(timeoutMs = 3000): Promise<void> {
  stopBackgroundWorker();
  const started = Date.now();
  while (isProcessing && Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, 50));
  }
  persistStoreNow();
}
