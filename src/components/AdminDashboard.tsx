import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  ExternalLink,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { ApiRequestError, apiRequest } from '../services/apiClient';
import {
  isSafeHttpsUrl,
  refundTaskPayment,
  releaseTaskerPayout,
  requestConnectOnboardingLink,
  syncConnectAccountStatus,
} from '../services/stripeFunctions';
import type {
  AccountStatus,
  AdminOverview,
  AdminRosterEntry,
  AdminTaskLedgerItem,
  AdminUserRecord,
  EscrowStatus,
  PaymentStatus,
  UserRole,
} from '../types/marketplace';

interface AdminDashboardProps {
  onExitAdmin: () => void;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(value);
}

function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return '—';
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function AdminDashboard({ onExitAdmin }: AdminDashboardProps) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [accessState, setAccessState] = useState<'checking' | 'granted' | 'denied'>('checking');

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'users' | 'revenue' | 'admins'>('users');
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');
  const [ledgerFilter, setLedgerFilter] = useState<'all' | EscrowStatus>('all');

  const [feeInput, setFeeInput] = useState('15');
  const [savingFee, setSavingFee] = useState(false);

  const [stripeBusyKey, setStripeBusyKey] = useState<string | null>(null);

  const [refundTarget, setRefundTarget] = useState<AdminTaskLedgerItem | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundApplicationFee, setRefundApplicationFee] = useState(false);

  // Admin Roster & Invitation Control
  const [bootstrapEmail, setBootstrapEmail] = useState('chris@inthewindav.com');
  const [adminRoster, setAdminRoster] = useState<AdminRosterEntry[]>([]);
  const [inviteUid, setInviteUid] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitingAdmin, setInvitingAdmin] = useState(false);

  // Email/password sign-in fallback for admin gate
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminPassInput, setAdminPassInput] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!noticeMsg) return;
    const t = setTimeout(() => setNoticeMsg(null), 3200);
    return () => clearTimeout(t);
  }, [noticeMsg]);

  const loadAdminData = useCallback(async () => {
    setLoadingData(true);
    setErrorMsg(null);
    try {
      const [ov, usr, adm] = await Promise.all([
        apiRequest<AdminOverview>('/api/admin/overview', { requireAuth: true }),
        apiRequest<{ users: AdminUserRecord[] }>('/api/admin/users', { requireAuth: true }),
        apiRequest<{ bootstrapEmail?: string; admins: AdminRosterEntry[] }>('/api/admin/admins', {
          requireAuth: true,
        }),
      ]);
      setOverview(ov);
      setFeeInput(String(ov.platformFeePercent ?? 15));
      setUsers(usr.users);
      if (adm.bootstrapEmail) setBootstrapEmail(adm.bootstrapEmail);
      setAdminRoster(adm.admins ?? []);
      setAccessState('granted');
    } catch (err) {
      if (err instanceof ApiRequestError && (err.status === 401 || err.status === 403)) {
        setAccessState('denied');
        setOverview(null);
        setUsers([]);
        setAdminRoster([]);
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load admin data.');
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setAccessState('checking');
      setOverview(null);
      setUsers([]);
      setAdminRoster([]);
      setErrorMsg(null);
      return;
    }
    setAccessState('checking');
    void loadAdminData();
  }, [authReady, user, loadAdminData]);

  useEffect(() => {
    if (accessState !== 'granted') return;
    const params = new URLSearchParams(window.location.search);
    const onboardingState = params.get('onboarding');
    if (onboardingState !== 'return' && onboardingState !== 'refresh') return;
    params.delete('onboarding');
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    setNoticeMsg('Returned from Stripe Connect onboarding. Use Sync Status on the Tasker row to confirm live readiness.');
    void loadAdminData();
  }, [accessState, loadAdminData]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleAdminEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEmailInput.trim() || !adminPassInput) return;
    setErrorMsg(null);
    setIsSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, adminEmailInput.trim(), adminPassInput);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Email sign-in failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setOverview(null);
    setUsers([]);
    setAdminRoster([]);
    setAccessState('checking');
    setErrorMsg(null);
  };

  const handleInviteAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteUid.trim() || !inviteEmail.trim()) {
      setErrorMsg('Enter both the Firebase UID and verified email address to grant Admin access.');
      return;
    }
    setInvitingAdmin(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ admin: AdminRosterEntry }>('/api/admin/admins', {
        method: 'POST',
        body: { uid: inviteUid.trim(), email: inviteEmail.trim() },
        requireAuth: true,
      });
      setAdminRoster((prev) => [res.admin, ...prev]);
      setInviteUid('');
      setInviteEmail('');
      setNoticeMsg(`Admin access granted to ${res.admin.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to invite administrator.');
    } finally {
      setInvitingAdmin(false);
    }
  };

  const handleRevokeAdmin = async (entry: AdminRosterEntry) => {
    setErrorMsg(null);
    try {
      await apiRequest(`/api/admin/admins/${encodeURIComponent(entry.uid)}`, {
        method: 'DELETE',
        requireAuth: true,
      });
      setAdminRoster((prev) => prev.filter((a) => a.uid !== entry.uid));
      setNoticeMsg(`Admin access revoked for ${entry.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke administrator.');
    }
  };

  const handleSetAccountStatus = async (
    record: AdminUserRecord,
    nextStatus: AccountStatus
  ) => {
    const key = `${record.role}:${record.uid}`;
    setUpdatingKey(key);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(record.uid)}/status`, {
        method: 'POST',
        body: { role: record.role, accountStatus: nextStatus },
        requireAuth: true,
      });

      setUsers((prev) =>
        prev.map((u) =>
          u.uid === record.uid && u.role === record.role
            ? { ...u, accountStatus: nextStatus }
            : u
        )
      );
      setOverview((prev) => {
        if (!prev) return prev;
        const counts = { ...prev.accountCounts };
        if (record.accountStatus === 'pending') counts.pendingApprovals = Math.max(0, counts.pendingApprovals - 1);
        if (record.accountStatus === 'approved') counts.approved = Math.max(0, counts.approved - 1);
        if (record.accountStatus === 'suspended') counts.suspended = Math.max(0, counts.suspended - 1);
        if (nextStatus === 'pending') counts.pendingApprovals += 1;
        if (nextStatus === 'approved') counts.approved += 1;
        if (nextStatus === 'suspended') counts.suspended += 1;
        return { ...prev, accountCounts: counts };
      });
      setNoticeMsg(
        `${record.displayName} (${record.role}) marked as ${nextStatus}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update account status.');
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleSaveFeePercent = async () => {
    const parsed = Number(feeInput);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
      setErrorMsg('Platform fee percentage must be a number between 0 and 50.');
      return;
    }
    setSavingFee(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; platformFeePercent: number }>(
        '/api/admin/settings',
        {
          method: 'PUT',
          body: { platformFeePercent: parsed },
          requireAuth: true,
        }
      );
      setFeeInput(String(res.platformFeePercent));
      setNoticeMsg(`Platform fee updated to ${res.platformFeePercent}%.`);
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update platform fee.');
    } finally {
      setSavingFee(false);
    }
  };

  const handleStartOnboardingRedirect = async (record: AdminUserRecord) => {
    const key = `connect:${record.uid}`;
    setStripeBusyKey(key);
    setErrorMsg(null);
    try {
      const res = await requestConnectOnboardingLink({
        userId: record.uid,
        returnPath: '/admin',
      });
      if (!isSafeHttpsUrl(res.url)) {
        throw new Error('Stripe returned an invalid onboarding URL.');
      }
      // Locked Connect config: single-use v2 account links are redirected to on demand, never stored or emailed.
      window.location.assign(res.url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start Stripe onboarding.');
      setStripeBusyKey(null);
    }
  };

  const handleSyncTaskerStatus = async (record: AdminUserRecord) => {
    const key = `sync:${record.uid}`;
    setStripeBusyKey(key);
    setErrorMsg(null);
    try {
      const res = await syncConnectAccountStatus(record.uid);
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === record.uid && u.role === 'tasker'
            ? {
                ...u,
                stripeAccountId: res.stripeAccountId || u.stripeAccountId,
                stripeConnectVersion: 'v2',
                stripeTransfersStatus: res.stripeTransfersStatus,
                stripeRequirementsDue: res.stripeRequirementsDue ?? [],
                payoutsEnabled: res.payoutsEnabled,
              }
            : u
        )
      );
      setNoticeMsg(
        `${record.displayName} Stripe status: ${res.stripeTransfersStatus}${
          res.stripeRequirementsDue.length > 0
            ? ` (${res.stripeRequirementsDue.length} requirement${res.stripeRequirementsDue.length === 1 ? '' : 's'} due)`
            : ''
        }.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sync Stripe account status.');
    } finally {
      setStripeBusyKey(null);
    }
  };

  const handleReleasePayout = async (task: AdminTaskLedgerItem) => {
    const key = `payout:${task.id}`;
    setStripeBusyKey(key);
    setErrorMsg(null);
    try {
      const res = await releaseTaskerPayout(task.id);
      setNoticeMsg(`Payout released (${res.transferId}).`);
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to release Stripe payout.');
    } finally {
      setStripeBusyKey(null);
    }
  };

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    const key = `refund:${refundTarget.id}`;
    setStripeBusyKey(key);
    setErrorMsg(null);
    try {
      const res = await refundTaskPayment(
        refundTarget.id,
        refundReason.trim() || 'Admin dispute refund',
        refundApplicationFee
      );
      setRefundTarget(null);
      setRefundReason('');
      setRefundApplicationFee(false);
      setNoticeMsg(`Refund issued (${res.refundId}).`);
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to issue Stripe refund.');
    } finally {
      setStripeBusyKey(null);
    }
  };

  const getPaymentBadge = (paymentStatus?: PaymentStatus) => {
    switch (paymentStatus) {
      case 'escrow_held':
        return { label: 'Escrow Held', className: 'text-amber-700' };
      case 'pending_payment':
        return { label: 'Awaiting Payment', className: 'text-blue-700' };
      case 'paid':
        return { label: 'Paid', className: 'text-emerald-700' };
      case 'refunded':
        return { label: 'Refunded', className: 'text-red-700' };
      default:
        return { label: 'Unfunded', className: 'text-slate-400' };
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter !== 'all' && u.accountStatus !== statusFilter) return false;
      if (
        q &&
        !u.displayName.toLowerCase().includes(q) &&
        !u.neighborhood.toLowerCase().includes(q) &&
        !u.uid.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [users, userSearch, roleFilter, statusFilter]);

  const filteredLedger = useMemo(() => {
    const list = overview?.recentTasks ?? [];
    if (ledgerFilter === 'all') return list;
    return list.filter((t) => t.escrowStatus === ledgerFilter);
  }, [overview?.recentTasks, ledgerFilter]);

  const maxCategoryVolume = useMemo(() => {
    const list = overview?.categoryBreakdown ?? [];
    return Math.max(1, ...list.map((c) => c.released + c.held + c.pending));
  }, [overview?.categoryBreakdown]);

  // ── Loading Gate ───────────────────────────────────────────────────────────
  if (!authReady || (user && accessState === 'checking')) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-sm w-full text-center space-y-3">
          <ShieldCheck className="w-8 h-8 text-blue-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-950">Verifying admin access...</p>
          <p className="text-xs text-slate-500">Checking credentials against Task Me security rules.</p>
        </div>
      </div>
    );
  }

  // ── Unauthenticated Admin Sign-In Gate ─────────────────────────────────────
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-blue-700">
              <Lock className="w-4 h-4" />
              <span>Task Me · Restricted Console</span>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-950">
              Admin Sign In
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in with an authorized administrator Google account to manage user approvals and
              track marketplace revenue.
            </p>
          </div>

          {errorMsg && (
            <div className="border border-red-200 bg-red-50 text-red-800 text-xs rounded-lg px-3.5 py-2.5">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleGoogleSignIn()}
            disabled={isSigningIn}
            className="w-full py-3 px-4 text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <ShieldCheck className="w-4 h-4" />
            {isSigningIn ? 'Signing in...' : 'Continue with Google'}
          </button>

          <form onSubmit={handleAdminEmailSignIn} className="space-y-2.5 pt-2 border-t border-slate-200">
            <p className="text-[11px] font-semibold text-slate-500">Or sign in with admin email</p>
            <input
              type="email"
              value={adminEmailInput}
              onChange={(e) => setAdminEmailInput(e.target.value)}
              placeholder="Admin email"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <input
              type="password"
              value={adminPassInput}
              onChange={(e) => setAdminPassInput(e.target.value)}
              placeholder="Password"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              disabled={isSigningIn}
              className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-60"
            >
              Sign In with Email
            </button>
          </form>

          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full py-2.5 px-4 text-xs font-semibold text-slate-600 hover:text-slate-950 border border-slate-200 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to marketplace
          </button>
        </div>
      </div>
    );
  }

  // ── Non-Admin Access Denied State ──────────────────────────────────────────
  if (accessState === 'denied') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full space-y-5">
          <div className="w-11 h-11 rounded-xl bg-red-50 text-red-700 flex items-center justify-center">
            <Ban className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold text-slate-950">Admin Access Restricted</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              You are signed in as{' '}
              <span className="font-semibold text-slate-950">{user.email}</span>, which is not
              listed as an administrator for Task Me.
            </p>
            {errorMsg && <p className="text-xs text-red-700 pt-1">{errorMsg}</p>}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={onExitAdmin}
              className="flex-1 py-2.5 px-4 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to marketplace
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="py-2.5 px-4 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Full Admin Dashboard ───────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-5 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Marketplace</span>
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold text-slate-950 truncate">
                Task Me Admin
              </h1>
              <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAdminData()}
              disabled={loadingData}
              className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-5 py-6 sm:py-8 space-y-6 sm:space-y-8">
        {errorMsg && (
          <div className="border border-red-200 bg-red-50 text-red-800 text-xs font-medium rounded-lg px-4 py-3">
            {errorMsg}
          </div>
        )}
        {noticeMsg && (
          <div className="border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold rounded-lg px-4 py-3 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{noticeMsg}</span>
          </div>
        )}

        {/* Unboxed KPI Strip */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:divide-x lg:divide-slate-200">
            <div className="lg:pr-6">
              <p className="text-xs font-semibold text-slate-500">Total Released Revenue</p>
              <p className="text-3xl font-extrabold text-slate-950 font-mono-num mt-1">
                {formatCurrency(overview?.totalReleasedRevenue ?? 0)}
              </p>
              <p className="text-xs text-emerald-700 font-semibold mt-1 font-mono-num">
                {formatCurrency(overview?.platformFeeRevenue ?? 0)} platform fee (
                {overview?.platformFeePercent ?? 15}%)
              </p>
            </div>

            <div className="lg:px-6">
              <p className="text-xs font-semibold text-slate-500">Held in Escrow</p>
              <p className="text-3xl font-extrabold text-amber-700 font-mono-num mt-1">
                {formatCurrency(overview?.totalHeldEscrow ?? 0)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {overview?.taskCounts.held ?? 0} active jobs in progress
              </p>
            </div>

            <div className="lg:px-6">
              <p className="text-xs font-semibold text-slate-500">Open Task Pipeline</p>
              <p className="text-3xl font-extrabold text-blue-700 font-mono-num mt-1">
                {formatCurrency(overview?.totalPendingPipeline ?? 0)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {overview?.taskCounts.pending ?? 0} open · {overview?.taskCounts.released ?? 0}{' '}
                completed
              </p>
            </div>

            <div className="lg:pl-6">
              <p className="text-xs font-semibold text-slate-500">Registered Accounts</p>
              <p className="text-3xl font-extrabold text-slate-950 font-mono-num mt-1">
                {overview?.accountCounts.total ?? 0}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                <span className="font-semibold text-amber-700">
                  {overview?.accountCounts.pendingApprovals ?? 0} pending
                </span>{' '}
                · {overview?.accountCounts.posters ?? 0} customers ·{' '}
                {overview?.accountCounts.taskers ?? 0} taskers ·{' '}
                {overview?.accountCounts.businesses ?? 0} businesses
              </p>
            </div>
          </div>
        </section>

        {/* Category Revenue Breakdown */}
        {overview && overview.categoryBreakdown.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-950">
                  Revenue Breakdown by Category
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Proportional escrow volume across released, held, and open tasks
                </p>
              </div>
              <div className="flex items-center gap-4 text-[11px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
                  Released
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
                  Held
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-blue-500" />
                  Open
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {overview.categoryBreakdown.slice(0, 6).map((cat) => {
                const total = cat.released + cat.held + cat.pending;
                const relW = (cat.released / maxCategoryVolume) * 100;
                const heldW = (cat.held / maxCategoryVolume) * 100;
                const pendW = (cat.pending / maxCategoryVolume) * 100;
                return (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        {cat.category}{' '}
                        <span className="text-slate-400 font-normal">({cat.count} tasks)</span>
                      </span>
                      <span className="font-mono-num font-bold text-slate-950">
                        {formatCurrency(total)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full bg-slate-100 rounded-md overflow-hidden flex">
                      {relW > 0 && (
                        <div
                          className="h-full bg-emerald-600"
                          style={{ width: `${relW}%` }}
                          title={`Released: ${formatCurrency(cat.released)}`}
                        />
                      )}
                      {heldW > 0 && (
                        <div
                          className="h-full bg-amber-500"
                          style={{ width: `${heldW}%` }}
                          title={`Held: ${formatCurrency(cat.held)}`}
                        />
                      )}
                      {pendW > 0 && (
                        <div
                          className="h-full bg-blue-500"
                          style={{ width: `${pendW}%` }}
                          title={`Open: ${formatCurrency(cat.pending)}`}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Tabs */}
        <div className="flex overflow-x-auto sm:w-fit max-w-full items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 px-3.5 sm:px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'users'
                ? 'bg-white text-slate-950 shadow-2xs'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            Users &amp; Approvals ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('revenue')}
            className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 px-3.5 sm:px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'revenue'
                ? 'bg-white text-slate-950 shadow-2xs'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <DollarSign className="w-3.5 h-3.5 shrink-0" />
            Revenue &amp; Escrow Ledger ({overview?.recentTasks.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('admins')}
            className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 px-3.5 sm:px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'admins'
                ? 'bg-white text-slate-950 shadow-2xs'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            Admins &amp; Invitations ({adminRoster.length + 1})
          </button>
        </div>

        {/* Users & Approvals Tab */}
        {activeTab === 'users' && (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3">
              <div className="relative w-full sm:flex-1 sm:min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, neighborhood, or UID..."
                  className="w-full min-h-[42px] sm:min-h-0 pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
                  aria-label="Filter by role"
                  className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="all">All Roles</option>
                  <option value="poster">Customers</option>
                  <option value="tasker">Taskers</option>
                  <option value="business">Businesses</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | AccountStatus)}
                  aria-label="Filter by approval status"
                  className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending Approval</option>
                  <option value="approved">Approved</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            </div>

            <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-600">
              Stripe Connect uses Accounts v2 with Express Dashboard and single-use hosted onboarding links generated on demand (never stored or emailed). Taskers can self-onboard in their Tasker Profile workspace.
            </div>

            {filteredUsers.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No user accounts match these filters yet.
              </div>
            ) : (
              <>
                {/* Mobile User Cards */}
                <div className="md:hidden divide-y divide-slate-100">
                  {filteredUsers.map((record) => {
                    const key = `${record.role}:${record.uid}`;
                    const isUpdating = updatingKey === key;
                    const statusStyle =
                      record.accountStatus === 'approved'
                        ? 'text-emerald-700'
                        : record.accountStatus === 'suspended'
                        ? 'text-red-700'
                        : 'text-amber-700';
                    const StatusIcon =
                      record.accountStatus === 'approved'
                        ? CheckCircle2
                        : record.accountStatus === 'suspended'
                        ? Ban
                        : Clock;

                    return (
                      <div key={`m-${key}`} className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            {record.photoUrl ? (
                              <img
                                src={record.photoUrl}
                                alt={record.displayName}
                                referrerPolicy="no-referrer"
                                className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                                {record.displayName.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-slate-950 truncate">
                                {record.displayName}
                              </div>
                              <div className="text-xs text-slate-500 capitalize">
                                {record.role} · {record.neighborhood || '—'}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-semibold capitalize shrink-0 ${statusStyle}`}
                          >
                            <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                            {record.accountStatus}
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {record.role === 'tasker' ? (
                              <span className="font-mono-num">
                                ${record.hourlyRate}/hr · {(record.rating ?? 5).toFixed(1)}★ ·{' '}
                                {record.completedTasks ?? 0} jobs
                              </span>
                            ) : (
                              <span>Joined {formatShortDate(record.createdAtIso)}</span>
                            )}
                          </span>
                          {record.role === 'tasker' && (
                            <span
                              className={`font-semibold ${
                                record.stripeTransfersStatus === 'active'
                                  ? 'text-emerald-700'
                                  : record.stripeAccountId
                                  ? 'text-amber-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              {record.stripeTransfersStatus === 'active'
                                ? 'Transfers Active'
                                : record.stripeAccountId
                                ? record.stripeTransfersStatus || 'incomplete'
                                : 'Stripe Not Connected'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2 pt-1">
                          {record.role === 'tasker' &&
                            record.stripeTransfersStatus !== 'active' && (
                              <button
                                type="button"
                                disabled={stripeBusyKey === `connect:${record.uid}`}
                                onClick={() => void handleStartOnboardingRedirect(record)}
                                className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md cursor-pointer disabled:opacity-50"
                              >
                                <ExternalLink className="w-3 h-3" />
                                {stripeBusyKey === `connect:${record.uid}`
                                  ? 'Redirecting...'
                                  : record.stripeAccountId
                                  ? 'Resume Onboard'
                                  : 'Onboard'}
                              </button>
                            )}
                          {record.role === 'tasker' && record.stripeAccountId && (
                            <button
                              type="button"
                              disabled={stripeBusyKey === `sync:${record.uid}`}
                              onClick={() => void handleSyncTaskerStatus(record)}
                              className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  stripeBusyKey === `sync:${record.uid}` ? 'animate-spin' : ''
                                }`}
                              />
                              Sync Status
                            </button>
                          )}
                          {record.accountStatus !== 'approved' && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleSetAccountStatus(record, 'approved')}
                              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              Approve
                            </button>
                          )}
                          {record.accountStatus !== 'suspended' && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleSetAccountStatus(record, 'suspended')}
                              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              Suspend
                            </button>
                          )}
                          {record.accountStatus !== 'pending' && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleSetAccountStatus(record, 'pending')}
                              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              Pending
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Users Table */}
                <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                      <th className="py-3 px-4 font-semibold">Account</th>
                      <th className="py-3 px-4 font-semibold">Role</th>
                      <th className="py-3 px-4 font-semibold">Neighborhood</th>
                      <th className="py-3 px-4 font-semibold">Details</th>
                      <th className="py-3 px-4 font-semibold">Stripe Payouts</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((record) => {
                      const key = `${record.role}:${record.uid}`;
                      const isUpdating = updatingKey === key;
                      const statusStyle =
                        record.accountStatus === 'approved'
                          ? 'text-emerald-700'
                          : record.accountStatus === 'suspended'
                          ? 'text-red-700'
                          : 'text-amber-700';
                      const StatusIcon =
                        record.accountStatus === 'approved'
                          ? CheckCircle2
                          : record.accountStatus === 'suspended'
                          ? Ban
                          : Clock;

                      return (
                        <tr key={key} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              {record.photoUrl ? (
                                <img
                                  src={record.photoUrl}
                                  alt={record.displayName}
                                  referrerPolicy="no-referrer"
                                  className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                                  {record.displayName.charAt(0).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-950 truncate">
                                  {record.displayName}
                                </div>
                                <div className="text-[11px] font-mono-num text-slate-400 truncate max-w-[180px]">
                                  {record.uid}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold text-slate-700 capitalize">
                            {record.role}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600">
                            {record.neighborhood || '—'}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600">
                            {record.role === 'tasker' ? (
                              <span className="font-mono-num">
                                ${record.hourlyRate}/hr · {(record.rating ?? 5).toFixed(1)}★ ·{' '}
                                {record.completedTasks ?? 0} jobs
                              </span>
                            ) : (
                              <span>Joined {formatShortDate(record.createdAtIso)}</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs">
                            {record.role === 'tasker' ? (
                              <div className="space-y-0.5">
                                {record.stripeTransfersStatus === 'active' ? (
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                                    Transfers Active
                                    {record.stripeConnectVersion === 'v2' && (
                                      <span className="text-[10px] font-mono-num text-emerald-600">
                                        v2
                                      </span>
                                    )}
                                  </span>
                                ) : record.stripeAccountId ? (
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    {record.stripeTransfersStatus || 'incomplete'}
                                    {record.stripeConnectVersion === 'v2' && (
                                      <span className="text-[10px] font-mono-num text-amber-600">
                                        v2
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">Not Connected</span>
                                )}
                                {record.stripeRequirementsDue &&
                                  record.stripeRequirementsDue.length > 0 && (
                                    <div
                                      className="text-[10px] font-mono-num text-amber-700 truncate max-w-[180px]"
                                      title={record.stripeRequirementsDue.join(', ')}
                                    >
                                      {record.stripeRequirementsDue.length} req
                                      {record.stripeRequirementsDue.length === 1 ? '' : 's'} due:{' '}
                                      {record.stripeRequirementsDue[0]}
                                    </div>
                                  )}
                              </div>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold capitalize ${statusStyle}`}
                            >
                              <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                              {record.accountStatus}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                              {record.role === 'tasker' &&
                                record.stripeTransfersStatus !== 'active' && (
                                  <button
                                    type="button"
                                    disabled={stripeBusyKey === `connect:${record.uid}`}
                                    onClick={() => void handleStartOnboardingRedirect(record)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    {stripeBusyKey === `connect:${record.uid}`
                                      ? 'Redirecting...'
                                      : record.stripeAccountId
                                      ? 'Resume Onboard'
                                      : 'Onboard'}
                                  </button>
                                )}
                              {record.role === 'tasker' && record.stripeAccountId && (
                                <button
                                  type="button"
                                  disabled={stripeBusyKey === `sync:${record.uid}`}
                                  onClick={() => void handleSyncTaskerStatus(record)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  <RefreshCw
                                    className={`w-3 h-3 ${
                                      stripeBusyKey === `sync:${record.uid}` ? 'animate-spin' : ''
                                    }`}
                                  />
                                  Sync Status
                                </button>
                              )}
                              {record.accountStatus !== 'approved' && (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() => void handleSetAccountStatus(record, 'approved')}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  Approve
                                </button>
                              )}
                              {record.accountStatus !== 'suspended' && (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() => void handleSetAccountStatus(record, 'suspended')}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  Suspend
                                </button>
                              )}
                              {record.accountStatus !== 'pending' && (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() => void handleSetAccountStatus(record, 'pending')}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  Pending
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </>
            )}
          </section>
        )}

        {/* Revenue & Escrow Ledger Tab */}
        {activeTab === 'revenue' && (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-950">Task Escrow &amp; Fee Ledger</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Destination Charges · {overview?.platformFeePercent ?? 15}% application fee ·
                  Platform covers Stripe fees and negative balances; refunds pass{' '}
                  <span className="font-mono-num">reverse_transfer: true</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                  <label
                    htmlFor="platform-fee-input"
                    className="text-xs font-semibold text-slate-600 whitespace-nowrap"
                  >
                    Platform Fee %
                  </label>
                  <input
                    id="platform-fee-input"
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    value={feeInput}
                    onChange={(e) => setFeeInput(e.target.value)}
                    className="w-16 px-2 py-1 text-xs font-mono-num font-semibold text-slate-950 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    disabled={savingFee}
                    onClick={() => void handleSaveFeePercent()}
                    className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50"
                  >
                    {savingFee ? 'Saving...' : 'Save'}
                  </button>
                </div>

                <select
                  value={ledgerFilter}
                  onChange={(e) => setLedgerFilter(e.target.value as 'all' | EscrowStatus)}
                  aria-label="Filter ledger by escrow status"
                  className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="all">All Escrow States</option>
                  <option value="released">Released</option>
                  <option value="held">Held in Escrow</option>
                  <option value="pending">Open / Pending</option>
                </select>
              </div>
            </div>

            {filteredLedger.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No tasks found for this escrow filter.
              </div>
            ) : (
              <>
                {/* Mobile Revenue Cards */}
                <div className="md:hidden divide-y divide-slate-100">
                  {filteredLedger.map((task) => {
                    const statusColor =
                      task.escrowStatus === 'released'
                        ? 'text-emerald-700'
                        : task.escrowStatus === 'held'
                        ? 'text-amber-700'
                        : 'text-blue-700';
                    const statusLabel =
                      task.escrowStatus === 'released'
                        ? 'Released'
                        : task.escrowStatus === 'held'
                        ? 'Held'
                        : 'Pending';
                    const payBadge = getPaymentBadge(task.paymentStatus);
                    const isPayoutBusy = stripeBusyKey === `payout:${task.id}`;
                    const isRefundBusy = stripeBusyKey === `refund:${task.id}`;

                    return (
                      <div key={`m-rev-${task.id}`} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-slate-950">{task.title}</div>
                            <div className="text-xs text-slate-500">
                              {task.category} · Poster: {task.posterName}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              Tasker: {task.assignedTasker || '—'} ·{' '}
                              {formatShortDate(task.createdAtIso)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono-num text-sm font-extrabold text-slate-950">
                              {formatCurrency(task.escrowAmount)}
                            </div>
                            <div className={`text-xs font-semibold ${statusColor}`}>
                              {statusLabel}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className={`font-semibold ${payBadge.className}`}>
                            {payBadge.label}
                          </span>
                          {task.platformFee > 0 && (
                            <span className="font-mono-num text-emerald-700 font-semibold">
                              Fee {formatCurrency(task.platformFee)}
                            </span>
                          )}
                        </div>

                        {task.paymentStatus === 'escrow_held' && (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isPayoutBusy || isRefundBusy}
                              onClick={() => void handleReleasePayout(task)}
                              className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <Send className="w-3 h-3" />
                              {isPayoutBusy ? 'Finalizing...' : 'Finalize Payout'}
                            </button>
                            <button
                              type="button"
                              disabled={isPayoutBusy || isRefundBusy}
                              onClick={() => {
                                setRefundTarget(task);
                                setRefundReason('');
                                setRefundApplicationFee(false);
                              }}
                              className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Refund
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Revenue Table */}
                <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                      <th className="py-3 px-4 font-semibold">Task</th>
                      <th className="py-3 px-4 font-semibold">Poster</th>
                      <th className="py-3 px-4 font-semibold">Assigned Tasker</th>
                      <th className="py-3 px-4 font-semibold">Escrow</th>
                      <th className="py-3 px-4 font-semibold">Stripe Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Amount</th>
                      <th className="py-3 px-4 font-semibold text-right">Platform Fee</th>
                      <th className="py-3 px-4 font-semibold text-right">Created</th>
                      <th className="py-3 px-4 font-semibold text-right">Stripe Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLedger.map((task) => {
                      const statusColor =
                        task.escrowStatus === 'released'
                          ? 'text-emerald-700'
                          : task.escrowStatus === 'held'
                          ? 'text-amber-700'
                          : 'text-blue-700';
                      const statusLabel =
                        task.escrowStatus === 'released'
                          ? 'Released'
                          : task.escrowStatus === 'held'
                          ? 'Held'
                          : 'Pending';
                      const payBadge = getPaymentBadge(task.paymentStatus);
                      const isPayoutBusy = stripeBusyKey === `payout:${task.id}`;
                      const isRefundBusy = stripeBusyKey === `refund:${task.id}`;

                      return (
                        <tr key={task.id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-950">{task.title}</div>
                            <div className="text-xs text-slate-500">{task.category}</div>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-700">{task.posterName}</td>
                          <td className="py-3.5 px-4 text-xs text-slate-600">
                            {task.assignedTasker || '—'}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`text-xs font-semibold ${statusColor}`}>
                              {statusLabel}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className={`text-xs font-semibold ${payBadge.className}`}>
                              {payBadge.label}
                            </div>
                            {task.stripeTransferId && (
                              <div className="text-[10px] font-mono-num text-slate-400 truncate max-w-[140px]">
                                {task.stripeTransferId}
                              </div>
                            )}
                            {task.stripeRefundId && (
                              <div className="text-[10px] font-mono-num text-slate-400 truncate max-w-[140px]">
                                {task.stripeRefundId}
                              </div>
                            )}
                            {task.stripeDisputeId && (
                              <div className="text-[10px] font-mono-num font-semibold text-red-700 truncate max-w-[180px]">
                                Dispute: {task.stripeDisputeStatus || 'open'} ({task.stripeDisputeId})
                              </div>
                            )}
                            {task.lastPaymentError && (
                              <div
                                className="text-[10px] text-red-600 truncate max-w-[180px]"
                                title={task.lastPaymentError}
                              >
                                {task.lastPaymentError}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num font-bold text-slate-950">
                            {formatCurrency(task.escrowAmount)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num text-xs font-semibold text-emerald-700">
                            {task.platformFee > 0 ? formatCurrency(task.platformFee) : '—'}
                          </td>
                          <td className="py-3.5 px-4 text-right text-xs text-slate-500">
                            {formatShortDate(task.createdAtIso)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            {task.paymentStatus === 'escrow_held' ? (
                              <div className="inline-flex items-center gap-1.5 justify-end">
                                <button
                                  type="button"
                                  disabled={isPayoutBusy || isRefundBusy}
                                  onClick={() => void handleReleasePayout(task)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  <Send className="w-3 h-3" />
                                  {isPayoutBusy ? 'Finalizing...' : 'Finalize Payout'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isPayoutBusy || isRefundBusy}
                                  onClick={() => {
                                    setRefundTarget(task);
                                    setRefundReason('');
                                    setRefundApplicationFee(false);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  Refund
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </>
            )}
          </section>
        )}

        {/* Invitation-Controlled Admins Tab */}
        {activeTab === 'admins' && (
          <section className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-950">
                  Invite Administrator
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Admin access is invitation-only and cannot be self-selected on public sign-up.
                  Grant access to a verified account using its Firebase UID and email address.
                </p>
              </div>

              <form onSubmit={handleInviteAdmin} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={inviteUid}
                  onChange={(e) => setInviteUid(e.target.value)}
                  placeholder="Firebase User UID (copy from Users table)"
                  className="px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Verified email address"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="submit"
                  disabled={invitingAdmin}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {invitingAdmin ? 'Granting Access...' : 'Grant Admin Access'}
                </button>
              </form>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h3 className="text-sm font-extrabold text-slate-950">Authorized Administrators</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                      <th className="py-3 px-4 font-semibold">Email</th>
                      <th className="py-3 px-4 font-semibold">UID / Type</th>
                      <th className="py-3 px-4 font-semibold">Granted By</th>
                      <th className="py-3 px-4 font-semibold">Added</th>
                      <th className="py-3 px-4 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr className="bg-blue-50/40">
                      <td className="py-3 px-4 font-semibold text-slate-950">{bootstrapEmail}</td>
                      <td className="py-3 px-4 text-xs text-blue-700 font-semibold">
                        Root Platform Owner
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">System Bootstrap</td>
                      <td className="py-3 px-4 text-xs text-slate-500">Permanent</td>
                      <td className="py-3 px-4 text-right text-xs text-slate-400">Locked</td>
                    </tr>
                    {adminRoster.map((entry) => (
                      <tr key={entry.uid} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-semibold text-slate-950">{entry.email}</td>
                        <td className="py-3 px-4 text-xs font-mono-num text-slate-500">
                          {entry.uid}
                        </td>
                        <td className="py-3 px-4 text-xs font-mono-num text-slate-500">
                          {entry.grantedBy}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">
                          {formatShortDate(entry.createdAtIso)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => void handleRevokeAdmin(entry)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            Revoke
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </main>

      {refundTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-dialog-title"
        >
          <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 pb-safe">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="refund-dialog-title" className="text-base font-extrabold text-slate-950">
                  Issue Customer Refund
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Refunds {formatCurrency(refundTarget.escrowAmount)} for &ldquo;{refundTarget.title}
                  &rdquo; back to the Poster and reverses the connected account transfer (
                  <span className="font-mono-num">reverse_transfer: true</span>).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                aria-label="Close refund dialog"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="refund-reason-input"
                className="block text-xs font-semibold text-slate-700"
              >
                Dispute / Refund Reason
              </label>
              <textarea
                id="refund-reason-input"
                rows={3}
                maxLength={240}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="e.g., Task canceled prior to start"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={refundApplicationFee}
                onChange={(e) => setRefundApplicationFee(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-red-600 focus:ring-red-500"
              />
              <span>
                <span className="font-semibold text-slate-950 block">Refund application fee</span>
                <span className="text-[11px] text-slate-500">
                  Also returns Task Me&apos;s platform fee from the destination charge.
                </span>
              </span>
            </label>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={stripeBusyKey === `refund:${refundTarget.id}`}
                onClick={() => void handleConfirmRefund()}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer disabled:opacity-50"
              >
                {stripeBusyKey === `refund:${refundTarget.id}` ? 'Refunding...' : 'Confirm Refund'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
