import {
  collection,
  documentId,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { apiRequest } from './apiClient';
import type {
  BusinessProfile,
  ChatMessage,
  ChatSender,
  PaymentStatus,
  PosterProfile,
  TaskItem,
  TaskOffer,
  TaskerPayoutsResponse,
  TaskerProfileCloud,
  UserSettings,
} from '../types/marketplace';

export const DEFAULT_TASKS_PAGE_SIZE = 20;
export const DEFAULT_OFFERS_PAGE_SIZE = 15;
export const DEFAULT_MESSAGES_PAGE_SIZE = 25;
export const DEFAULT_TASKERS_PAGE_SIZE = 15;

export interface PaginatedTasksResult {
  tasks: TaskItem[];
  nextCursor: string | null;
}

export interface PaginatedTaskersResult {
  taskers: TaskerProfileCloud[];
  nextCursor: string | null;
}

export interface PaginatedOffersResult {
  offers: TaskOffer[];
  nextCursor: string | null;
}

export interface PaginatedMessagesResult {
  messages: ChatMessage[];
  nextCursor: string | null;
}

function formatTimeLabel(raw: unknown): string {
  if (raw && typeof raw === 'object' && 'toDate' in raw && typeof (raw as { toDate: () => Date }).toDate === 'function') {
    const d = (raw as { toDate: () => Date }).toDate();
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  if (typeof raw === 'string' && raw) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
  }
  return 'Just now';
}

function parseTaskDoc(docSnap: QueryDocumentSnapshot<DocumentData>): TaskItem {
  const d = docSnap.data();
  return {
    id: String(d.id || docSnap.id),
    posterUid: String(d.posterUid || ''),
    posterName: String(d.posterName || 'Poster'),
    isCloud: true,
    title: String(d.title || ''),
    category: String(d.category || 'Something else'),
    location: String(d.location || ''),
    budget: Number(d.budget || 0),
    offersCount: Number(d.offersCount || 0),
    messagesCount: Number(d.messagesCount || 0),
    when: String(d.when || 'Flexible'),
    desc: String(d.desc || ''),
    lat: Number(d.lat || 30.2672),
    lng: Number(d.lng || -97.7431),
    offsetLat: Number(d.offsetLat || 0),
    offsetLng: Number(d.offsetLng || 0),
    escrowStatus: (d.escrowStatus as TaskItem['escrowStatus']) || 'pending',
    escrowAmount: Number(d.escrowAmount || d.budget || 0),
    assignedTaskerUid: String(d.assignedTaskerUid || ''),
    assignedTasker: d.assignedTaskerName ? String(d.assignedTaskerName) : undefined,
    completedAt: d.completedAtLabel ? String(d.completedAtLabel) : undefined,
    paymentStatus:
      d.paymentStatus === 'pending_payment' ||
      d.paymentStatus === 'escrow_held' ||
      d.paymentStatus === 'paid' ||
      d.paymentStatus === 'refunded'
        ? (d.paymentStatus as PaymentStatus)
        : undefined,
    platformFeePercent:
      typeof d.platformFeePercent === 'number' && Number.isFinite(d.platformFeePercent)
        ? d.platformFeePercent
        : undefined,
    platformFeeCents:
      typeof d.platformFeeCents === 'number' && Number.isFinite(d.platformFeeCents)
        ? d.platformFeeCents
        : undefined,
    taskerNetCents:
      typeof d.taskerNetCents === 'number' && Number.isFinite(d.taskerNetCents)
        ? d.taskerNetCents
        : undefined,
    stripeTransferId:
      typeof d.stripeTransferId === 'string' && d.stripeTransferId
        ? d.stripeTransferId
        : undefined,
    stripeRefundId:
      typeof d.stripeRefundId === 'string' && d.stripeRefundId
        ? d.stripeRefundId
        : undefined,
    stripeDisputeId:
      typeof d.stripeDisputeId === 'string' && d.stripeDisputeId
        ? d.stripeDisputeId
        : undefined,
    stripeDisputeStatus:
      typeof d.stripeDisputeStatus === 'string' && d.stripeDisputeStatus
        ? d.stripeDisputeStatus
        : undefined,
    lastPaymentError:
      typeof d.lastPaymentError === 'string' && d.lastPaymentError
        ? d.lastPaymentError
        : undefined,
    paidAtIso:
      d.paidAt &&
      typeof d.paidAt === 'object' &&
      'toDate' in d.paidAt &&
      typeof (d.paidAt as { toDate: () => Date }).toDate === 'function'
        ? (d.paidAt as { toDate: () => Date }).toDate().toISOString()
        : typeof d.paidAt === 'string'
          ? d.paidAt
          : undefined,
    offers: [],
    messages: [],
  };
}

// ── Profiles, Settings & Roles (via Express /api/* with Bearer ID Token) ────

export async function fetchPosterProfile(_uid: string): Promise<PosterProfile | null> {
  const data = await apiRequest<{ profile: PosterProfile | null }>('/api/profiles/poster', {
    requireAuth: true,
  });
  return data?.profile ?? null;
}

export async function savePosterProfile(
  _uid: string,
  input: {
    displayName: string;
    neighborhood: string;
    bio: string;
    phone?: string;
    photoUrl: string;
  },
  _isNew?: boolean
): Promise<PosterProfile> {
  const data = await apiRequest<{ profile: PosterProfile }>('/api/profiles/poster', {
    method: 'PUT',
    body: input,
    requireAuth: true,
  });
  if (!data?.profile) throw new Error('The server did not return the saved Poster profile.');
  return data.profile;
}

export async function fetchTaskerProfile(uid: string, isSelf = false): Promise<TaskerProfileCloud | null> {
  const endpoint = isSelf
    ? '/api/profiles/tasker'
    : `/api/taskers/${encodeURIComponent(uid)}`;
  const data = await apiRequest<{ profile: TaskerProfileCloud | null }>(endpoint, {
    requireAuth: true,
  });
  return data?.profile ?? null;
}

export async function saveTaskerProfile(
  _uid: string,
  input: {
    displayName: string;
    headline: string;
    neighborhood: string;
    bio: string;
    availability?: string;
    skills: string[];
    hourlyRate: number;
    idVerified: boolean;
    insured: boolean;
    photoUrl: string;
  },
  _isNew?: boolean
): Promise<TaskerProfileCloud> {
  // Server returns authoritative rating/completedTasks without an extra client read
  const data = await apiRequest<{ profile: TaskerProfileCloud }>('/api/profiles/tasker', {
    method: 'PUT',
    body: input,
    requireAuth: true,
  });
  if (!data?.profile) throw new Error('The server did not return the saved Tasker profile.');
  return data.profile;
}

export async function fetchBusinessProfile(): Promise<BusinessProfile | null> {
  const data = await apiRequest<{ profile: BusinessProfile | null }>('/api/profiles/business', {
    requireAuth: true,
  });
  return data?.profile ?? null;
}

export async function saveBusinessProfile(input: {
  companyName: string;
  contactName: string;
  businessAddress: string;
  phone?: string;
  companyInfo: string;
  contractorRequirements: string;
  photoUrl: string;
}): Promise<BusinessProfile> {
  const data = await apiRequest<{ profile: BusinessProfile }>('/api/profiles/business', {
    method: 'PUT',
    body: input,
    requireAuth: true,
  });
  if (!data?.profile) throw new Error('The server did not return the saved Business profile.');
  return data.profile;
}

export async function fetchUserSettings(): Promise<UserSettings> {
  const data = await apiRequest<{ settings: UserSettings }>('/api/settings/account', {
    requireAuth: true,
  });
  return data.settings;
}

export async function saveUserSettings(
  input: Omit<UserSettings, 'uid' | 'createdAt' | 'updatedAt'>
): Promise<UserSettings> {
  const data = await apiRequest<{ settings: UserSettings }>('/api/settings/account', {
    method: 'PUT',
    body: input,
    requireAuth: true,
  });
  return data.settings;
}

export async function deleteAccountCloudData(): Promise<{ ok: boolean; deletedCount: number }> {
  return apiRequest<{ ok: boolean; deletedCount: number }>('/api/account/profile-data', {
    method: 'DELETE',
    requireAuth: true,
  });
}

export async function checkIsAdmin(): Promise<boolean> {
  try {
    const data = await apiRequest<{ isAdmin?: boolean }>('/api/admin/me', {
      requireAuth: true,
    });
    return Boolean(data.isAdmin);
  } catch {
    return false;
  }
}

export async function listPublicTaskers(
  pageSize = DEFAULT_TASKERS_PAGE_SIZE,
  cursor?: string | null
): Promise<PaginatedTaskersResult> {
  const params = new URLSearchParams({ pageSize: String(pageSize) });
  if (cursor) params.set('cursor', cursor);
  return apiRequest<PaginatedTaskersResult>(`/api/taskers?${params.toString()}`, {
    requireAuth: true,
  });
}

export async function fetchTaskerCompletedPayouts(
  pageSize = 50,
  cursor?: string | null
): Promise<TaskerPayoutsResponse> {
  const params = new URLSearchParams({ pageSize: String(pageSize) });
  if (cursor) params.set('cursor', cursor);
  return apiRequest<TaskerPayoutsResponse>(`/api/profiles/tasker/payouts?${params.toString()}`, {
    requireAuth: true,
  });
}

export async function fetchMarketplaceFeePercent(): Promise<number> {
  try {
    const data = await apiRequest<{ platformFeePercent?: number }>('/api/settings/marketplace', {
      requireAuth: true,
    });
    const raw = Number(data.platformFeePercent ?? 15);
    return Number.isFinite(raw) ? Math.min(50, Math.max(0, raw)) : 15;
  } catch {
    return 15;
  }
}

// ── Tasks: Scoped Paginated Reads & Real-Time Listeners ──────────────────────

export async function fetchCloudTasksPage(options: {
  scope?: 'open' | 'posted' | 'assigned';
  category?: string;
  pageSize?: number;
  cursor?: string | null;
} = {}): Promise<PaginatedTasksResult> {
  const params = new URLSearchParams({
    scope: options.scope ?? 'open',
    pageSize: String(options.pageSize ?? DEFAULT_TASKS_PAGE_SIZE),
  });
  if (options.category && options.category !== 'All') {
    params.set('category', options.category);
  }
  if (options.cursor) {
    params.set('cursor', options.cursor);
  }
  return apiRequest<PaginatedTasksResult>(`/api/tasks?${params.toString()}`, {
    requireAuth: true,
  });
}

export function subscribeToOpenCloudTasks(
  onData: (tasks: TaskItem[], hasMore: boolean) => void,
  onError?: (err: unknown) => void,
  pageLimit = DEFAULT_TASKS_PAGE_SIZE
): Unsubscribe {
  const path = 'tasks';
  const q = query(
    collection(db, path),
    where('escrowStatus', '==', 'pending'),
    orderBy('createdAt', 'desc'),
    orderBy(documentId(), 'desc'),
    limit(pageLimit + 1)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const hasMore = snapshot.docs.length > pageLimit;
      const docs = hasMore ? snapshot.docs.slice(0, pageLimit) : snapshot.docs;
      onData(docs.map(parseTaskDoc), hasMore);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeToMyPostedTasks(
  uid: string,
  onData: (tasks: TaskItem[]) => void,
  onError?: (err: unknown) => void,
  pageLimit = DEFAULT_TASKS_PAGE_SIZE
): Unsubscribe {
  const path = 'tasks';
  const q = query(
    collection(db, path),
    where('posterUid', '==', uid),
    orderBy('createdAt', 'desc'),
    orderBy(documentId(), 'desc'),
    limit(pageLimit)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map(parseTaskDoc));
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeToMyAssignedTasks(
  uid: string,
  onData: (tasks: TaskItem[]) => void,
  onError?: (err: unknown) => void,
  pageLimit = DEFAULT_TASKS_PAGE_SIZE
): Unsubscribe {
  const path = 'tasks';
  const q = query(
    collection(db, path),
    where('assignedTaskerUid', '==', uid),
    orderBy('createdAt', 'desc'),
    orderBy(documentId(), 'desc'),
    limit(pageLimit)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map(parseTaskDoc));
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function createCloudTask(input: {
  posterUid: string;
  posterName: string;
  title: string;
  category: string;
  location: string;
  desc: string;
  when: string;
  budget: number;
  lat: number;
  lng: number;
  offsetLat: number;
  offsetLng: number;
}): Promise<string> {
  const data = await apiRequest<{ taskId: string }>('/api/tasks', {
    method: 'POST',
    body: input,
    requireAuth: true,
  });
  return data.taskId;
}

export async function deleteCloudTask(taskId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
}

// ── Offers & Messages (Least-Privilege Scoped + Paginated) ───────────────────

export function subscribeToTaskOffers(
  taskId: string,
  viewerUid: string,
  isPoster: boolean,
  onData: (offers: TaskOffer[], hasMore: boolean) => void,
  pageLimit = DEFAULT_OFFERS_PAGE_SIZE
): Unsubscribe {
  const path = `tasks/${taskId}/offers`;
  const constraints = isPoster
    ? [
        where('taskId', '==', taskId),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(pageLimit + 1),
      ]
    : [
        where('taskId', '==', taskId),
        where('taskerUid', '==', viewerUid),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(pageLimit + 1),
      ];

  const q = query(collection(db, 'tasks', taskId, 'offers'), ...constraints);

  return onSnapshot(
    q,
    (snapshot) => {
      const hasMore = snapshot.docs.length > pageLimit;
      const docs = hasMore ? snapshot.docs.slice(0, pageLimit) : snapshot.docs;
      const offers: TaskOffer[] = docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: String(d.id || docSnap.id),
          taskerUid: String(d.taskerUid || ''),
          taskerName: String(d.taskerName || 'Tasker'),
          taskerRating: Number(d.taskerRating ?? 5),
          completedTasks: Number(d.completedTasks ?? 0),
          amount: Number(d.amount || 0),
          message: String(d.message || ''),
          createdAt: formatTimeLabel(d.createdAt),
        };
      });
      onData(offers, hasMore);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function fetchTaskOffersPage(
  taskId: string,
  isPoster: boolean,
  pageSize = DEFAULT_OFFERS_PAGE_SIZE,
  cursor?: string | null
): Promise<PaginatedOffersResult> {
  const params = new URLSearchParams({
    scope: isPoster ? 'poster' : 'mine',
    pageSize: String(pageSize),
  });
  if (cursor) params.set('cursor', cursor);
  return apiRequest<PaginatedOffersResult>(
    `/api/tasks/${encodeURIComponent(taskId)}/offers?${params.toString()}`,
    { requireAuth: true }
  );
}

export function subscribeToTaskMessages(
  taskId: string,
  viewerUid: string,
  isTaskParticipant: boolean,
  onData: (messages: ChatMessage[], hasMore: boolean) => void,
  pageLimit = DEFAULT_MESSAGES_PAGE_SIZE,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `tasks/${taskId}/messages`;
  // Fetch the latest page descending and reverse in memory for chronological display
  const constraints = isTaskParticipant
    ? [
        where('taskId', '==', taskId),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(pageLimit + 1),
      ]
    : [
        where('taskId', '==', taskId),
        where('authorUid', '==', viewerUid),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(pageLimit + 1),
      ];

  const q = query(collection(db, 'tasks', taskId, 'messages'), ...constraints);

  return onSnapshot(
    q,
    (snapshot) => {
      const hasMore = snapshot.docs.length > pageLimit;
      const docs = hasMore ? snapshot.docs.slice(0, pageLimit) : snapshot.docs;
      const messages: ChatMessage[] = docs
        .map((docSnap) => {
          const d = docSnap.data();
          const amt = Number(d.proposedAmount || 0);
          return {
            id: String(d.id || docSnap.id),
            sender: (d.senderRole as ChatSender) || 'customer',
            senderName: String(d.senderName || 'User'),
            authorUid: String(d.authorUid || ''),
            text: String(d.text || ''),
            timestamp: formatTimeLabel(d.createdAt),
            proposedAmount: amt > 0 ? amt : undefined,
          };
        })
        .reverse();
      onData(messages, hasMore);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (formattedErr) {
        if (onError) {
          onError(formattedErr);
        } else {
          throw formattedErr;
        }
      }
    }
  );
}

export async function fetchTaskMessagesPage(
  taskId: string,
  isTaskParticipant: boolean,
  pageSize = DEFAULT_MESSAGES_PAGE_SIZE,
  cursor?: string | null
): Promise<PaginatedMessagesResult> {
  const params = new URLSearchParams({
    scope: isTaskParticipant ? 'participant' : 'mine',
    pageSize: String(pageSize),
  });
  if (cursor) params.set('cursor', cursor);
  return apiRequest<PaginatedMessagesResult>(
    `/api/tasks/${encodeURIComponent(taskId)}/messages?${params.toString()}`,
    { requireAuth: true }
  );
}

export async function submitCloudOffer(
  taskId: string,
  input: {
    taskerUid: string;
    taskerName: string;
    taskerRating: number;
    completedTasks: number;
    amount: number;
    message: string;
  }
): Promise<void> {
  await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/offers`, {
    method: 'POST',
    body: input,
    requireAuth: true,
  });
}

export async function sendCloudMessage(
  taskId: string,
  input: {
    authorUid: string;
    senderRole: ChatSender;
    senderName: string;
    text: string;
    proposedAmount?: number;
  }
): Promise<void> {
  await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/messages`, {
    method: 'POST',
    body: input,
    requireAuth: true,
  });
}

export async function acceptCloudOfferIntoEscrow(
  taskId: string,
  _posterUid: string,
  posterName: string,
  offer: TaskOffer
): Promise<void> {
  await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/accept-offer`, {
    method: 'POST',
    body: { posterName, offer },
    requireAuth: true,
  });
}

export async function markCloudTaskComplete(
  taskId: string,
  _posterUid: string,
  posterName: string,
  escrowAmount: number
): Promise<void> {
  await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/complete`, {
    method: 'POST',
    body: { posterName, escrowAmount },
    requireAuth: true,
  });
}
