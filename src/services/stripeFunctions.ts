import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';
import type { StripeTransfersStatus } from '../types/marketplace';

export interface ConnectOnboardingResponse {
  url: string;
  stripeAccountId: string;
}

export interface ConnectAccountStatusResponse {
  stripeAccountId: string;
  stripeTransfersStatus: StripeTransfersStatus;
  stripeRequirementsDue: string[];
  payoutsEnabled: boolean;
}

export interface ExpressDashboardLinkResponse {
  url: string;
}

export interface CreatePaymentIntentResponse {
  clientSecret: string | null;
  platformFeeCents: number;
  taskerNetCents: number;
}

export interface ReleasePayoutResponse {
  success: boolean;
  transferId: string;
}

export interface RefundPaymentResponse {
  success: boolean;
  refundId: string;
}

export async function createTaskCheckout(taskId: string, offerId: string): Promise<string> {
  const fn = httpsCallable<{ taskId: string; offerId: string }, { url: string }>(
    functions,
    'createTaskCheckoutSession'
  );
  const result = await fn({ taskId, offerId });
  if (!result.data?.url || !isSafeHttpsUrl(result.data.url)) {
    throw new Error('Stripe returned an invalid checkout URL.');
  }
  return result.data.url;
}

function formatCallableError(fnName: string, err: unknown): Error {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const message = err instanceof Error ? err.message : String(err);

  if (
    code === 'functions/not-found' ||
    code === 'functions/internal' ||
    message.toLowerCase().includes('cors') ||
    message.toLowerCase().includes('failed to fetch')
  ) {
    return new Error(
      `Stripe Connect service "${fnName}" is not deployed yet. Deploy functions with STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET configured to activate live onboarding and payouts.`
    );
  }
  return new Error(message || `Failed to call ${fnName}.`);
}

export function isSafeHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function requestConnectOnboardingLink(options?: {
  userId?: string;
  returnPath?: '/' | '/admin';
}): Promise<ConnectOnboardingResponse> {
  try {
    const fn = httpsCallable<
      { userId?: string; returnPath?: '/' | '/admin' },
      ConnectOnboardingResponse
    >(functions, 'createConnectOnboardingLink');
    const result = await fn(options ?? {});
    if (!result.data?.url || !isSafeHttpsUrl(result.data.url)) {
      throw new Error('Stripe returned an invalid onboarding URL.');
    }
    return result.data;
  } catch (err) {
    throw formatCallableError('createConnectOnboardingLink', err);
  }
}

export async function syncConnectAccountStatus(
  userId?: string
): Promise<ConnectAccountStatusResponse> {
  try {
    const fn = httpsCallable<{ userId?: string }, ConnectAccountStatusResponse>(
      functions,
      'syncConnectAccountStatus'
    );
    const result = await fn(userId ? { userId } : {});
    return result.data;
  } catch (err) {
    throw formatCallableError('syncConnectAccountStatus', err);
  }
}

export async function requestExpressDashboardLink(): Promise<ExpressDashboardLinkResponse> {
  try {
    const fn = httpsCallable<Record<string, never>, ExpressDashboardLinkResponse>(
      functions,
      'createExpressDashboardLink'
    );
    const result = await fn({});
    if (!result.data?.url || !isSafeHttpsUrl(result.data.url)) {
      throw new Error('Stripe returned an invalid Express Dashboard URL.');
    }
    return result.data;
  } catch (err) {
    throw formatCallableError('createExpressDashboardLink', err);
  }
}

export async function requestTaskPaymentIntent(
  taskId: string
): Promise<CreatePaymentIntentResponse> {
  try {
    const fn = httpsCallable<{ taskId: string }, CreatePaymentIntentResponse>(
      functions,
      'createTaskPaymentIntent'
    );
    const result = await fn({ taskId });
    return result.data;
  } catch (err) {
    throw formatCallableError('createTaskPaymentIntent', err);
  }
}

export async function releaseTaskerPayout(taskId: string): Promise<ReleasePayoutResponse> {
  try {
    const fn = httpsCallable<{ taskId: string }, ReleasePayoutResponse>(
      functions,
      'releaseTaskerPayout'
    );
    const result = await fn({ taskId });
    return result.data;
  } catch (err) {
    throw formatCallableError('releaseTaskerPayout', err);
  }
}

export async function refundTaskPayment(
  taskId: string,
  reason: string,
  refundApplicationFee = false
): Promise<RefundPaymentResponse> {
  try {
    const fn = httpsCallable<
      { taskId: string; reason: string; refundApplicationFee: boolean },
      RefundPaymentResponse
    >(functions, 'refundTaskPayment');
    const result = await fn({ taskId, reason, refundApplicationFee });
    return result.data;
  } catch (err) {
    throw formatCallableError('refundTaskPayment', err);
  }
}
