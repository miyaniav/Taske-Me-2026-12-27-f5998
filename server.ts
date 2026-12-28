import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseAppletConfig>;
  if (!raw.projectId || !raw.firestoreDatabaseId) {
    throw new Error('firebase-applet-config.json is missing projectId or firestoreDatabaseId.');
  }
  return {
    projectId: raw.projectId,
    firestoreDatabaseId: raw.firestoreDatabaseId,
  };
}

const firebaseConfig = loadFirebaseConfig();
const DOC_NAME_PREFIX = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/${DOC_NAME_PREFIX}`;

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

interface FirestoreValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  referenceValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

interface AuthContext {
  token: string;
  uid: string;
  email: string;
  emailVerified: boolean;
}

const ADMIN_BOOTSTRAP_EMAIL = 'chris@inthewindav.com';
const DEFAULT_PLATFORM_FEE_PERCENT = 15;

class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code = 'API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

function assertValidId(value: unknown, label: string): string {
  if (!isValidId(value)) {
    throw new ApiError(400, `Invalid ${label}.`, 'INVALID_ID');
  }
  return value;
}

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback.slice(0, maxLen);
  return value.trim().slice(0, maxLen);
}

function sanitizePhotoUrl(value: unknown): string {
  const raw = clampString(value, 500);
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return raw;
    }
    return '';
  } catch {
    return '';
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function parsePageSize(raw: unknown, defaultSize: number, maxSize: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return defaultSize;
  return Math.min(maxSize, Math.max(1, Math.floor(n)));
}

function encodeCursor(payload: Record<string, string | number>): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor<T extends Record<string, unknown>>(raw: unknown): T | null {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 512) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as T;
  } catch {
    return null;
  }
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  if (!token || /\s/.test(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  return token;
}

function decodeTokenClaims(
  token: string
): { uid: string; email: string; emailVerified: boolean } | null {
  try {
    const payloadSegment = token.split('.')[1];
    if (!payloadSegment) return null;
    const normalized = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const decoded = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as {
      user_id?: unknown;
      sub?: unknown;
      exp?: unknown;
      email?: unknown;
      email_verified?: unknown;
    };
    if (typeof decoded.exp === 'number' && decoded.exp * 1000 <= Date.now()) {
      return null;
    }
    const uid =
      typeof decoded.user_id === 'string'
        ? decoded.user_id
        : typeof decoded.sub === 'string'
          ? decoded.sub
          : '';
    if (!isValidId(uid)) return null;
    return {
      uid,
      email: typeof decoded.email === 'string' ? decoded.email.toLowerCase() : '',
      emailVerified: decoded.email_verified === true,
    };
  } catch {
    return null;
  }
}

function requireAuth(req: Request): AuthContext {
  const token = extractBearerToken(req);
  if (!token) {
    throw new ApiError(401, 'Authentication required. Please sign in first.', 'UNAUTHENTICATED');
  }
  const claims = decodeTokenClaims(token);
  if (!claims) {
    throw new ApiError(401, 'Your session token is invalid or expired. Please sign in again.', 'INVALID_TOKEN');
  }
  return { token, ...claims };
}

async function requireAdmin(req: Request): Promise<AuthContext> {
  const authCtx = requireAuth(req);
  if (!authCtx.emailVerified) {
    throw new ApiError(403, 'A verified email account is required for admin access.', 'ADMIN_FORBIDDEN');
  }
  if (authCtx.email === ADMIN_BOOTSTRAP_EMAIL) {
    return authCtx;
  }
  const adminDoc = await firestoreGetDoc(['admins', authCtx.uid], authCtx.token);
  if (!adminDoc) {
    throw new ApiError(403, 'This account does not have admin access.', 'ADMIN_FORBIDDEN');
  }
  return authCtx;
}

function encodeValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { integerValue: '0' };
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(encodeValue) } };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function encodeFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) fields[key] = encodeValue(val);
  }
  return fields;
}

function decodeValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('referenceValue' in val) return val.referenceValue;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values ?? []).map(decodeValue);
  }
  if ('mapValue' in val) {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields ?? {})) {
      result[k] = decodeValue(v);
    }
    return result;
  }
  return undefined;
}

function decodeDocument(doc: FirestoreDocument): { id: string; data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    data[k] = decodeValue(v);
  }
  const id = doc.name.split('/').pop() ?? '';
  return { id, data };
}

function docPath(...segments: string[]): string {
  return `${DOC_NAME_PREFIX}/${segments.join('/')}`;
}

function toTimestampMs(value: unknown): number {
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function formatTimeLabel(value: unknown): string {
  const ms = toTimestampMs(value);
  if (!ms) return 'Just now';
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function mapFirestoreError(status: number, body: unknown): ApiError {
  const errObj = (body as { error?: { status?: string; message?: string } })?.error;
  const fsStatus = errObj?.status ?? '';
  const fsMessage = typeof errObj?.message === 'string' ? errObj.message : '';

  if (status === 401 || fsStatus === 'UNAUTHENTICATED') {
    return new ApiError(401, 'Authentication failed. Please sign in again.', 'UNAUTHENTICATED');
  }
  if (status === 403 || fsStatus === 'PERMISSION_DENIED') {
    return new ApiError(403, 'You do not have permission to perform this action.', 'PERMISSION_DENIED');
  }
  if (status === 404 || fsStatus === 'NOT_FOUND') {
    return new ApiError(404, 'Requested record was not found.', 'NOT_FOUND');
  }
  if (status === 409 || fsStatus === 'ALREADY_EXISTS' || fsStatus === 'FAILED_PRECONDITION') {
    return new ApiError(409, 'This record changed or already exists. Please refresh and try again.', 'CONFLICT');
  }
  if (status === 400 || fsStatus === 'INVALID_ARGUMENT') {
    return new ApiError(400, fsMessage || 'Invalid request data.', 'INVALID_ARGUMENT');
  }
  return new ApiError(502, 'Database request failed. Please try again shortly.', 'UPSTREAM_ERROR');
}

async function firestoreFetch<T>(
  relativePath: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${FIRESTORE_BASE_URL}${relativePath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    let errorBody: unknown = null;
    try {
      errorBody = await response.json();
    } catch {
      errorBody = null;
    }
    throw mapFirestoreError(response.status, errorBody);
  }

  if (response.status === 204) {
    return {} as T;
  }
  return (await response.json()) as T;
}

async function firestoreGetDoc(
  segments: string[],
  token?: string | null
): Promise<Record<string, unknown> | null> {
  try {
    const doc = await firestoreFetch<FirestoreDocument>(`/${segments.join('/')}`, {
      method: 'GET',
      token,
    });
    return decodeDocument(doc).data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

async function firestoreRunQuery(
  parentSegments: string[],
  structuredQuery: Record<string, unknown>,
  token?: string | null
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const prefix = parentSegments.length > 0 ? `/${parentSegments.join('/')}` : '';
  const rows = await firestoreFetch<Array<{ document?: FirestoreDocument }>>(
    `${prefix}:runQuery`,
    {
      method: 'POST',
      token,
      body: { structuredQuery },
    }
  );
  if (!Array.isArray(rows)) return [];
  return rows.filter((r) => Boolean(r.document)).map((r) => decodeDocument(r.document!));
}

async function firestoreCommit(writes: Record<string, unknown>[], token: string): Promise<void> {
  await firestoreFetch(':commit', {
    method: 'POST',
    token,
    body: { writes },
  });
}

function mapTaskRecord(d: Record<string, unknown>) {
  const budget = Number(d.budget ?? 0);
  const assignedName = typeof d.assignedTaskerName === 'string' ? d.assignedTaskerName : '';
  const completedLabel = typeof d.completedAtLabel === 'string' ? d.completedAtLabel : '';
  return {
    id: String(d.id ?? ''),
    posterUid: String(d.posterUid ?? ''),
    posterName: String(d.posterName ?? 'Poster'),
    isCloud: true,
    title: String(d.title ?? ''),
    category: String(d.category ?? 'Something else'),
    location: String(d.location ?? ''),
    budget,
    offersCount: Number(d.offersCount ?? 0),
    messagesCount: Number(d.messagesCount ?? 0),
    when: String(d.when ?? 'Flexible'),
    desc: String(d.desc ?? ''),
    lat: Number(d.lat ?? 30.2672),
    lng: Number(d.lng ?? -97.7431),
    offsetLat: Number(d.offsetLat ?? 0),
    offsetLng: Number(d.offsetLng ?? 0),
    escrowStatus: (d.escrowStatus === 'held' || d.escrowStatus === 'released'
      ? d.escrowStatus
      : 'pending') as 'pending' | 'held' | 'released',
    escrowAmount: Number(d.escrowAmount ?? budget),
    assignedTaskerUid: String(d.assignedTaskerUid ?? ''),
    assignedTasker: assignedName || undefined,
    completedAt: completedLabel || undefined,
    paymentStatus:
      d.paymentStatus === 'pending_payment' ||
      d.paymentStatus === 'escrow_held' ||
      d.paymentStatus === 'paid' ||
      d.paymentStatus === 'refunded'
        ? d.paymentStatus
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
    paidAtIso: typeof d.paidAt === 'string' ? d.paidAt : undefined,
    offers: [],
    messages: [],
    createdAtIso: typeof d.createdAt === 'string' ? d.createdAt : '',
  };
}

function mapOfferRecord(d: Record<string, unknown>) {
  return {
    id: String(d.id ?? ''),
    taskerUid: String(d.taskerUid ?? ''),
    taskerName: String(d.taskerName ?? 'Tasker'),
    taskerRating: Number(d.taskerRating ?? 5),
    completedTasks: Number(d.completedTasks ?? 0),
    amount: Number(d.amount ?? 0),
    message: String(d.message ?? ''),
    createdAt: formatTimeLabel(d.createdAt),
    createdAtIso: typeof d.createdAt === 'string' ? d.createdAt : '',
  };
}

function mapMessageRecord(d: Record<string, unknown>) {
  const amt = Number(d.proposedAmount ?? 0);
  return {
    id: String(d.id ?? ''),
    sender: d.senderRole === 'tasker' ? 'tasker' : 'customer',
    senderName: String(d.senderName ?? 'User'),
    authorUid: String(d.authorUid ?? ''),
    text: String(d.text ?? ''),
    timestamp: formatTimeLabel(d.createdAt),
    proposedAmount: amt > 0 ? amt : undefined,
    createdAtIso: typeof d.createdAt === 'string' ? d.createdAt : '',
  };
}

function fieldFilter(fieldPath: string, op: string, value: FirestoreValue): Record<string, unknown> {
  return {
    fieldFilter: {
      field: { fieldPath },
      op,
      value,
    },
  };
}

function asyncRoute(
  handler: (req: Request, res: Response) => Promise<void>
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request body.', code: 'INVALID_JSON' });
      return;
    }
    next(err);
  });

  // ── Health Check ───────────────────────────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'task-me-api' });
  });

  // ── Poster Profile Routes (Strictly Owner-Only) ────────────────────────────
  app.get(
    '/api/profiles/poster',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const profile = await firestoreGetDoc(['posterProfiles', uid], token);
      res.json({ profile });
    })
  );

  app.put(
    '/api/profiles/poster',
    asyncRoute(async (req, res) => {
      const { token, uid, emailVerified } = requireAuth(req);
      if (!emailVerified) {
        throw new ApiError(403, 'Please verify your email address before saving your profile.', 'EMAIL_NOT_VERIFIED');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;

      const displayName = clampString(body.displayName, 80, 'Task Me Poster');
      const neighborhood = clampString(body.neighborhood, 100, 'Atlanta, GA');
      const bio = clampString(body.bio, 500, '');
      const phone = clampString(body.phone, 40, '');
      const photoUrl = sanitizePhotoUrl(body.photoUrl);

      if (!displayName || !neighborhood) {
        throw new ApiError(400, 'Display name and neighborhood are required.', 'VALIDATION_ERROR');
      }

      const existing = await firestoreGetDoc(['posterProfiles', uid], token);
      const targetDoc = docPath('posterProfiles', uid);

      if (existing === null) {
        await firestoreCommit(
          [
            {
              update: {
                name: targetDoc,
                fields: encodeFields({ uid, displayName, neighborhood, bio, phone, photoUrl }),
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: { exists: false },
            },
          ],
          token
        );
      } else {
        await firestoreCommit(
          [
            {
              update: {
                name: targetDoc,
                fields: encodeFields({ displayName, neighborhood, bio, phone, photoUrl }),
              },
              updateMask: { fieldPaths: ['displayName', 'neighborhood', 'bio', 'phone', 'photoUrl'] },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              currentDocument: { exists: true },
            },
          ],
          token
        );
      }

      res.json({
        profile: {
          uid,
          displayName,
          neighborhood,
          bio,
          phone,
          photoUrl,
          accountStatus: existing?.accountStatus ?? 'pending',
        },
      });
    })
  );

  // ── Tasker Profile Routes (Auth Required) ──────────────────────────────────
  app.get(
    '/api/profiles/tasker',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const profile = await firestoreGetDoc(['taskerProfiles', uid], token);
      res.json({ profile });
    })
  );

  app.put(
    '/api/profiles/tasker',
    asyncRoute(async (req, res) => {
      const { token, uid, emailVerified } = requireAuth(req);
      if (!emailVerified) {
        throw new ApiError(403, 'Please verify your email address before saving your Tasker profile.', 'EMAIL_NOT_VERIFIED');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;

      const rawSkills = Array.isArray(body.skills) ? body.skills : [];
      const skills = rawSkills
        .map((s) => clampString(s, 50))
        .filter(Boolean)
        .slice(0, 10);

      const displayName = clampString(body.displayName, 80, 'Task Me Pro');
      const headline = clampString(body.headline, 120, 'Local Task Specialist');
      const neighborhood = clampString(body.neighborhood, 100, 'Atlanta, GA');
      const bio = clampString(body.bio, 600, '');
      const availability = clampString(body.availability, 80, 'Flexible weekdays & weekends');
      const hourlyRate = clampNumber(body.hourlyRate, 15, 5000, 45);
      const idVerified = Boolean(body.idVerified);
      const insured = Boolean(body.insured);
      const photoUrl = sanitizePhotoUrl(body.photoUrl);

      if (!displayName || !headline || !neighborhood) {
        throw new ApiError(400, 'Display name, headline, and neighborhood are required.', 'VALIDATION_ERROR');
      }

      const existing = await firestoreGetDoc(['taskerProfiles', uid], token);
      const targetDoc = docPath('taskerProfiles', uid);

      if (existing === null) {
        await firestoreCommit(
          [
            {
              update: {
                name: targetDoc,
                fields: encodeFields({
                  uid,
                  displayName,
                  headline,
                  neighborhood,
                  bio,
                  availability,
                  skills,
                  hourlyRate,
                  idVerified,
                  insured,
                  rating: 5,
                  completedTasks: 0,
                  photoUrl,
                }),
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: { exists: false },
            },
          ],
          token
        );

        res.json({
          profile: {
            uid,
            displayName,
            headline,
            neighborhood,
            bio,
            availability,
            skills,
            hourlyRate,
            idVerified,
            insured,
            rating: 5,
            completedTasks: 0,
            photoUrl,
            accountStatus: 'pending',
          },
        });
        return;
      }

      await firestoreCommit(
        [
          {
            update: {
              name: targetDoc,
              fields: encodeFields({
                displayName,
                headline,
                neighborhood,
                bio,
                availability,
                skills,
                hourlyRate,
                idVerified,
                insured,
                photoUrl,
              }),
            },
            updateMask: {
              fieldPaths: [
                'displayName',
                'headline',
                'neighborhood',
                'bio',
                'availability',
                'skills',
                'hourlyRate',
                'idVerified',
                'insured',
                'photoUrl',
              ],
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: true },
          },
        ],
        token
      );

      res.json({
        profile: {
          uid,
          displayName,
          headline,
          neighborhood,
          bio,
          availability,
          skills,
          hourlyRate,
          idVerified,
          insured,
          rating: Number(existing.rating ?? 5),
          completedTasks: Number(existing.completedTasks ?? 0),
          photoUrl,
          accountStatus: existing.accountStatus ?? 'pending',
        },
      });
    })
  );

  // ── Business Profile Routes (Strictly Owner-Only) ──────────────────────────
  app.get(
    '/api/profiles/business',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const profile = await firestoreGetDoc(['businessProfiles', uid], token);
      res.json({ profile });
    })
  );

  app.put(
    '/api/profiles/business',
    asyncRoute(async (req, res) => {
      const { token, uid, emailVerified } = requireAuth(req);
      if (!emailVerified) {
        throw new ApiError(403, 'Please verify your email address before saving your Business profile.', 'EMAIL_NOT_VERIFIED');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;

      const companyName = clampString(body.companyName, 100);
      const contactName = clampString(body.contactName, 80);
      const businessAddress = clampString(body.businessAddress, 140);
      const phone = clampString(body.phone, 40, '');
      const companyInfo = clampString(body.companyInfo, 600, '');
      const contractorRequirements = clampString(body.contractorRequirements, 400, '');
      const photoUrl = sanitizePhotoUrl(body.photoUrl);

      if (!companyName || !contactName || !businessAddress) {
        throw new ApiError(
          400,
          'Company name, contact person, and business location are required.',
          'VALIDATION_ERROR'
        );
      }

      const existing = await firestoreGetDoc(['businessProfiles', uid], token);
      const targetDoc = docPath('businessProfiles', uid);

      if (existing === null) {
        await firestoreCommit(
          [
            {
              update: {
                name: targetDoc,
                fields: encodeFields({
                  uid,
                  companyName,
                  contactName,
                  businessAddress,
                  phone,
                  companyInfo,
                  contractorRequirements,
                  photoUrl,
                }),
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: { exists: false },
            },
          ],
          token
        );
      } else {
        await firestoreCommit(
          [
            {
              update: {
                name: targetDoc,
                fields: encodeFields({
                  companyName,
                  contactName,
                  businessAddress,
                  phone,
                  companyInfo,
                  contractorRequirements,
                  photoUrl,
                }),
              },
              updateMask: {
                fieldPaths: [
                  'companyName',
                  'contactName',
                  'businessAddress',
                  'phone',
                  'companyInfo',
                  'contractorRequirements',
                  'photoUrl',
                ],
              },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              currentDocument: { exists: true },
            },
          ],
          token
        );
      }

      res.json({
        profile: {
          uid,
          companyName,
          contactName,
          businessAddress,
          phone,
          companyInfo,
          contractorRequirements,
          photoUrl,
          accountStatus: existing?.accountStatus ?? 'pending',
        },
      });
    })
  );

  // ── User Account Settings & Deletion (Owner-Only) ──────────────────────────
  app.get(
    '/api/settings/account',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const raw = await firestoreGetDoc(['userSettings', uid], token);
      if (!raw) {
        res.json({
          settings: {
            uid,
            notifyBids: true,
            notifyMessages: true,
            notifyEscrow: true,
            notifyMarketing: false,
            showNeighborhoodOnly: true,
            twoStepEscrowConfirm: true,
            allowDirectoryListing: true,
            deactivated: false,
            deactivatedAt: '',
          },
        });
        return;
      }
      res.json({
        settings: {
          uid,
          notifyBids: raw.notifyBids !== false,
          notifyMessages: raw.notifyMessages !== false,
          notifyEscrow: raw.notifyEscrow !== false,
          notifyMarketing: Boolean(raw.notifyMarketing),
          showNeighborhoodOnly: raw.showNeighborhoodOnly !== false,
          twoStepEscrowConfirm: raw.twoStepEscrowConfirm !== false,
          allowDirectoryListing: raw.allowDirectoryListing !== false,
          deactivated: Boolean(raw.deactivated),
          deactivatedAt: typeof raw.deactivatedAt === 'string' ? raw.deactivatedAt : '',
        },
      });
    })
  );

  app.put(
    '/api/settings/account',
    asyncRoute(async (req, res) => {
      const { token, uid, emailVerified } = requireAuth(req);
      if (!emailVerified) {
        throw new ApiError(403, 'Please verify your email address to update account settings.', 'EMAIL_NOT_VERIFIED');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const deactivated = Boolean(body.deactivated);
      const deactivatedAt = deactivated
        ? clampString(body.deactivatedAt, 60, new Date().toISOString())
        : '';

      const settingsPayload = {
        notifyBids: body.notifyBids !== false,
        notifyMessages: body.notifyMessages !== false,
        notifyEscrow: body.notifyEscrow !== false,
        notifyMarketing: Boolean(body.notifyMarketing),
        showNeighborhoodOnly: body.showNeighborhoodOnly !== false,
        twoStepEscrowConfirm: body.twoStepEscrowConfirm !== false,
        allowDirectoryListing: body.allowDirectoryListing !== false,
        deactivated,
        deactivatedAt,
      };

      const existing = await firestoreGetDoc(['userSettings', uid], token);
      const targetDoc = docPath('userSettings', uid);

      if (existing === null) {
        await firestoreCommit(
          [
            {
              update: {
                name: targetDoc,
                fields: encodeFields({ uid, ...settingsPayload }),
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: { exists: false },
            },
          ],
          token
        );
      } else {
        await firestoreCommit(
          [
            {
              update: {
                name: targetDoc,
                fields: encodeFields(settingsPayload),
              },
              updateMask: {
                fieldPaths: [
                  'notifyBids',
                  'notifyMessages',
                  'notifyEscrow',
                  'notifyMarketing',
                  'showNeighborhoodOnly',
                  'twoStepEscrowConfirm',
                  'allowDirectoryListing',
                  'deactivated',
                  'deactivatedAt',
                ],
              },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              currentDocument: { exists: true },
            },
          ],
          token
        );
      }

      res.json({ settings: { uid, ...settingsPayload } });
    })
  );

  app.delete(
    '/api/account/profile-data',
    asyncRoute(async (req, res) => {
      const { token, uid, emailVerified } = requireAuth(req);
      if (!emailVerified) {
        throw new ApiError(403, 'Verified session required to delete profile data.', 'EMAIL_NOT_VERIFIED');
      }

      const [posterDoc, taskerDoc, businessDoc, settingsDoc] = await Promise.all([
        firestoreGetDoc(['posterProfiles', uid], token),
        firestoreGetDoc(['taskerProfiles', uid], token),
        firestoreGetDoc(['businessProfiles', uid], token),
        firestoreGetDoc(['userSettings', uid], token),
      ]);

      const writes: Record<string, unknown>[] = [];
      if (posterDoc) writes.push({ delete: docPath('posterProfiles', uid), currentDocument: { exists: true } });
      if (taskerDoc) writes.push({ delete: docPath('taskerProfiles', uid), currentDocument: { exists: true } });
      if (businessDoc) writes.push({ delete: docPath('businessProfiles', uid), currentDocument: { exists: true } });
      if (settingsDoc) writes.push({ delete: docPath('userSettings', uid), currentDocument: { exists: true } });

      if (writes.length > 0) {
        await firestoreCommit(writes, token);
      }

      res.json({ ok: true, deletedCount: writes.length });
    })
  );

  // ── Tasker Completed Tasks & Stripe Escrow Payouts (Owner-Only) ───────────
  app.get(
    '/api/profiles/tasker/payouts',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const pageSize = parsePageSize(req.query.pageSize, 50, 100);
      const cursor = decodeCursor<{ ts?: string; id?: string }>(req.query.cursor);

      const tasksQuery: Record<string, unknown> = {
        from: [{ collectionId: 'tasks' }],
        where: fieldFilter('assignedTaskerUid', 'EQUAL', { stringValue: uid }),
        orderBy: [
          { field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
        ],
        limit: pageSize + 1,
      };

      if (cursor && typeof cursor.ts === 'string' && isValidId(cursor.id)) {
        tasksQuery.startAt = {
          values: [
            { timestampValue: cursor.ts },
            { referenceValue: docPath('tasks', cursor.id) },
          ],
          before: false,
        };
      }

      const [taskRows, txRows] = await Promise.all([
        firestoreRunQuery([], tasksQuery, token),
        cursor
          ? Promise.resolve([])
          : firestoreRunQuery(
              [],
              {
                from: [{ collectionId: 'transactions' }],
                where: fieldFilter('taskerId', 'EQUAL', { stringValue: uid }),
                limit: 100,
              },
              token
            ),
      ]);

      const hasMore = taskRows.length > pageSize;
      const page = hasMore ? taskRows.slice(0, pageSize) : taskRows;
      const last = page[page.length - 1];
      const nextCursor =
        hasMore && last && typeof last.data.createdAt === 'string'
          ? encodeCursor({ ts: last.data.createdAt, id: last.id })
          : null;

      const completedTasks = page
        .map((r) => ({ id: r.id, data: r.data }))
        .filter(
          ({ data }) => data.escrowStatus === 'released' || data.paymentStatus === 'paid'
        )
        .map(({ id, data }) => {
          const budget = Number(data.budget ?? 0);
          const status =
            data.escrowStatus === 'held' || data.escrowStatus === 'released'
              ? data.escrowStatus
              : 'pending';
          const paymentStatus =
            data.paymentStatus === 'pending_payment' ||
            data.paymentStatus === 'escrow_held' ||
            data.paymentStatus === 'paid' ||
            data.paymentStatus === 'refunded'
              ? data.paymentStatus
              : undefined;
          return {
            id: String(data.id ?? id),
            title: String(data.title ?? ''),
            category: String(data.category ?? 'Something else'),
            location: String(data.location ?? ''),
            posterName: String(data.posterName ?? 'Poster'),
            posterUid: String(data.posterUid ?? ''),
            escrowStatus: status,
            escrowAmount: Number(data.escrowAmount ?? budget),
            paymentStatus,
            platformFeePercent:
              typeof data.platformFeePercent === 'number' && Number.isFinite(data.platformFeePercent)
                ? data.platformFeePercent
                : undefined,
            platformFeeCents:
              typeof data.platformFeeCents === 'number' && Number.isFinite(data.platformFeeCents)
                ? data.platformFeeCents
                : undefined,
            taskerNetCents:
              typeof data.taskerNetCents === 'number' && Number.isFinite(data.taskerNetCents)
                ? data.taskerNetCents
                : undefined,
            stripeTransferId:
              typeof data.stripeTransferId === 'string' && data.stripeTransferId
                ? data.stripeTransferId
                : undefined,
            stripeRefundId:
              typeof data.stripeRefundId === 'string' && data.stripeRefundId
                ? data.stripeRefundId
                : undefined,
            completedAt:
              typeof data.completedAtLabel === 'string' && data.completedAtLabel
                ? data.completedAtLabel
                : undefined,
            paidAtIso: typeof data.paidAt === 'string' ? data.paidAt : undefined,
            createdAtIso: typeof data.createdAt === 'string' ? data.createdAt : '',
          };
        });

      const transactions = txRows
        .map(({ id, data }) => ({
          id,
          type: (data.type === 'refund' ? 'refund' : 'payout') as 'payout' | 'refund',
          taskId: String(data.taskId ?? ''),
          taskerId: String(data.taskerId ?? ''),
          customerId: String(data.customerId ?? ''),
          grossAmountCents: Number(data.grossAmountCents ?? 0),
          platformFeeCents: Number(data.platformFeeCents ?? 0),
          netPayoutCents: Number(data.netPayoutCents ?? 0),
          stripeTransferId:
            typeof data.stripeTransferId === 'string' && data.stripeTransferId
              ? data.stripeTransferId
              : undefined,
          stripeRefundId:
            typeof data.stripeRefundId === 'string' && data.stripeRefundId
              ? data.stripeRefundId
              : undefined,
          reason: typeof data.reason === 'string' && data.reason ? data.reason : undefined,
          createdAtIso: typeof data.createdAt === 'string' ? data.createdAt : '',
        }))
        .sort((a, b) => toTimestampMs(b.createdAtIso) - toTimestampMs(a.createdAtIso));

      res.json({ completedTasks, transactions, nextCursor });
    })
  );

  // ── Tasker Directory Routes (Auth Required, Paginated) ─────────────────────
  app.get(
    '/api/taskers',
    asyncRoute(async (req, res) => {
      const { token } = requireAuth(req);
      const pageSize = parsePageSize(req.query.pageSize, 15, 40);
      const cursor = decodeCursor<{ rate?: number; id?: string }>(req.query.cursor);

      const structuredQuery: Record<string, unknown> = {
        from: [{ collectionId: 'taskerProfiles' }],
        where: fieldFilter('hourlyRate', 'GREATER_THAN_OR_EQUAL', { integerValue: '15' }),
        orderBy: [
          { field: { fieldPath: 'hourlyRate' }, direction: 'ASCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
        ],
        limit: pageSize + 1,
      };

      if (cursor && typeof cursor.rate === 'number' && isValidId(cursor.id)) {
        structuredQuery.startAt = {
          values: [
            encodeValue(cursor.rate),
            { referenceValue: docPath('taskerProfiles', cursor.id) },
          ],
          before: false,
        };
      }

      const rows = await firestoreRunQuery([], structuredQuery, token);
      const hasMore = rows.length > pageSize;
      const page = hasMore ? rows.slice(0, pageSize) : rows;
      const last = page[page.length - 1];
      const nextCursor =
        hasMore && last
          ? encodeCursor({ rate: Number(last.data.hourlyRate ?? 15), id: last.id })
          : null;

      res.json({ taskers: page.map((r) => r.data), nextCursor });
    })
  );

  app.get(
    '/api/taskers/:uid',
    asyncRoute(async (req, res) => {
      const { token } = requireAuth(req);
      const uid = assertValidId(req.params.uid, 'tasker ID');
      const profile = await firestoreGetDoc(['taskerProfiles', uid], token);
      res.json({ profile });
    })
  );

  // ── Marketplace Tasks Routes (Auth Required, Scoped & Paginated) ───────────
  app.get(
    '/api/tasks',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const scope =
        req.query.scope === 'posted' || req.query.scope === 'assigned'
          ? req.query.scope
          : 'open';
      const pageSize = parsePageSize(req.query.pageSize, 20, 50);
      const cursor = decodeCursor<{ ts?: string; id?: string }>(req.query.cursor);
      const category = clampString(req.query.category, 60);

      const filters: Record<string, unknown>[] = [];
      if (scope === 'posted') {
        filters.push(fieldFilter('posterUid', 'EQUAL', { stringValue: uid }));
      } else if (scope === 'assigned') {
        filters.push(fieldFilter('assignedTaskerUid', 'EQUAL', { stringValue: uid }));
      } else {
        if (category && category !== 'All') {
          filters.push(fieldFilter('category', 'EQUAL', { stringValue: category }));
        }
        filters.push(fieldFilter('escrowStatus', 'EQUAL', { stringValue: 'pending' }));
      }

      const structuredQuery: Record<string, unknown> = {
        from: [{ collectionId: 'tasks' }],
        where:
          filters.length === 1
            ? filters[0]
            : { compositeFilter: { op: 'AND', filters } },
        orderBy: [
          { field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
        ],
        limit: pageSize + 1,
      };

      if (cursor && typeof cursor.ts === 'string' && isValidId(cursor.id)) {
        structuredQuery.startAt = {
          values: [
            { timestampValue: cursor.ts },
            { referenceValue: docPath('tasks', cursor.id) },
          ],
          before: false,
        };
      }

      const rows = await firestoreRunQuery([], structuredQuery, token);
      const hasMore = rows.length > pageSize;
      const page = hasMore ? rows.slice(0, pageSize) : rows;
      const last = page[page.length - 1];
      const nextCursor =
        hasMore && last && typeof last.data.createdAt === 'string'
          ? encodeCursor({ ts: last.data.createdAt, id: last.id })
          : null;

      res.json({ tasks: page.map((r) => mapTaskRecord(r.data)), nextCursor });
    })
  );

  app.get(
    '/api/tasks/:taskId',
    asyncRoute(async (req, res) => {
      const { token } = requireAuth(req);
      const taskId = assertValidId(req.params.taskId, 'task ID');
      const raw = await firestoreGetDoc(['tasks', taskId], token);
      if (!raw) {
        throw new ApiError(404, 'Task not found.', 'NOT_FOUND');
      }
      res.json({ task: mapTaskRecord(raw) });
    })
  );

  app.post(
    '/api/tasks',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const body = (req.body ?? {}) as Record<string, unknown>;

      const taskId = generateId('task');
      const posterName = clampString(body.posterName, 80, 'Poster');
      const title = clampString(body.title, 140);
      const category = clampString(body.category, 60, 'Something else');
      const location = clampString(body.location, 120);
      const desc = clampString(body.desc, 1200);
      const when = clampString(body.when, 80, 'Flexible');
      const budget = clampNumber(body.budget, 10, 50000, 100);
      const lat = clampNumber(body.lat, -90, 90, 30.2672);
      const lng = clampNumber(body.lng, -180, 180, -97.7431);
      const offsetLat = clampNumber(body.offsetLat, -5, 5, 0);
      const offsetLng = clampNumber(body.offsetLng, -5, 5, 0);

      if (title.length < 3) {
        throw new ApiError(400, 'Task title must be at least 3 characters.', 'VALIDATION_ERROR');
      }
      if (category.length < 2) {
        throw new ApiError(400, 'Category is required.', 'VALIDATION_ERROR');
      }
      if (location.length < 2) {
        throw new ApiError(400, 'Location is required.', 'VALIDATION_ERROR');
      }
      if (desc.length < 5) {
        throw new ApiError(400, 'Task description must be at least 5 characters.', 'VALIDATION_ERROR');
      }

      await firestoreCommit(
        [
          {
            update: {
              name: docPath('tasks', taskId),
              fields: encodeFields({
                id: taskId,
                posterUid: uid,
                posterName,
                title,
                category,
                location,
                desc,
                when,
                budget,
                lat,
                lng,
                offsetLat,
                offsetLng,
                escrowStatus: 'pending',
                escrowAmount: budget,
                assignedTaskerUid: '',
                assignedTaskerName: '',
                offersCount: 0,
                messagesCount: 0,
                completedAtLabel: '',
              }),
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: false },
          },
        ],
        token
      );

      res.status(201).json({ taskId });
    })
  );

  app.delete(
    '/api/tasks/:taskId',
    asyncRoute(async (req, res) => {
      const { token } = requireAuth(req);
      const taskId = assertValidId(req.params.taskId, 'task ID');
      await firestoreCommit(
        [
          {
            delete: docPath('tasks', taskId),
            currentDocument: { exists: true },
          },
        ],
        token
      );
      res.json({ ok: true, taskId });
    })
  );

  // ── Task Offers Routes (Auth Required, Scoped & Paginated) ─────────────────
  app.get(
    '/api/tasks/:taskId/offers',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const taskId = assertValidId(req.params.taskId, 'task ID');
      const scope = req.query.scope === 'poster' ? 'poster' : 'mine';
      const pageSize = parsePageSize(req.query.pageSize, 15, 50);
      const cursor = decodeCursor<{ ts?: string; id?: string }>(req.query.cursor);

      const filters: Record<string, unknown>[] = [
        fieldFilter('taskId', 'EQUAL', { stringValue: taskId }),
      ];
      if (scope !== 'poster') {
        filters.push(fieldFilter('taskerUid', 'EQUAL', { stringValue: uid }));
      }

      const structuredQuery: Record<string, unknown> = {
        from: [{ collectionId: 'offers' }],
        where:
          filters.length === 1
            ? filters[0]
            : { compositeFilter: { op: 'AND', filters } },
        orderBy: [
          { field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
        ],
        limit: pageSize + 1,
      };

      if (cursor && typeof cursor.ts === 'string' && isValidId(cursor.id)) {
        structuredQuery.startAt = {
          values: [
            { timestampValue: cursor.ts },
            { referenceValue: docPath('tasks', taskId, 'offers', cursor.id) },
          ],
          before: false,
        };
      }

      const rows = await firestoreRunQuery(['tasks', taskId], structuredQuery, token);
      const hasMore = rows.length > pageSize;
      const page = hasMore ? rows.slice(0, pageSize) : rows;
      const last = page[page.length - 1];
      const nextCursor =
        hasMore && last && typeof last.data.createdAt === 'string'
          ? encodeCursor({ ts: last.data.createdAt, id: last.id })
          : null;

      res.json({ offers: page.map((r) => mapOfferRecord(r.data)), nextCursor });
    })
  );

  app.post(
    '/api/tasks/:taskId/offers',
    asyncRoute(async (req, res) => {
      const { token, uid, emailVerified } = requireAuth(req);
      const taskId = assertValidId(req.params.taskId, 'task ID');
      const body = (req.body ?? {}) as Record<string, unknown>;

      if (!emailVerified) {
        throw new ApiError(403, 'A verified email account is required to submit an offer.', 'PERMISSION_DENIED');
      }

      const amount = clampNumber(body.amount, 10, 50000, 50);
      const message = clampString(body.message, 600);
      const taskerName = clampString(body.taskerName, 80, 'Tasker');
      const taskerRating = clampNumber(body.taskerRating, 0, 5, 5);
      const completedTasks = Math.round(clampNumber(body.completedTasks, 0, 10000, 0));

      if (message.length < 2) {
        throw new ApiError(400, 'Offer message must be at least 2 characters.', 'VALIDATION_ERROR');
      }

      const [taskDoc, taskerDoc] = await Promise.all([
        firestoreGetDoc(['tasks', taskId], token),
        firestoreGetDoc(['taskerProfiles', uid], token),
      ]);

      if (!taskDoc) {
        throw new ApiError(404, 'Task not found.', 'NOT_FOUND');
      }
      if (String(taskDoc.posterUid ?? '') === uid) {
        throw new ApiError(403, 'You cannot submit an offer on your own posted task.', 'SELF_OFFER_FORBIDDEN');
      }
      if (String(taskDoc.escrowStatus ?? '') !== 'pending') {
        throw new ApiError(409, 'This task is no longer accepting new offers.', 'TASK_NOT_OPEN');
      }
      if (!taskerDoc) {
        throw new ApiError(403, 'Create a Tasker profile before submitting an offer.', 'TASKER_PROFILE_REQUIRED');
      }
      if (String(taskerDoc.accountStatus ?? 'pending') === 'suspended') {
        throw new ApiError(403, 'Your Tasker account is suspended and cannot submit offers.', 'ACCOUNT_SUSPENDED');
      }

      const offerId = generateId('off');
      const msgId = generateId('msg');

      await firestoreCommit(
        [
          {
            update: {
              name: docPath('tasks', taskId, 'offers', offerId),
              fields: encodeFields({
                id: offerId,
                taskId,
                taskerUid: uid,
                taskerName,
                taskerRating,
                completedTasks,
                amount,
                message,
              }),
            },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: false },
          },
          {
            update: {
              name: docPath('tasks', taskId, 'messages', msgId),
              fields: encodeFields({
                id: msgId,
                taskId,
                authorUid: uid,
                senderRole: 'tasker',
                senderName: taskerName,
                text: message,
                proposedAmount: amount,
              }),
            },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: false },
          },
          {
            transform: {
              document: docPath('tasks', taskId),
              fieldTransforms: [
                { fieldPath: 'offersCount', increment: { integerValue: '1' } },
                { fieldPath: 'messagesCount', increment: { integerValue: '1' } },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          },
        ],
        token
      );

      res.status(201).json({ offerId, messageId: msgId });
    })
  );

  // ── Task Messages Routes (Auth Required, Scoped & Paginated) ───────────────
  app.get(
    '/api/tasks/:taskId/messages',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const taskId = assertValidId(req.params.taskId, 'task ID');
      const scope = req.query.scope === 'participant' ? 'participant' : 'mine';
      const pageSize = parsePageSize(req.query.pageSize, 25, 60);
      const cursor = decodeCursor<{ ts?: string; id?: string }>(req.query.cursor);

      const filters: Record<string, unknown>[] = [
        fieldFilter('taskId', 'EQUAL', { stringValue: taskId }),
      ];
      if (scope !== 'participant') {
        filters.push(fieldFilter('authorUid', 'EQUAL', { stringValue: uid }));
      }

      const structuredQuery: Record<string, unknown> = {
        from: [{ collectionId: 'messages' }],
        where:
          filters.length === 1
            ? filters[0]
            : { compositeFilter: { op: 'AND', filters } },
        orderBy: [
          { field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
        ],
        limit: pageSize + 1,
      };

      if (cursor && typeof cursor.ts === 'string' && isValidId(cursor.id)) {
        structuredQuery.startAt = {
          values: [
            { timestampValue: cursor.ts },
            { referenceValue: docPath('tasks', taskId, 'messages', cursor.id) },
          ],
          before: false,
        };
      }

      const rows = await firestoreRunQuery(['tasks', taskId], structuredQuery, token);
      const hasMore = rows.length > pageSize;
      const page = hasMore ? rows.slice(0, pageSize) : rows;
      const last = page[page.length - 1];
      const nextCursor =
        hasMore && last && typeof last.data.createdAt === 'string'
          ? encodeCursor({ ts: last.data.createdAt, id: last.id })
          : null;

      // Return messages oldest -> newest for chat display
      const messages = page.map((r) => mapMessageRecord(r.data)).reverse();
      res.json({ messages, nextCursor });
    })
  );

  app.post(
    '/api/tasks/:taskId/messages',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const taskId = assertValidId(req.params.taskId, 'task ID');
      const body = (req.body ?? {}) as Record<string, unknown>;

      const senderRole = body.senderRole === 'tasker' ? 'tasker' : 'customer';
      const senderName = clampString(body.senderName, 80, 'User');
      const text = clampString(body.text, 800);
      const proposedAmount =
        body.proposedAmount !== undefined && body.proposedAmount !== null
          ? clampNumber(body.proposedAmount, 0, 50000, 0)
          : 0;

      if (text.length < 1) {
        throw new ApiError(400, 'Message text cannot be empty.', 'VALIDATION_ERROR');
      }

      const msgId = generateId('msg');

      await firestoreCommit(
        [
          {
            update: {
              name: docPath('tasks', taskId, 'messages', msgId),
              fields: encodeFields({
                id: msgId,
                taskId,
                authorUid: uid,
                senderRole,
                senderName,
                text,
                proposedAmount,
              }),
            },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: false },
          },
          {
            transform: {
              document: docPath('tasks', taskId),
              fieldTransforms: [
                { fieldPath: 'messagesCount', increment: { integerValue: '1' } },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          },
        ],
        token
      );

      res.status(201).json({ messageId: msgId });
    })
  );

  // ── Escrow Lifecycle Routes (Atomic Task + Message + Counter) ──────────────
  app.post(
    '/api/tasks/:taskId/accept-offer',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const taskId = assertValidId(req.params.taskId, 'task ID');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const offer = (body.offer ?? {}) as Record<string, unknown>;

      const posterName = clampString(body.posterName, 80, 'Poster');
      const amount = clampNumber(offer.amount, 10, 50000, 0);
      const taskerName = clampString(offer.taskerName, 80);
      const rawTaskerUid =
        typeof offer.taskerUid === 'string' && offer.taskerUid.trim()
          ? offer.taskerUid.trim()
          : '';
      const taskerUid = assertValidId(rawTaskerUid, 'offer tasker UID');

      if (!amount || !taskerName) {
        throw new ApiError(400, 'Offer amount and tasker name are required.', 'VALIDATION_ERROR');
      }
      if (taskerUid === uid) {
        throw new ApiError(400, 'You cannot assign yourself as the Tasker.', 'SELF_ASSIGN_DENIED');
      }

      const msgId = generateId('msg');

      await firestoreCommit(
        [
          {
            update: {
              name: docPath('tasks', taskId),
              fields: encodeFields({
                escrowStatus: 'held',
                escrowAmount: amount,
                assignedTaskerUid: taskerUid,
                assignedTaskerName: taskerName,
              }),
            },
            updateMask: {
              fieldPaths: [
                'escrowStatus',
                'escrowAmount',
                'assignedTaskerUid',
                'assignedTaskerName',
              ],
            },
            updateTransforms: [
              { fieldPath: 'messagesCount', increment: { integerValue: '1' } },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: true },
          },
          {
            update: {
              name: docPath('tasks', taskId, 'messages', msgId),
              fields: encodeFields({
                id: msgId,
                taskId,
                authorUid: uid,
                senderRole: 'customer',
                senderName: posterName,
                text: `Offer accepted! $${amount} is now securely held in Task Me Escrow for ${taskerName}.`,
                proposedAmount: amount,
              }),
            },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: false },
          },
        ],
        token
      );

      res.json({ ok: true, taskId, escrowStatus: 'held', escrowAmount: amount });
    })
  );

  app.post(
    '/api/tasks/:taskId/complete',
    asyncRoute(async (req, res) => {
      const { token, uid } = requireAuth(req);
      const taskId = assertValidId(req.params.taskId, 'task ID');
      const body = (req.body ?? {}) as Record<string, unknown>;

      const posterName = clampString(body.posterName, 80, 'Poster');
      const escrowAmount = clampNumber(body.escrowAmount, 10, 50000, 0);
      if (!escrowAmount) {
        throw new ApiError(400, 'Escrow amount is required.', 'VALIDATION_ERROR');
      }

      const completedAtLabel = `Released today at ${new Date().toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      })}`;
      const msgId = generateId('msg');

      await firestoreCommit(
        [
          {
            update: {
              name: docPath('tasks', taskId),
              fields: encodeFields({
                escrowStatus: 'released',
                completedAtLabel,
              }),
            },
            updateMask: {
              fieldPaths: ['escrowStatus', 'completedAtLabel'],
            },
            updateTransforms: [
              { fieldPath: 'messagesCount', increment: { integerValue: '1' } },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: true },
          },
          {
            update: {
              name: docPath('tasks', taskId, 'messages', msgId),
              fields: encodeFields({
                id: msgId,
                taskId,
                authorUid: uid,
                senderRole: 'customer',
                senderName: posterName,
                text: `Marked task as complete! Escrow funds ($${escrowAmount}) have been released.`,
                proposedAmount: 0,
              }),
            },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: false },
          },
        ],
        token
      );

      res.json({ ok: true, taskId, escrowStatus: 'released', completedAtLabel });
    })
  );

  // ── Admin Dashboard Routes (Verified Admin RBAC + Firestore Rules) ─────────
  app.get(
    '/api/admin/me',
    asyncRoute(async (req, res) => {
      const authCtx = await requireAdmin(req);
      res.json({ isAdmin: true, uid: authCtx.uid, email: authCtx.email });
    })
  );

  app.get(
    '/api/admin/overview',
    asyncRoute(async (req, res) => {
      const { token } = await requireAdmin(req);

      const [taskRows, posterRows, taskerRows, businessRows, settingsDoc] = await Promise.all([
        firestoreRunQuery([], { from: [{ collectionId: 'tasks' }], limit: 200 }, token),
        firestoreRunQuery([], { from: [{ collectionId: 'posterProfiles' }], limit: 100 }, token),
        firestoreRunQuery([], { from: [{ collectionId: 'taskerProfiles' }], limit: 100 }, token),
        firestoreRunQuery([], { from: [{ collectionId: 'businessProfiles' }], limit: 100 }, token),
        firestoreGetDoc(['settings', 'marketplace'], token),
      ]);

      const rawFeePercent = Number(settingsDoc?.platformFeePercent ?? DEFAULT_PLATFORM_FEE_PERCENT);
      const platformFeePercent = Number.isFinite(rawFeePercent)
        ? Math.min(50, Math.max(0, Math.round(rawFeePercent * 100) / 100))
        : DEFAULT_PLATFORM_FEE_PERCENT;
      const feeRate = platformFeePercent / 100;

      let totalReleasedRevenue = 0;
      let platformFeeRevenue = 0;
      let totalHeldEscrow = 0;
      let totalPendingPipeline = 0;
      let pendingCount = 0;
      let heldCount = 0;
      let releasedCount = 0;

      const categoryMap = new Map<
        string,
        { category: string; released: number; held: number; pending: number; count: number }
      >();

      const recentTasks = taskRows
        .map((r) => r.data)
        .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt))
        .map((d) => {
          const status =
            d.escrowStatus === 'held' || d.escrowStatus === 'released'
              ? d.escrowStatus
              : 'pending';
          const paymentStatus =
            d.paymentStatus === 'pending_payment' ||
            d.paymentStatus === 'escrow_held' ||
            d.paymentStatus === 'paid' ||
            d.paymentStatus === 'refunded'
              ? d.paymentStatus
              : undefined;
          const amount = Number(d.escrowAmount ?? d.budget ?? 0);
          const category = String(d.category ?? 'Something else');
          const taskFeeCents =
            typeof d.platformFeeCents === 'number' && Number.isFinite(d.platformFeeCents)
              ? d.platformFeeCents
              : undefined;
          const taskNetCents =
            typeof d.taskerNetCents === 'number' && Number.isFinite(d.taskerNetCents)
              ? d.taskerNetCents
              : undefined;
          const taskFeePercent =
            typeof d.platformFeePercent === 'number' && Number.isFinite(d.platformFeePercent)
              ? d.platformFeePercent
              : undefined;

          const computedTaskFee =
            paymentStatus === 'refunded'
              ? 0
              : status === 'released' || paymentStatus === 'paid'
                ? taskFeeCents !== undefined
                  ? Math.round(taskFeeCents) / 100
                  : Math.round(amount * feeRate * 100) / 100
                : 0;

          const catEntry = categoryMap.get(category) ?? {
            category,
            released: 0,
            held: 0,
            pending: 0,
            count: 0,
          };
          catEntry.count += 1;

          if (paymentStatus === 'refunded') {
            // Excluded from released revenue and active held escrow
          } else if (status === 'released' || paymentStatus === 'paid') {
            totalReleasedRevenue += amount;
            platformFeeRevenue += computedTaskFee;
            releasedCount += 1;
            catEntry.released += amount;
          } else if (status === 'held' || paymentStatus === 'escrow_held') {
            totalHeldEscrow += amount;
            heldCount += 1;
            catEntry.held += amount;
          } else {
            totalPendingPipeline += amount;
            pendingCount += 1;
            catEntry.pending += amount;
          }
          categoryMap.set(category, catEntry);

          return {
            id: String(d.id ?? ''),
            title: String(d.title ?? ''),
            category,
            posterName: String(d.posterName ?? 'Poster'),
            posterUid: String(d.posterUid ?? ''),
            assignedTasker:
              typeof d.assignedTaskerName === 'string' && d.assignedTaskerName
                ? d.assignedTaskerName
                : undefined,
            assignedTaskerUid:
              typeof d.assignedTaskerUid === 'string' && d.assignedTaskerUid
                ? d.assignedTaskerUid
                : undefined,
            escrowStatus: status,
            escrowAmount: amount,
            platformFee: computedTaskFee,
            paymentStatus,
            paymentIntentId:
              typeof d.paymentIntentId === 'string' && d.paymentIntentId
                ? d.paymentIntentId
                : undefined,
            platformFeePercent: taskFeePercent,
            platformFeeCents: taskFeeCents,
            taskerNetCents: taskNetCents,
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
            location: String(d.location ?? ''),
            createdAtIso: typeof d.createdAt === 'string' ? d.createdAt : '',
          };
        });

      const normalizeStatus = (raw: unknown): 'pending' | 'approved' | 'suspended' => {
        if (raw === 'approved' || raw === 'suspended') return raw;
        return 'pending';
      };

      const allStatuses = [
        ...posterRows.map((r) => normalizeStatus(r.data.accountStatus)),
        ...taskerRows.map((r) => normalizeStatus(r.data.accountStatus)),
        ...businessRows.map((r) => normalizeStatus(r.data.accountStatus)),
      ];

      const pendingApprovals = allStatuses.filter((s) => s === 'pending').length;
      const approved = allStatuses.filter((s) => s === 'approved').length;
      const suspended = allStatuses.filter((s) => s === 'suspended').length;

      const categoryBreakdown = Array.from(categoryMap.values()).sort(
        (a, b) => b.released + b.held + b.pending - (a.released + a.held + a.pending)
      );

      res.json({
        platformFeePercent,
        totalReleasedRevenue: Math.round(totalReleasedRevenue * 100) / 100,
        platformFeeRevenue: Math.round(platformFeeRevenue * 100) / 100,
        totalHeldEscrow: Math.round(totalHeldEscrow * 100) / 100,
        totalPendingPipeline: Math.round(totalPendingPipeline * 100) / 100,
        taskCounts: {
          total: recentTasks.length,
          pending: pendingCount,
          held: heldCount,
          released: releasedCount,
        },
        accountCounts: {
          total: posterRows.length + taskerRows.length + businessRows.length,
          posters: posterRows.length,
          taskers: taskerRows.length,
          businesses: businessRows.length,
          pendingApprovals,
          approved,
          suspended,
        },
        categoryBreakdown,
        recentTasks: recentTasks.slice(0, 50),
      });
    })
  );

  app.get(
    '/api/settings/marketplace',
    asyncRoute(async (req, res) => {
      const { token } = requireAuth(req);
      let platformFeePercent = DEFAULT_PLATFORM_FEE_PERCENT;
      try {
        const settingsDoc = await firestoreGetDoc(['settings', 'marketplace'], token);
        const rawFee = Number(settingsDoc?.platformFeePercent ?? DEFAULT_PLATFORM_FEE_PERCENT);
        if (Number.isFinite(rawFee)) {
          platformFeePercent = Math.min(50, Math.max(0, rawFee));
        }
      } catch {
        // Fallback cleanly to default if settings document is unavailable
      }
      res.json({ platformFeePercent });
    })
  );

  app.put(
    '/api/admin/settings',
    asyncRoute(async (req, res) => {
      const { token } = await requireAdmin(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawFee = Number(body.platformFeePercent);
      if (!Number.isFinite(rawFee) || rawFee < 0 || rawFee > 50) {
        throw new ApiError(
          400,
          'Platform fee percentage must be a number between 0 and 50.',
          'VALIDATION_ERROR'
        );
      }
      const platformFeePercent = Math.round(rawFee * 100) / 100;

      await firestoreCommit(
        [
          {
            update: {
              name: docPath('settings', 'marketplace'),
              fields: encodeFields({ platformFeePercent }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
        token
      );

      res.json({ ok: true, platformFeePercent });
    })
  );

  app.get(
    '/api/admin/users',
    asyncRoute(async (req, res) => {
      const { token } = await requireAdmin(req);
      const roleFilter =
        req.query.role === 'poster' || req.query.role === 'tasker' || req.query.role === 'business'
          ? req.query.role
          : 'all';
      const statusFilter =
        req.query.status === 'pending' ||
        req.query.status === 'approved' ||
        req.query.status === 'suspended'
          ? req.query.status
          : 'all';
      const search = clampString(req.query.q, 80).toLowerCase();

      const normalizeStatus = (raw: unknown): 'pending' | 'approved' | 'suspended' => {
        if (raw === 'approved' || raw === 'suspended') return raw;
        return 'pending';
      };

      const [posterRows, taskerRows, businessRows] = await Promise.all([
        roleFilter === 'all' || roleFilter === 'poster'
          ? firestoreRunQuery([], { from: [{ collectionId: 'posterProfiles' }], limit: 100 }, token)
          : Promise.resolve([]),
        roleFilter === 'all' || roleFilter === 'tasker'
          ? firestoreRunQuery([], { from: [{ collectionId: 'taskerProfiles' }], limit: 100 }, token)
          : Promise.resolve([]),
        roleFilter === 'all' || roleFilter === 'business'
          ? firestoreRunQuery([], { from: [{ collectionId: 'businessProfiles' }], limit: 100 }, token)
          : Promise.resolve([]),
      ]);

      const posters = posterRows.map(({ id, data }) => ({
        uid: String(data.uid ?? id),
        role: 'poster' as const,
        displayName: String(data.displayName ?? 'Poster'),
        neighborhood: String(data.neighborhood ?? ''),
        bio: String(data.bio ?? ''),
        photoUrl: String(data.photoUrl ?? ''),
        accountStatus: normalizeStatus(data.accountStatus),
        createdAtIso: typeof data.createdAt === 'string' ? data.createdAt : '',
      }));

      const businesses = businessRows.map(({ id, data }) => ({
        uid: String(data.uid ?? id),
        role: 'business' as const,
        displayName: String(data.companyName ?? 'Business Client'),
        neighborhood: String(data.businessAddress ?? ''),
        headline: String(data.contactName ?? ''),
        bio: String(data.companyInfo ?? ''),
        photoUrl: String(data.photoUrl ?? ''),
        accountStatus: normalizeStatus(data.accountStatus),
        createdAtIso: typeof data.createdAt === 'string' ? data.createdAt : '',
      }));

      const taskers = taskerRows.map(({ id, data }) => ({
        uid: String(data.uid ?? id),
        role: 'tasker' as const,
        displayName: String(data.displayName ?? 'Tasker'),
        neighborhood: String(data.neighborhood ?? ''),
        headline: String(data.headline ?? ''),
        bio: String(data.bio ?? ''),
        hourlyRate: Number(data.hourlyRate ?? 0),
        idVerified: Boolean(data.idVerified),
        insured: Boolean(data.insured),
        rating: Number(data.rating ?? 5),
        completedTasks: Number(data.completedTasks ?? 0),
        photoUrl: String(data.photoUrl ?? ''),
        accountStatus: normalizeStatus(data.accountStatus),
        stripeAccountId:
          typeof data.stripeAccountId === 'string' && data.stripeAccountId
            ? data.stripeAccountId
            : undefined,
        stripeConnectVersion:
          data.stripeConnectVersion === 'v1' || data.stripeConnectVersion === 'v2'
            ? data.stripeConnectVersion
            : undefined,
        stripeTransfersStatus:
          data.stripeTransfersStatus === 'active' ||
          data.stripeTransfersStatus === 'pending' ||
          data.stripeTransfersStatus === 'inactive' ||
          data.stripeTransfersStatus === 'restricted'
            ? data.stripeTransfersStatus
            : undefined,
        stripeRequirementsDue: Array.isArray(data.stripeRequirementsDue)
          ? data.stripeRequirementsDue
              .filter((r): r is string => typeof r === 'string' && r.length > 0)
              .slice(0, 10)
          : undefined,
        chargesEnabled:
          typeof data.chargesEnabled === 'boolean' ? data.chargesEnabled : undefined,
        payoutsEnabled:
          typeof data.payoutsEnabled === 'boolean' ? data.payoutsEnabled : undefined,
        createdAtIso: typeof data.createdAt === 'string' ? data.createdAt : '',
      }));

      const combined = [...posters, ...businesses, ...taskers]
        .filter((u) => (statusFilter === 'all' ? true : u.accountStatus === statusFilter))
        .filter((u) => {
          if (!search) return true;
          return (
            u.displayName.toLowerCase().includes(search) ||
            u.neighborhood.toLowerCase().includes(search) ||
            u.uid.toLowerCase().includes(search)
          );
        })
        .sort((a, b) => toTimestampMs(b.createdAtIso) - toTimestampMs(a.createdAtIso));

      res.json({ users: combined });
    })
  );

  app.post(
    '/api/admin/users/:uid/status',
    asyncRoute(async (req, res) => {
      const { token } = await requireAdmin(req);
      const targetUid = assertValidId(req.params.uid, 'user ID');
      const body = (req.body ?? {}) as Record<string, unknown>;

      const role =
        body.role === 'poster' || body.role === 'tasker' || body.role === 'business'
          ? body.role
          : null;
      const accountStatus =
        body.accountStatus === 'pending' ||
        body.accountStatus === 'approved' ||
        body.accountStatus === 'suspended'
          ? body.accountStatus
          : null;

      if (!role || !accountStatus) {
        throw new ApiError(400, 'Valid role and accountStatus are required.', 'VALIDATION_ERROR');
      }

      const collectionName =
        role === 'poster'
          ? 'posterProfiles'
          : role === 'business'
            ? 'businessProfiles'
            : 'taskerProfiles';
      await firestoreCommit(
        [
          {
            update: {
              name: docPath(collectionName, targetUid),
              fields: encodeFields({ accountStatus }),
            },
            updateMask: { fieldPaths: ['accountStatus'] },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: true },
          },
        ],
        token
      );

      res.json({ ok: true, uid: targetUid, role, accountStatus });
    })
  );

  app.get(
    '/api/admin/admins',
    asyncRoute(async (req, res) => {
      const { token } = await requireAdmin(req);
      const rows = await firestoreRunQuery([], { from: [{ collectionId: 'admins' }], limit: 100 }, token);
      const admins = rows
        .map(({ id, data }) => ({
          uid: String(data.uid ?? id),
          email: String(data.email ?? ''),
          grantedBy: String(data.grantedBy ?? ''),
          createdAtIso: typeof data.createdAt === 'string' ? data.createdAt : '',
        }))
        .sort((a, b) => toTimestampMs(b.createdAtIso) - toTimestampMs(a.createdAtIso));

      res.json({ bootstrapEmail: ADMIN_BOOTSTRAP_EMAIL, admins });
    })
  );

  app.post(
    '/api/admin/admins',
    asyncRoute(async (req, res) => {
      const { token, uid: grantorUid } = await requireAdmin(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetUid = assertValidId(clampString(body.uid, 128), 'user UID');
      const email = clampString(body.email, 200).toLowerCase();

      if (!email || !email.includes('@')) {
        throw new ApiError(400, 'A valid email address is required.', 'VALIDATION_ERROR');
      }

      await firestoreCommit(
        [
          {
            update: {
              name: docPath('admins', targetUid),
              fields: encodeFields({
                uid: targetUid,
                email,
                grantedBy: grantorUid,
              }),
            },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: false },
          },
        ],
        token
      );

      res.status(201).json({
        admin: {
          uid: targetUid,
          email,
          grantedBy: grantorUid,
          createdAtIso: new Date().toISOString(),
        },
      });
    })
  );

  app.delete(
    '/api/admin/admins/:uid',
    asyncRoute(async (req, res) => {
      const { token, uid: currentUid } = await requireAdmin(req);
      const targetUid = assertValidId(req.params.uid, 'admin UID');
      if (targetUid === currentUid) {
        throw new ApiError(400, 'You cannot revoke your own admin access from this panel.', 'SELF_REVOKE_FORBIDDEN');
      }
      await firestoreCommit(
        [
          {
            delete: docPath('admins', targetUid),
            currentDocument: { exists: true },
          },
        ],
        token
      );
      res.json({ ok: true, uid: targetUid });
    })
  );

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    console.error(
      'Unhandled server error on',
      req.method,
      req.path,
      err instanceof Error ? err.message : 'Unknown error'
    );
    res.status(500).json({ error: 'An unexpected server error occurred.', code: 'INTERNAL_ERROR' });
  });

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Task Me server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Task Me server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
