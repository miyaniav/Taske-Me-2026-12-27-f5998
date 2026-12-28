import { onCall, onRequest, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2/options";
import { defineSecret, defineString } from "firebase-functions/params";
import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import Stripe from "stripe";

setGlobalOptions({ region: "us-east1" });

const FIRESTORE_DATABASE_ID = "ai-studio-737b454c-c3c6-4613-86ab-eae8e714278a";
const BOOTSTRAP_ADMIN_EMAIL = "chris@inthewindav.com";
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const DEFAULT_PREVIEW_ORIGIN =
  "https://ais-pre-6dn3y6hpmtal2fwk3dfpeu-666457588532.us-east1.run.app";
const PLATFORM_WEBSITE = "https://miyaniavlabor.com";
const STRIPE_API_VERSION = "2026-12-16.endive";

const app = getApps().length ? getApps()[0] : initializeApp();
// Explicitly target the named Firestore database (not "(default)")
const db = getFirestore(app, FIRESTORE_DATABASE_ID);

const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");
const appBaseUrl = defineString("APP_BASE_URL", {
  default: DEFAULT_PREVIEW_ORIGIN,
});

let cachedStripeKey = "";
let cachedStripeClient: Stripe | null = null;

function getStripe(): Stripe {
  const key = stripeSecretKey.value();
  if (!key) {
    throw new HttpsError("failed-precondition", "STRIPE_SECRET_KEY is not configured.");
  }
  if (!key.startsWith("sk_live_") && !key.startsWith("rk_live_")) {
    throw new HttpsError(
      "failed-precondition",
      "Only live Stripe keys (sk_live_ or rk_live_) are permitted in this configuration."
    );
  }
  if (!cachedStripeClient || cachedStripeKey !== key) {
    cachedStripeKey = key;
    cachedStripeClient = new Stripe(key, {
      apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion,
    });
  }
  return cachedStripeClient;
}

function assertValidId(value: unknown, label: string): string {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    throw new HttpsError("invalid-argument", `A valid ${label} is required.`);
  }
  return value;
}

function sanitizeBaseUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const isLocal =
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname.endsWith(".local");
    if (parsed.protocol === "https:" && !isLocal) {
      return parsed.origin;
    }
  } catch {
    // Fall back to non-localhost preview URL
  }
  return DEFAULT_PREVIEW_ORIGIN;
}

async function isAdminCaller(request: CallableRequest<unknown>): Promise<boolean> {
  if (!request.auth) return false;
  if (request.auth.token.email_verified !== true) return false;
  const email =
    typeof request.auth.token.email === "string"
      ? request.auth.token.email.toLowerCase()
      : "";
  if (email === BOOTSTRAP_ADMIN_EMAIL) return true;
  const adminDoc = await db.collection("admins").doc(request.auth.uid).get();
  return adminDoc.exists;
}

async function withStripeRetry<T>(operation: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const isConnectionErr =
        err instanceof Stripe.errors.StripeConnectionError ||
        err instanceof Stripe.errors.StripeAPIError;
      if (!isConnectionErr || attempt === maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 150);
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt + jitter));
    }
  }
  throw lastError;
}

function mapStripeCallableError(err: unknown, context: string): HttpsError {
  if (err instanceof HttpsError) return err;
  if (err instanceof Stripe.errors.StripeCardError) {
    return new HttpsError("invalid-argument", err.message || "Your card was declined.");
  }
  if (err instanceof Stripe.errors.StripeInvalidRequestError) {
    console.error(`[StripeInvalidRequestError] ${context}:`, err.message);
    return new HttpsError("invalid-argument", "Invalid Stripe request configuration.");
  }
  const msg = err instanceof Error ? err.message : "Stripe service error.";
  console.error(`[StripeError] ${context}:`, msg);
  return new HttpsError("internal", msg);
}

interface RecipientReadiness {
  stripeTransfersStatus: string;
  stripeRequirementsDue: string[];
  payoutsEnabled: boolean;
}

function extractRecipientReadiness(account: unknown): RecipientReadiness {
  const acct = (account ?? {}) as {
    configuration?: {
      recipient?: {
        capabilities?: {
          stripe_balance?: {
            stripe_transfers?: { status?: string };
          };
        };
      };
    };
    requirements?: {
      entries?: Array<{
        awaiting_action_from?: string;
        description?: string;
        minimum_deadline?: { status?: string };
      }>;
    };
  };

  const status =
    acct.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status ??
    "inactive";

  const entries = Array.isArray(acct.requirements?.entries) ? acct.requirements.entries : [];
  const requirementsDue = entries
    .filter(
      (entry) =>
        entry.awaiting_action_from === "user" &&
        (entry.minimum_deadline?.status === "currently_due" ||
          entry.minimum_deadline?.status === "past_due")
    )
    .map((entry) => String(entry.description || "Additional verification required").slice(0, 120))
    .slice(0, 10);

  return {
    stripeTransfersStatus: status,
    stripeRequirementsDue: requirementsDue,
    payoutsEnabled: status === "active",
  };
}

async function syncAccountFromStripeV2(
  stripe: Stripe,
  stripeAccountId: string,
  targetUserId: string
): Promise<RecipientReadiness> {
  const account = await withStripeRetry(() =>
    stripe.v2.core.accounts.retrieve(stripeAccountId, {
      include: ["configuration.recipient", "requirements"],
    })
  );
  const readiness = extractRecipientReadiness(account);

  const taskerRef = db.collection("taskerProfiles").doc(targetUserId);
  const taskerSnap = await taskerRef.get();
  if (taskerSnap.exists) {
    await taskerRef.update({
      stripeConnectVersion: "v2",
      stripeTransfersStatus: readiness.stripeTransfersStatus,
      stripeRequirementsDue: readiness.stripeRequirementsDue,
      payoutsEnabled: readiness.payoutsEnabled,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  return readiness;
}

// ============================================================================
// 1. CREATE / RESUME ACCOUNTS V2 ONBOARDING LINK (Hosted, On-Demand Redirect)
// ============================================================================
export const createConnectOnboardingLink = onCall(
  { secrets: [stripeSecretKey] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "User must be logged in.");
    }

    const callerUid = request.auth.uid;
    const rawPayload = (request.data as { userId?: unknown; returnPath?: unknown } | undefined) ?? {};
    const targetUserId = rawPayload.userId ? assertValidId(rawPayload.userId, "userId") : callerUid;

    if (callerUid !== targetUserId && !(await isAdminCaller(request))) {
      throw new HttpsError("permission-denied", "Unauthorized request.");
    }

    const safeReturnPath =
      rawPayload.returnPath === "/admin" ? "/admin" : "/?onboarding=return";
    const safeRefreshPath =
      rawPayload.returnPath === "/admin" ? "/admin" : "/?onboarding=refresh";

    const taskerRef = db.collection("taskerProfiles").doc(targetUserId);
    const taskerDoc = await taskerRef.get();
    const taskerData = taskerDoc.data();

    if (!taskerData) {
      throw new HttpsError("not-found", "Tasker profile not found.");
    }

    try {
      const stripe = getStripe();
      let stripeAccountId =
        typeof taskerData.stripeAccountId === "string" ? taskerData.stripeAccountId : "";

      if (!stripeAccountId) {
        const contactEmail =
          callerUid === targetUserId && typeof request.auth.token.email === "string"
            ? request.auth.token.email
            : undefined;
        const displayName =
          typeof taskerData.displayName === "string" && taskerData.displayName.trim()
            ? taskerData.displayName.trim().slice(0, 80)
            : "Tasker";

        const account = await withStripeRetry(() =>
          stripe.v2.core.accounts.create(
            {
              contact_email: contactEmail,
              display_name: displayName,
              dashboard: "express",
              identity: {
                country: "us",
                business_details: {
                  registered_name: displayName,
                  website: PLATFORM_WEBSITE,
                },
              },
              defaults: {
                responsibilities: {
                  fees_collector: "application",
                  losses_collector: "application",
                },
              },
              configuration: {
                recipient: {
                  capabilities: {
                    stripe_balance: {
                      stripe_transfers: { requested: true },
                    },
                  },
                },
              },
              metadata: {
                firebaseUid: targetUserId,
                platform: "miyaniavlabor",
              },
            } as unknown as Parameters<typeof stripe.v2.core.accounts.create>[0],
            { idempotencyKey: `acct_v2_create_${targetUserId}` }
          )
        );

        stripeAccountId = account.id;
        await taskerRef.update({
          stripeAccountId,
          stripeConnectVersion: "v2",
          stripeTransfersStatus: "pending",
          stripeRequirementsDue: [],
          chargesEnabled: false,
          payoutsEnabled: false,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const origin = sanitizeBaseUrl(appBaseUrl.value());
      const accountLink = await withStripeRetry(() =>
        stripe.v2.core.accountLinks.create({
          account: stripeAccountId,
          use_case: {
            type: "account_onboarding",
            account_onboarding: {
              configurations: ["recipient"],
              refresh_url: `${origin}${safeRefreshPath}`,
              return_url: `${origin}${safeReturnPath}`,
            },
          },
        } as unknown as Parameters<typeof stripe.v2.core.accountLinks.create>[0])
      );

      // Single-use URL returned strictly for immediate redirect; never stored or emailed
      return {
        url: accountLink.url,
        stripeAccountId,
      };
    } catch (err) {
      throw mapStripeCallableError(err, "createConnectOnboardingLink");
    }
  }
);

// ============================================================================
// 1b. SYNC V2 ACCOUNT READINESS (Does not rely solely on return_url)
// ============================================================================
export const syncConnectAccountStatus = onCall(
  { secrets: [stripeSecretKey] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "User must be logged in.");
    }

    const callerUid = request.auth.uid;
    const rawTarget = (request.data as { userId?: unknown } | undefined)?.userId;
    const targetUserId = rawTarget ? assertValidId(rawTarget, "userId") : callerUid;

    if (callerUid !== targetUserId && !(await isAdminCaller(request))) {
      throw new HttpsError("permission-denied", "Unauthorized request.");
    }

    const taskerDoc = await db.collection("taskerProfiles").doc(targetUserId).get();
    const stripeAccountId = taskerDoc.data()?.stripeAccountId;
    if (typeof stripeAccountId !== "string" || !stripeAccountId) {
      return {
        stripeAccountId: "",
        stripeTransfersStatus: "inactive",
        stripeRequirementsDue: [],
        payoutsEnabled: false,
      };
    }

    try {
      const stripe = getStripe();
      const readiness = await syncAccountFromStripeV2(stripe, stripeAccountId, targetUserId);
      return {
        stripeAccountId,
        ...readiness,
      };
    } catch (err) {
      throw mapStripeCallableError(err, "syncConnectAccountStatus");
    }
  }
);

// ============================================================================
// 1c. CREATE ON-DEMAND EXPRESS DASHBOARD LINK
// ============================================================================
export const createExpressDashboardLink = onCall(
  { secrets: [stripeSecretKey] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "User must be logged in.");
    }

    const taskerDoc = await db.collection("taskerProfiles").doc(request.auth.uid).get();
    const stripeAccountId = taskerDoc.data()?.stripeAccountId;
    if (typeof stripeAccountId !== "string" || !stripeAccountId) {
      throw new HttpsError("failed-precondition", "Connect a Stripe account first.");
    }

    try {
      const stripe = getStripe();
      const link = await withStripeRetry(() =>
        stripe.v2.core.accountLinks.create({
          account: stripeAccountId,
          use_case: {
            type: "account_dashboard",
          },
        } as unknown as Parameters<typeof stripe.v2.core.accountLinks.create>[0])
      );
      return { url: link.url };
    } catch (err) {
      throw mapStripeCallableError(err, "createExpressDashboardLink");
    }
  }
);

// ============================================================================
// 2. PLATFORM CHARGE HELD FOR LATER TRANSFER (NO on_behalf_of)
// ============================================================================
export const createTaskCheckoutSession = onCall(
  { secrets: [stripeSecretKey] },
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be logged in.");
    const data = (request.data ?? {}) as { taskId?: unknown; offerId?: unknown };
    const taskId = assertValidId(data.taskId, "taskId");
    const offerId = assertValidId(data.offerId, "offerId");
    const taskRef = db.collection("tasks").doc(taskId);
    const [taskSnap, offerSnap] = await Promise.all([
      taskRef.get(), taskRef.collection("offers").doc(offerId).get(),
    ]);
    const task = taskSnap.data();
    const offer = offerSnap.data();
    if (!task || !offer) throw new HttpsError("not-found", "Task or offer not found.");
    if (task.posterUid !== request.auth.uid) throw new HttpsError("permission-denied", "Only the task Poster can fund this task.");
    if (task.paymentStatus === "escrow_held" || task.paymentStatus === "paid") throw new HttpsError("failed-precondition", "This task has already been funded.");
    const taskerUid = assertValidId(offer.taskerUid, "offer tasker UID");
    const amount = Number(offer.amount);
    if (!Number.isFinite(amount) || amount < 10 || amount > 50000) throw new HttpsError("failed-precondition", "Invalid offer amount.");
    const taskerSnap = await db.collection("taskerProfiles").doc(taskerUid).get();
    const accountId = String(taskerSnap.data()?.stripeAccountId ?? "");
    if (!accountId) throw new HttpsError("failed-precondition", "The tasker must connect Stripe before funding.");
    try {
      const stripe = getStripe();
      const readiness = await syncAccountFromStripeV2(stripe, accountId, taskerUid);
      if (readiness.stripeTransfersStatus !== "active") throw new HttpsError("failed-precondition", "The tasker must finish Stripe onboarding.");
      const cents = Math.round(amount * 100);
      const feePercent = Math.min(50, Math.max(0, Number((await db.collection("settings").doc("marketplace").get()).data()?.platformFeePercent ?? 15)));
      const fee = Math.round(cents * feePercent / 100);
      const origin = sanitizeBaseUrl(appBaseUrl.value());
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: cents, product_data: { name: `Task: ${String(task.title ?? "Marketplace task").slice(0, 100)}` } } }],
        success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?checkout=cancelled`,
        metadata: { taskId, offerId, taskerUid, taskerName: String(offer.taskerName ?? "Tasker").slice(0, 80), platformFeeCents: String(fee), taskerNetCents: String(cents - fee) },
        integration_identifier: `taskme_${Math.random().toString(36).slice(2, 10)}`,
      });
      if (!session.url) throw new HttpsError("internal", "Stripe did not return a checkout URL.");
      await taskRef.update({ paymentStatus: "pending_payment", paymentCheckoutSessionId: session.id, updatedAt: FieldValue.serverTimestamp() });
      return { url: session.url };
    } catch (err) { throw mapStripeCallableError(err, "createTaskCheckoutSession"); }
  }
);

export const createTaskPaymentIntent = onCall(
  { secrets: [stripeSecretKey] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "User must be logged in.");
    }

    const taskId = assertValidId(
      (request.data as { taskId?: unknown } | undefined)?.taskId,
      "taskId"
    );

    const taskRef = db.collection("tasks").doc(taskId);
    const taskDoc = await taskRef.get();
    const task = taskDoc.data();

    if (!task) {
      throw new HttpsError("not-found", "Task not found.");
    }
    if (task.posterUid !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Only the task Poster can fund this task.");
    }
    if (task.paymentStatus === "escrow_held" || task.paymentStatus === "paid") {
      throw new HttpsError("failed-precondition", "This task has already been funded.");
    }

    const assignedTaskerUid = assertValidId(task.assignedTaskerUid, "assignedTaskerUid");
    const taskerDoc = await db.collection("taskerProfiles").doc(assignedTaskerUid).get();
    const tasker = taskerDoc.data();

    if (!tasker?.stripeAccountId) {
      throw new HttpsError(
        "failed-precondition",
        "The assigned Tasker has not connected a Stripe Express account yet."
      );
    }

    try {
      const stripe = getStripe();
      // Always verify live v2 recipient capability readiness before charging
      const readiness = await syncAccountFromStripeV2(
        stripe,
        String(tasker.stripeAccountId),
        assignedTaskerUid
      );
      if (readiness.stripeTransfersStatus !== "active") {
        throw new HttpsError(
          "failed-precondition",
          "The assigned Tasker must finish Stripe Connect onboarding before accepting payments."
        );
      }

      const settingsDoc = await db.collection("settings").doc("marketplace").get();
      const rawFee = Number(settingsDoc.data()?.platformFeePercent ?? 15);
      const feePercent = Number.isFinite(rawFee) ? Math.min(50, Math.max(0, rawFee)) : 15;

      const grossAmount = Number(task.escrowAmount ?? task.budget ?? 0);
      if (!Number.isFinite(grossAmount) || grossAmount < 10) {
        throw new HttpsError("failed-precondition", "Invalid task amount.");
      }

      const amountInCents = Math.round(grossAmount * 100);
      const platformFeeCents = Math.round(amountInCents * (feePercent / 100));
      const taskerNetCents = amountInCents - platformFeeCents;

      // Keep the charge on the platform. The tasker's share is transferred only after completion.
      const paymentIntent = await withStripeRetry(() =>
        stripe.paymentIntents.create(
          {
            amount: amountInCents,
            currency: "usd",
            automatic_payment_methods: { enabled: true },
            metadata: {
              taskId,
              customerId: String(task.posterUid ?? ""),
              taskerId: assignedTaskerUid,
            },
          },
          { idempotencyKey: `pi_platform_task_${taskId}_${amountInCents}_${platformFeeCents}` }
        )
      );

      await taskRef.update({
        paymentIntentId: paymentIntent.id,
        paymentStatus: "pending_payment",
        platformFeePercent: feePercent,
        platformFeeCents,
        taskerNetCents,
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        clientSecret: paymentIntent.client_secret,
        platformFeeCents,
        taskerNetCents,
      };
    } catch (err) {
      throw mapStripeCallableError(err, "createTaskPaymentIntent");
    }
  }
);

// ============================================================================
// 3. TRANSFER TASKER SHARE AFTER TASK COMPLETION
// ============================================================================
export const releaseTaskerPayout = onCall(
  { secrets: [stripeSecretKey] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "User must be logged in.");
    }
    if (!(await isAdminCaller(request))) {
      throw new HttpsError("permission-denied", "Admin privileges required.");
    }

    const taskId = assertValidId(
      (request.data as { taskId?: unknown } | undefined)?.taskId,
      "taskId"
    );

    const taskRef = db.collection("tasks").doc(taskId);
    const taskDoc = await taskRef.get();
    const task = taskDoc.data();

    if (!task) {
      throw new HttpsError("not-found", "Task not found.");
    }
    if (task.paymentStatus === "paid" && task.stripeTransferId) {
      return { success: true, transferId: String(task.stripeTransferId) };
    }
    if (task.paymentStatus !== "escrow_held") {
      throw new HttpsError(
        "failed-precondition",
        `Cannot finalize payout. Current paymentStatus: ${String(task.paymentStatus ?? "unfunded")}`
      );
    }

    const paymentIntentId = String(task.paymentIntentId ?? "");
    if (!paymentIntentId) {
      throw new HttpsError("failed-precondition", "Missing Stripe PaymentIntent on task.");
    }

    try {
      const stripe = getStripe();
      const paymentIntent = await withStripeRetry(() =>
        stripe.paymentIntents.retrieve(paymentIntentId)
      );
      if (paymentIntent.status !== "succeeded") {
        throw new HttpsError(
          "failed-precondition",
          "The task payment has not succeeded yet."
        );
      }

      const stripeAccountId = String(
        (await db.collection("taskerProfiles").doc(String(task.assignedTaskerUid ?? "")).get()).data()?.stripeAccountId ?? ""
      );
      if (!stripeAccountId) {
        throw new HttpsError("failed-precondition", "The tasker has no connected Stripe account.");
      }
      const transferId = (await withStripeRetry(() =>
        stripe.transfers.create(
          {
            amount: Number(task.taskerNetCents ?? 0),
            currency: paymentIntent.currency,
            destination: stripeAccountId,
            source_transaction: typeof paymentIntent.latest_charge === "string" ? paymentIntent.latest_charge : undefined,
            metadata: { taskId },
          },
          { idempotencyKey: `task_transfer_${taskId}` }
        )
      )).id;

      const batch = db.batch();
      batch.update(taskRef, {
        paymentStatus: "paid",
        escrowStatus: "released",
        stripeTransferId: transferId,
        paidAt: FieldValue.serverTimestamp(),
        completedAtLabel: `Paid via Stripe on ${new Date().toISOString().slice(0, 10)}`,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const ledgerRef = db.collection("transactions").doc(`payout_${taskId}`);
      batch.set(
        ledgerRef,
        {
          type: "payout",
          taskId,
          taskerId: String(task.assignedTaskerUid ?? ""),
          customerId: String(task.posterUid ?? ""),
          grossAmountCents: paymentIntent.amount,
          platformFeeCents: Number(task.platformFeeCents ?? 0),
          netPayoutCents: Number(task.taskerNetCents ?? 0),
          stripeTransferId: transferId,
          createdAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();
      return { success: true, transferId };
    } catch (err) {
      throw mapStripeCallableError(err, "releaseTaskerPayout");
    }
  }
);

// ============================================================================
// 4. REFUND PLATFORM CHARGE
// ============================================================================
export const refundTaskPayment = onCall(
  { secrets: [stripeSecretKey] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "User must be logged in.");
    }
    if (!(await isAdminCaller(request))) {
      throw new HttpsError("permission-denied", "Admin privileges required.");
    }

    const payload =
      (request.data as
        | { taskId?: unknown; reason?: unknown; refundApplicationFee?: unknown }
        | undefined) ?? {};
    const taskId = assertValidId(payload.taskId, "taskId");
    const reason =
      typeof payload.reason === "string" && payload.reason.trim()
        ? payload.reason.trim().slice(0, 240)
        : "Admin dispute refund";

    const taskRef = db.collection("tasks").doc(taskId);
    const taskDoc = await taskRef.get();
    const task = taskDoc.data();

    if (
      !task ||
      (task.paymentStatus !== "escrow_held" && task.paymentStatus !== "paid")
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Task payment must be captured (escrow_held or paid) to issue a refund."
      );
    }

    const paymentIntentId = String(task.paymentIntentId ?? "");
    if (!paymentIntentId) {
      throw new HttpsError("failed-precondition", "Missing paymentIntentId on task.");
    }

    try {
      const stripe = getStripe();
      const refund = await withStripeRetry(() =>
        stripe.refunds.create(
          {
            payment_intent: paymentIntentId,
            metadata: { taskId, adminReason: reason, refundedByAdmin: request.auth!.uid },
          },
          { idempotencyKey: `refund_dest_task_${taskId}` }
        )
      );

      const batch = db.batch();
      batch.update(taskRef, {
        paymentStatus: "refunded",
        stripeRefundId: refund.id,
        refundedAt: FieldValue.serverTimestamp(),
        completedAtLabel: `Refunded on ${new Date().toISOString().slice(0, 10)}`,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const ledgerRef = db.collection("transactions").doc(`refund_${refund.id}`);
      batch.set(ledgerRef, {
        type: "refund",
        taskId,
        taskerId: String(task.assignedTaskerUid ?? ""),
        customerId: String(task.posterUid ?? ""),
        grossAmountCents: refund.amount,
        platformFeeCents: 0,
        netPayoutCents: 0,
        stripeRefundId: refund.id,
        reason,
        createdAt: FieldValue.serverTimestamp(),
      });

      await batch.commit();
      return { success: true, refundId: refund.id };
    } catch (err) {
      throw mapStripeCallableError(err, "refundTaskPayment");
    }
  }
);

// ============================================================================
// 5. STRIPE WEBHOOK (v2 Thin Events + Standard Snapshot Events, Fail-Closed)
// ============================================================================
async function claimEventId(eventId: string, eventType: string): Promise<boolean> {
  const ref = db.collection("stripeWebhookEvents").doc(eventId);
  try {
    await ref.create({
      eventId,
      eventType,
      processedAt: FieldValue.serverTimestamp(),
    });
    return true;
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err
        ? (err as { code?: unknown }).code
        : null;
    if (code === 6 || code === "already-exists") {
      return false;
    }
    throw err;
  }
}

export const stripeWebhook = onRequest(
  { secrets: [stripeSecretKey, stripeWebhookSecret] },
  async (req, res) => {
    const webhookSecret = stripeWebhookSecret.value();
    if (!webhookSecret) {
      console.error("[stripeWebhook] STRIPE_WEBHOOK_SECRET is missing; failing closed.");
      res.status(500).send("Webhook secret not configured.");
      return;
    }

    const sig = req.headers["stripe-signature"];
    if (typeof sig !== "string" || !sig) {
      res.status(400).send("Missing Stripe signature header.");
      return;
    }

    const stripe = getStripe();

    // Try v2 thin event parsing first when payload matches v2 notification envelope
    let rawJson: { id?: string; object?: string; type?: string } = {};
    try {
      rawJson = JSON.parse(req.rawBody.toString("utf8")) as {
        id?: string;
        object?: string;
        type?: string;
      };
    } catch {
      res.status(400).send("Invalid webhook JSON body.");
      return;
    }

    if (rawJson.object === "v2.core.event") {
      let notification: ReturnType<typeof stripe.parseEventNotification>;
      try {
        notification = stripe.parseEventNotification(req.rawBody, sig, webhookSecret);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Invalid thin event signature";
        res.status(400).send(`Thin Event Signature Error: ${msg}`);
        return;
      }

      if (!(await claimEventId(notification.id, notification.type))) {
        res.json({ received: true, duplicate: true });
        return;
      }

      try {
        switch (notification.type) {
          case "v2.core.account.updated":
          case "v2.core.account[requirements].updated":
          case "v2.core.account[configuration.recipient].capability_status_updated":
          case "v2.core.account[configuration.merchant].capability_status_updated": {
            const related = (notification as { related_object?: { id?: string } }).related_object;
            const accountId = related?.id;
            if (accountId) {
              const snap = await db
                .collection("taskerProfiles")
                .where("stripeAccountId", "==", accountId)
                .limit(1)
                .get();
              if (!snap.empty) {
                await syncAccountFromStripeV2(stripe, accountId, snap.docs[0].id);
              }
            }
            break;
          }
          default:
            break;
        }
      } catch (err) {
        console.error(`[stripeWebhook] Error handling thin event ${notification.type}:`, err);
      }

      res.json({ received: true });
      return;
    }

    // Standard snapshot webhook events
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.rawBody, sig, webhookSecret);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid signature";
      res.status(400).send(`Webhook Signature Error: ${msg}`);
      return;
    }

    if (!(await claimEventId(event.id, event.type))) {
      res.json({ received: true, duplicate: true });
      return;
    }

    try {
      switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded": {
          const session = event.data.object as Stripe.Checkout.Session;
          const taskId = session.metadata?.taskId;
          if (session.payment_status !== "unpaid" && taskId && ID_PATTERN.test(taskId)) {
            const taskRef = db.collection("tasks").doc(taskId);
            const taskSnap = await taskRef.get();
            if (taskSnap.exists && taskSnap.data()?.paymentStatus !== "refunded") {
              await taskRef.update({
                assignedTaskerUid: session.metadata?.taskerUid ?? "",
                assignedTaskerName: session.metadata?.taskerName ?? "Tasker",
                escrowAmount: (session.amount_total ?? 0) / 100,
                paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : "",
                paymentStatus: "escrow_held",
                escrowStatus: "held",
                platformFeeCents: Number(session.metadata?.platformFeeCents ?? 0),
                taskerNetCents: Number(session.metadata?.taskerNetCents ?? 0),
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          }
          break;
        }

        case "payment_intent.succeeded": {
          const pi = event.data.object as Stripe.PaymentIntent;
          const taskId = pi.metadata?.taskId;
          if (taskId && ID_PATTERN.test(taskId)) {
            const taskRef = db.collection("tasks").doc(taskId);
            const taskSnap = await taskRef.get();
            if (taskSnap.exists && taskSnap.data()?.paymentStatus !== "refunded") {
              const expanded = await withStripeRetry(() =>
                stripe.paymentIntents.retrieve(pi.id, { expand: ["latest_charge"] })
              );
              const chargeObj =
                expanded.latest_charge && typeof expanded.latest_charge === "object"
                  ? expanded.latest_charge
                  : null;
              const transferId =
                typeof chargeObj?.transfer === "string"
                  ? chargeObj.transfer
                  : chargeObj?.transfer?.id ?? "";

              const batch = db.batch();
              batch.update(taskRef, {
                paymentStatus: transferId ? "paid" : "escrow_held",
                escrowStatus: "held",
                ...(transferId ? { stripeTransferId: transferId, paidAt: FieldValue.serverTimestamp() } : {}),
                lastPaymentError: "",
                updatedAt: FieldValue.serverTimestamp(),
              });
              if (transferId) {
                const task = taskSnap.data() ?? {};
                batch.set(
                  db.collection("transactions").doc(`payout_${taskId}`),
                  {
                    type: "payout",
                    taskId,
                    taskerId: String(task.assignedTaskerUid ?? pi.metadata?.taskerId ?? ""),
                    customerId: String(task.posterUid ?? pi.metadata?.customerId ?? ""),
                    grossAmountCents: pi.amount,
                    platformFeeCents: Number(task.platformFeeCents ?? pi.application_fee_amount ?? 0),
                    netPayoutCents: Number(
                      task.taskerNetCents ??
                        pi.amount - Number(pi.application_fee_amount ?? 0)
                    ),
                    stripeTransferId: transferId,
                    createdAt: FieldValue.serverTimestamp(),
                  },
                  { merge: true }
                );
              }
              await batch.commit();
            }
          }
          break;
        }

        case "payment_intent.payment_failed": {
          const pi = event.data.object as Stripe.PaymentIntent;
          const taskId = pi.metadata?.taskId;
          if (taskId && ID_PATTERN.test(taskId)) {
            const taskRef = db.collection("tasks").doc(taskId);
            const taskSnap = await taskRef.get();
            if (taskSnap.exists) {
              await taskRef.update({
                paymentStatus: "pending_payment",
                lastPaymentError:
                  String(pi.last_payment_error?.message || "Payment failed").slice(0, 240),
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          }
          break;
        }

        case "charge.refunded": {
          const charge = event.data.object as Stripe.Charge;
          const piId =
            typeof charge.payment_intent === "string"
              ? charge.payment_intent
              : charge.payment_intent?.id;
          if (piId) {
            const snap = await db
              .collection("tasks")
              .where("paymentIntentId", "==", piId)
              .limit(1)
              .get();
            if (!snap.empty) {
              const latestRefundId = charge.refunds?.data?.[0]?.id ?? "";
              await snap.docs[0].ref.update({
                paymentStatus: "refunded",
                ...(latestRefundId ? { stripeRefundId: latestRefundId } : {}),
                refundedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          }
          break;
        }

        case "charge.dispute.created": {
          const dispute = event.data.object as Stripe.Dispute;
          const piId =
            typeof dispute.payment_intent === "string"
              ? dispute.payment_intent
              : dispute.payment_intent?.id;
          if (piId) {
            const snap = await db
              .collection("tasks")
              .where("paymentIntentId", "==", piId)
              .limit(1)
              .get();
            if (!snap.empty) {
              await snap.docs[0].ref.update({
                stripeDisputeId: dispute.id,
                stripeDisputeStatus: String(dispute.status || "needs_response").slice(0, 60),
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          }
          break;
        }

        case "payout.failed": {
          const payout = event.data.object as Stripe.Payout;
          console.error(
            `[stripeWebhook] payout.failed ${payout.id}: ${payout.failure_code ?? "unknown"} ${payout.failure_message ?? ""}`
          );
          break;
        }

        default:
          break;
      }
    } catch (err) {
      console.error(`[stripeWebhook] Error handling snapshot event ${event.type}:`, err);
    }

    res.json({ received: true });
  }
);
