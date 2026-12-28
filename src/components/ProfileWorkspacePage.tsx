import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  EmailAuthProvider,
  deleteUser,
  reauthenticateWithCredential,
  sendEmailVerification,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  KeyRound,
  Landmark,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  deleteAccountCloudData,
  fetchTaskerCompletedPayouts,
  saveBusinessProfile,
  savePosterProfile,
  saveTaskerProfile,
  saveUserSettings,
} from '../services/taskMeCloud';
import {
  isSafeHttpsUrl,
  requestConnectOnboardingLink,
  requestExpressDashboardLink,
  syncConnectAccountStatus,
} from '../services/stripeFunctions';
import type { ProfileRouteTab, TaskerRouteSubTab } from '../lib/routes';
import type {
  BusinessProfile,
  PosterProfile,
  TaskItem,
  TaskerCompletedTaskRecord,
  TaskerPayoutTransaction,
  TaskerProfileCloud,
  UserRole,
  UserSettings,
} from '../types/marketplace';

interface ProfileWorkspacePageProps {
  workspaceTab: ProfileRouteTab;
  taskerSubTab: TaskerRouteSubTab;
  firebaseUser: User | null;
  posterProfile: PosterProfile | null;
  taskerProfile: TaskerProfileCloud | null;
  businessProfile: BusinessProfile | null;
  userSettings: UserSettings | null;
  isAdmin?: boolean;
  tasks: TaskItem[];
  onNavigateTab: (tab: ProfileRouteTab, subTab?: TaskerRouteSubTab) => void;
  onExitProfile: () => void;
  onActivateRole: (role: UserRole) => void;
  onUpdatePosterProfile: (profile: PosterProfile) => void;
  onUpdateTaskerProfile: (profile: TaskerProfileCloud) => void;
  onUpdateBusinessProfile: (profile: BusinessProfile) => void;
  onUpdateUserSettings: (settings: UserSettings) => void;
  onInspectTask: (taskId: string) => void;
  onOpenAdmin?: () => void;
  onMarkComplete: (taskId: string) => void;
  onSignOut: () => void;
}

export default function ProfileWorkspacePage({
  workspaceTab,
  taskerSubTab,
  firebaseUser,
  posterProfile,
  taskerProfile,
  businessProfile,
  userSettings,
  isAdmin = false,
  tasks,
  onNavigateTab,
  onExitProfile,
  onActivateRole,
  onUpdatePosterProfile,
  onUpdateTaskerProfile,
  onUpdateBusinessProfile,
  onUpdateUserSettings,
  onInspectTask,
  onOpenAdmin,
  onMarkComplete,
  onSignOut,
}: ProfileWorkspacePageProps) {
  // Customer (Poster) state
  const [posterName, setPosterName] = useState('');
  const [posterArea, setPosterArea] = useState('');
  const [posterPhone, setPosterPhone] = useState('');
  const [posterBio, setPosterBio] = useState('');

  // Tasker state
  const [taskerName, setTaskerName] = useState('');
  const [taskerHeadline, setTaskerHeadline] = useState('');
  const [taskerArea, setTaskerArea] = useState('');
  const [taskerAvailability, setTaskerAvailability] = useState('Flexible weekdays & weekends');
  const [taskerRate, setTaskerRate] = useState('65');
  const [taskerBio, setTaskerBio] = useState('');
  const [taskerSkills, setTaskerSkills] = useState<string[]>([]);
  const [newSkillInput, setNewSkillInput] = useState('');
  const [idVerified, setIdVerified] = useState(false);
  const [insured, setInsured] = useState(false);

  // Business state
  const [bizCompanyName, setBizCompanyName] = useState('');
  const [bizContactName, setBizContactName] = useState('');
  const [bizAddress, setBizAddress] = useState('');
  const [bizPhone, setBizPhone] = useState('');
  const [bizInfo, setBizInfo] = useState('');
  const [bizRequirements, setBizRequirements] = useState('');

  // Account & Security settings state
  const [notifyBids, setNotifyBids] = useState(true);
  const [notifyMessages, setNotifyMessages] = useState(true);
  const [notifyEscrow, setNotifyEscrow] = useState(true);
  const [notifyMarketing, setNotifyMarketing] = useState(false);
  const [showNeighborhoodOnly, setShowNeighborhoodOnly] = useState(true);
  const [twoStepEscrowConfirm, setTwoStepEscrowConfirm] = useState(true);
  const [allowDirectoryListing, setAllowDirectoryListing] = useState(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [dangerBusy, setDangerBusy] = useState<'deactivate' | 'delete' | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [completedTasks, setCompletedTasks] = useState<TaskerCompletedTaskRecord[]>([]);
  const [payoutTransactions, setPayoutTransactions] = useState<TaskerPayoutTransaction[]>([]);
  const [payoutsCursor, setPayoutsCursor] = useState<string | null>(null);
  const [payoutsLoading, setPayoutsLoading] = useState(false);
  const [payoutsLoadingMore, setPayoutsLoadingMore] = useState(false);
  const [payoutsError, setPayoutsError] = useState<string | null>(null);
  const [payoutSearch, setPayoutSearch] = useState('');
  const [copiedTransferId, setCopiedTransferId] = useState<string | null>(null);

  const [stripeBusy, setStripeBusy] = useState<'onboard' | 'sync' | 'dashboard' | null>(null);
  const [stripeError, setStripeError] = useState<string | null>(null);
  const [stripeStatusNote, setStripeStatusNote] = useState<string | null>(null);

  useEffect(() => {
    setSecurityError(null);
    setDeleteConfirmText('');
  }, [workspaceTab, taskerSubTab]);

  useEffect(() => {
    if (posterProfile) {
      setPosterName(posterProfile.displayName);
      setPosterArea(posterProfile.neighborhood);
      setPosterPhone(posterProfile.phone || '');
      setPosterBio(posterProfile.bio);
    }
  }, [posterProfile]);

  useEffect(() => {
    if (taskerProfile) {
      setTaskerName(taskerProfile.displayName);
      setTaskerHeadline(taskerProfile.headline);
      setTaskerArea(taskerProfile.neighborhood);
      setTaskerAvailability(taskerProfile.availability || 'Flexible weekdays & weekends');
      setTaskerRate(String(taskerProfile.hourlyRate));
      setTaskerBio(taskerProfile.bio);
      setTaskerSkills(taskerProfile.skills || []);
      setIdVerified(taskerProfile.idVerified);
      setInsured(taskerProfile.insured);
    }
  }, [taskerProfile]);

  useEffect(() => {
    if (businessProfile) {
      setBizCompanyName(businessProfile.companyName);
      setBizContactName(businessProfile.contactName);
      setBizAddress(businessProfile.businessAddress);
      setBizPhone(businessProfile.phone || '');
      setBizInfo(businessProfile.companyInfo);
      setBizRequirements(businessProfile.contractorRequirements);
    }
  }, [businessProfile]);

  useEffect(() => {
    if (userSettings) {
      setNotifyBids(userSettings.notifyBids);
      setNotifyMessages(userSettings.notifyMessages);
      setNotifyEscrow(userSettings.notifyEscrow);
      setNotifyMarketing(userSettings.notifyMarketing);
      setShowNeighborhoodOnly(userSettings.showNeighborhoodOnly);
      setTwoStepEscrowConfirm(userSettings.twoStepEscrowConfirm);
      setAllowDirectoryListing(userSettings.allowDirectoryListing);
    }
  }, [userSettings]);

  useEffect(() => {
    if (!saveNotice) return;
    const t = setTimeout(() => setSaveNotice(null), 2800);
    return () => clearTimeout(t);
  }, [saveNotice]);

  const loadPayoutHistory = useCallback(
    async (cursor: string | null = null, append = false) => {
      if (append) {
        setPayoutsLoadingMore(true);
      } else {
        setPayoutsLoading(true);
      }
      setPayoutsError(null);
      try {
        const res = await fetchTaskerCompletedPayouts(50, cursor);
        setCompletedTasks((prev) => {
          if (!append) return res.completedTasks;
          const byId = new Map<string, TaskerCompletedTaskRecord>();
          for (const item of prev) byId.set(item.id, item);
          for (const item of res.completedTasks) byId.set(item.id, item);
          return Array.from(byId.values());
        });
        if (!append) {
          setPayoutTransactions(res.transactions);
        }
        setPayoutsCursor(res.nextCursor);
      } catch (err) {
        setPayoutsError(
          err instanceof Error
            ? err.message
            : 'Unable to load completed tasks and Stripe transfers.'
        );
      } finally {
        setPayoutsLoading(false);
        setPayoutsLoadingMore(false);
      }
    },
    []
  );

  const hasTaskerProfile = Boolean(taskerProfile);
  const currentUid = firebaseUser?.uid ?? '';

  useEffect(() => {
    if (workspaceTab !== 'tasker' || !hasTaskerProfile || !currentUid) {
      return;
    }
    void loadPayoutHistory(null, false);
  }, [workspaceTab, hasTaskerProfile, currentUid, loadPayoutHistory]);

  useEffect(() => {
    if (!copiedTransferId) return;
    const t = setTimeout(() => setCopiedTransferId(null), 2000);
    return () => clearTimeout(t);
  }, [copiedTransferId]);

  const txByTaskId = useMemo(() => {
    const map = new Map<string, TaskerPayoutTransaction>();
    for (const tx of payoutTransactions) {
      if (tx.type === 'payout' && tx.taskId && !map.has(tx.taskId)) {
        map.set(tx.taskId, tx);
      }
    }
    return map;
  }, [payoutTransactions]);

  const completedEntries = useMemo(() => {
    const seenTaskIds = new Set<string>();
    const rows = completedTasks.map((task) => {
      seenTaskIds.add(task.id);
      const tx = txByTaskId.get(task.id);
      const grossAmount =
        tx && tx.grossAmountCents > 0 ? tx.grossAmountCents / 100 : task.escrowAmount;
      const platformFee =
        tx && tx.platformFeeCents >= 0
          ? tx.platformFeeCents / 100
          : task.platformFeeCents !== undefined
            ? task.platformFeeCents / 100
            : null;
      const netAmount =
        tx && tx.netPayoutCents > 0
          ? tx.netPayoutCents / 100
          : task.taskerNetCents !== undefined
            ? task.taskerNetCents / 100
            : grossAmount;
      return {
        id: task.id,
        taskId: task.id,
        title: task.title || 'Completed Task',
        category: task.category || 'Task',
        posterName: task.posterName || 'Poster',
        dateIso: tx?.createdAtIso || task.paidAtIso || task.createdAtIso,
        dateLabel: task.completedAt || '',
        grossAmount,
        platformFee,
        netAmount,
        stripeTransferId: tx?.stripeTransferId || task.stripeTransferId || '',
        paymentStatus: task.paymentStatus,
        hasTaskDoc: true,
      };
    });

    for (const tx of payoutTransactions) {
      if (tx.type !== 'payout' || (tx.taskId && seenTaskIds.has(tx.taskId))) continue;
      rows.push({
        id: `tx-${tx.id}`,
        taskId: tx.taskId,
        title: tx.taskId ? `Task ${tx.taskId}` : 'Escrow Payout',
        category: 'Stripe Transfer',
        posterName: 'Poster',
        dateIso: tx.createdAtIso,
        dateLabel: '',
        grossAmount: tx.grossAmountCents / 100,
        platformFee: tx.platformFeeCents / 100,
        netAmount: tx.netPayoutCents / 100,
        stripeTransferId: tx.stripeTransferId || '',
        paymentStatus: 'paid',
        hasTaskDoc: Boolean(tx.taskId),
      });
    }

    return rows.sort((a, b) => (Date.parse(b.dateIso) || 0) - (Date.parse(a.dateIso) || 0));
  }, [completedTasks, payoutTransactions, txByTaskId]);

  const filteredCompletedEntries = useMemo(() => {
    const q = payoutSearch.trim().toLowerCase();
    if (!q) return completedEntries;
    return completedEntries.filter(
      (entry) =>
        entry.title.toLowerCase().includes(q) ||
        entry.posterName.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.stripeTransferId.toLowerCase().includes(q)
    );
  }, [completedEntries, payoutSearch]);

  const payoutSummary = useMemo(() => {
    return completedEntries.reduce(
      (acc, entry) => {
        acc.gross += entry.grossAmount;
        acc.fees += entry.platformFee ?? 0;
        acc.net += entry.netAmount;
        if (entry.stripeTransferId) acc.transferCount += 1;
        return acc;
      },
      { gross: 0, fees: 0, net: 0, transferCount: 0 }
    );
  }, [completedEntries]);

  if (!firebaseUser) return null;

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 2,
    }).format(val);

  const formatShortDate = (iso: string, fallback = '—') => {
    if (!iso) return fallback;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return fallback;
    return new Date(ms).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const handleCopyTransferId = async (transferId: string) => {
    try {
      await navigator.clipboard.writeText(transferId);
      setCopiedTransferId(transferId);
    } catch {
      setPayoutsError('Clipboard access was denied. Select and copy the transfer ID manually.');
    }
  };

  const handleStartStripeOnboarding = async () => {
    if (!taskerProfile) return;
    setStripeBusy('onboard');
    setStripeError(null);
    setStripeStatusNote(null);
    try {
      const res = await requestConnectOnboardingLink({ returnPath: '/' });
      if (!isSafeHttpsUrl(res.url)) {
        throw new Error('Stripe returned an invalid onboarding URL.');
      }
      window.location.assign(res.url);
    } catch (err) {
      setStripeError(
        err instanceof Error ? err.message : 'Unable to start Stripe Connect onboarding.'
      );
      setStripeBusy(null);
    }
  };

  const handleSyncStripeStatus = async () => {
    if (!taskerProfile) return;
    setStripeBusy('sync');
    setStripeError(null);
    setStripeStatusNote(null);
    try {
      const res = await syncConnectAccountStatus();
      onUpdateTaskerProfile({
        ...taskerProfile,
        stripeAccountId: res.stripeAccountId || taskerProfile.stripeAccountId,
        stripeConnectVersion: 'v2',
        stripeTransfersStatus: res.stripeTransfersStatus,
        stripeRequirementsDue: res.stripeRequirementsDue ?? [],
        payoutsEnabled: res.payoutsEnabled,
      });
      if (res.stripeTransfersStatus === 'active') {
        setStripeStatusNote('Automatic payouts are active on your Stripe Express account.');
      } else {
        setStripeStatusNote(
          `Stripe status refreshed: ${res.stripeTransfersStatus}. Complete any remaining verification items to enable payouts.`
        );
      }
    } catch (err) {
      setStripeError(
        err instanceof Error ? err.message : 'Unable to verify Stripe account status.'
      );
    } finally {
      setStripeBusy(null);
    }
  };

  const handleOpenExpressDashboard = async () => {
    if (!taskerProfile) return;
    setStripeBusy('dashboard');
    setStripeError(null);
    setStripeStatusNote(null);
    try {
      const res = await requestExpressDashboardLink();
      if (!isSafeHttpsUrl(res.url)) {
        throw new Error('Stripe returned an invalid Express Dashboard URL.');
      }
      window.location.assign(res.url);
    } catch (err) {
      setStripeError(
        err instanceof Error ? err.message : 'Unable to open the Stripe Express Dashboard.'
      );
      setStripeBusy(null);
    }
  };

  const isStripeActive = taskerProfile?.stripeTransfersStatus === 'active';
  const stripeRequirements = taskerProfile?.stripeRequirementsDue ?? [];
  const stripeStatusLabel =
    taskerProfile?.stripeTransfersStatus === 'active'
      ? 'Automatic Payouts Active'
      : taskerProfile?.stripeTransfersStatus === 'pending'
      ? 'Verification Pending'
      : taskerProfile?.stripeTransfersStatus === 'restricted'
      ? 'Action Required (Restricted)'
      : taskerProfile?.stripeAccountId
      ? 'Onboarding Incomplete'
      : 'Not Connected';

  const uid = firebaseUser.uid;
  const currentPosterTasks = tasks.filter((t) => t.posterUid === uid);
  const currentTaskerTasks = tasks.filter(
    (t) =>
      t.assignedTaskerUid === uid ||
      t.offers.some((o) => o.taskerUid === uid)
  );
  const isClientTab = workspaceTab === 'poster' || workspaceTab === 'business';
  const ledgerTasks = isClientTab ? currentPosterTasks : currentTaskerTasks;

  const totalEscrowHeld = ledgerTasks
    .filter((t) => t.escrowStatus === 'held')
    .reduce((sum, t) => sum + t.escrowAmount, 0);
  const totalReleased =
    workspaceTab === 'tasker' && completedEntries.length > 0
      ? payoutSummary.net
      : ledgerTasks
          .filter((t) => t.escrowStatus === 'released')
          .reduce((sum, t) => sum + t.escrowAmount, 0);

  const hasPasswordProvider = firebaseUser.providerData.some(
    (p) => p.providerId === 'password'
  );

  const handleSavePoster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!posterProfile) return;
    setSaving(true);
    try {
      const updated = await savePosterProfile(
        uid,
        {
          displayName: posterName,
          neighborhood: posterArea,
          phone: posterPhone,
          bio: posterBio,
          photoUrl: posterProfile.photoUrl || firebaseUser.photoURL || '',
        },
        false
      );
      onUpdatePosterProfile(updated);
      setSaveNotice('Customer profile saved to cloud.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTasker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskerProfile) return;
    setSaving(true);
    try {
      const updated = await saveTaskerProfile(
        uid,
        {
          displayName: taskerName,
          headline: taskerHeadline,
          neighborhood: taskerArea,
          availability: taskerAvailability,
          bio: taskerBio,
          skills: taskerSkills,
          hourlyRate: Number(taskerRate) || 55,
          idVerified,
          insured,
          photoUrl: taskerProfile.photoUrl || firebaseUser.photoURL || '',
        },
        false
      );
      onUpdateTaskerProfile(updated);
      setSaveNotice('Tasker profile & verification settings saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessProfile) return;
    setSaving(true);
    try {
      const updated = await saveBusinessProfile({
        companyName: bizCompanyName,
        contactName: bizContactName,
        businessAddress: bizAddress,
        phone: bizPhone,
        companyInfo: bizInfo,
        contractorRequirements: bizRequirements,
        photoUrl: businessProfile.photoUrl || firebaseUser.photoURL || '',
      });
      onUpdateBusinessProfile(updated);
      setSaveNotice('Business profile saved to cloud.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveUserSettingsForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSecurityError(null);
    try {
      const saved = await saveUserSettings({
        notifyBids,
        notifyMessages,
        notifyEscrow,
        notifyMarketing,
        showNeighborhoodOnly,
        twoStepEscrowConfirm,
        allowDirectoryListing,
        deactivated: false,
        deactivatedAt: '',
      });
      onUpdateUserSettings(saved);
      setSaveNotice('Notification & privacy preferences saved.');
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError(null);
    if (!firebaseUser.email) {
      setSecurityError('No email associated with this account.');
      return;
    }
    if (!currentPassword || newPassword.length < 6) {
      setSecurityError('Enter your current password and a new password of at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setSecurityError('New passwords do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      const cred = EmailAuthProvider.credential(firebaseUser.email, currentPassword);
      await reauthenticateWithCredential(firebaseUser, cred);
      await updatePassword(firebaseUser, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSaveNotice('Account password updated.');
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleResendVerificationEmail = async () => {
    setSecurityError(null);
    try {
      await sendEmailVerification(firebaseUser);
      setSaveNotice(`Verification link sent to ${firebaseUser.email}.`);
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    }
  };

  const handleDeactivateAccount = async () => {
    setSecurityError(null);
    setDangerBusy('deactivate');
    try {
      const updated = await saveUserSettings({
        notifyBids,
        notifyMessages,
        notifyEscrow,
        notifyMarketing,
        showNeighborhoodOnly,
        twoStepEscrowConfirm,
        allowDirectoryListing,
        deactivated: true,
        deactivatedAt: new Date().toISOString(),
      });
      onUpdateUserSettings(updated);
      onSignOut();
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to deactivate account.');
    } finally {
      setDangerBusy(null);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setSecurityError('Type DELETE to permanently remove your Task Me account.');
      return;
    }
    setSecurityError(null);
    setDangerBusy('delete');
    try {
      await deleteAccountCloudData();
      await deleteUser(firebaseUser);
      onExitProfile();
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/requires-recent-login') {
        setSecurityError(
          'For security, please sign out and sign back in right before deleting your account.'
        );
      } else {
        setSecurityError(err instanceof Error ? err.message : 'Unable to delete account.');
      }
    } finally {
      setDangerBusy(null);
    }
  };

  const handleToggleVerification = async (field: 'idVerified' | 'insured', nextVal: boolean) => {
    if (!taskerProfile) return;
    const nextIdVerified = field === 'idVerified' ? nextVal : idVerified;
    const nextInsured = field === 'insured' ? nextVal : insured;
    setIdVerified(nextIdVerified);
    setInsured(nextInsured);
    const updated = await saveTaskerProfile(
      uid,
      {
        displayName: taskerName || taskerProfile.displayName,
        headline: taskerHeadline || taskerProfile.headline,
        neighborhood: taskerArea || taskerProfile.neighborhood,
        availability: taskerAvailability || taskerProfile.availability,
        bio: taskerBio || taskerProfile.bio,
        skills: taskerSkills,
        hourlyRate: Number(taskerRate) || taskerProfile.hourlyRate,
        idVerified: nextIdVerified,
        insured: nextInsured,
        photoUrl: taskerProfile.photoUrl || firebaseUser.photoURL || '',
      },
      false
    );
    onUpdateTaskerProfile(updated);
    setSaveNotice(
      field === 'idVerified'
        ? `Identity verification ${nextVal ? 'enabled' : 'disabled'}.`
        : `Liability insurance badge ${nextVal ? 'enabled' : 'disabled'}.`
    );
  };

  const handleAddSkill = () => {
    const clean = newSkillInput.trim();
    if (!clean || taskerSkills.includes(clean) || taskerSkills.length >= 10) return;
    setTaskerSkills((prev) => [...prev, clean]);
    setNewSkillInput('');
  };

  const activePageTitle =
    workspaceTab === 'poster'
      ? 'Customer Profile'
      : workspaceTab === 'tasker'
      ? taskerSubTab === 'payout_setup'
        ? 'Stripe Express Payout Setup'
        : 'Tasker Profile & Earnings'
      : workspaceTab === 'business'
      ? 'Business Client Profile'
      : 'Account & Security Settings';

  return (
    <div className="min-h-[calc(100vh-68px)] bg-slate-50 border-t border-slate-200">
      {/* Full-Page Role Profile Header */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-5 py-5 sm:py-6 space-y-4 sm:space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={onExitProfile}
                  className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 font-semibold text-blue-700 hover:text-blue-800 cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Marketplace
                </button>
                <span aria-hidden="true">/</span>
                <span>Account</span>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-slate-900 truncate max-w-[180px] sm:max-w-none">
                  {activePageTitle}
                </span>
              </div>
              <h1
                id="profile-workspace-title"
                className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 text-balance"
              >
                {activePageTitle}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Admin Console
                </button>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:text-slate-950 border border-slate-200 bg-white rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          </div>

          {/* Dedicated URL Role Navigation Bar */}
          <nav
            aria-label="Profile pages"
            className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 pt-1"
          >
            <div className="flex overflow-x-auto sm:inline-flex sm:flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 max-w-full">
              <button
                type="button"
                onClick={() => onNavigateTab('poster', 'profile')}
                className={`min-h-[40px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  workspaceTab === 'poster'
                    ? 'bg-white text-slate-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Customer Profile
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('tasker', 'profile')}
                className={`min-h-[40px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  workspaceTab === 'tasker' && taskerSubTab === 'profile'
                    ? 'bg-white text-slate-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Tasker Profile
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('tasker', 'payout_setup')}
                className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  workspaceTab === 'tasker' && taskerSubTab === 'payout_setup'
                    ? 'bg-white text-slate-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                <Landmark className="w-3.5 h-3.5 shrink-0" />
                <span>Stripe Payout Setup</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('business', 'profile')}
                className={`min-h-[40px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  workspaceTab === 'business'
                    ? 'bg-white text-slate-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Business Profile
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('security', 'profile')}
                className={`min-h-[40px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  workspaceTab === 'security'
                    ? 'bg-white text-slate-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Account &amp; Security
              </button>
            </div>

            {workspaceTab === 'tasker' && taskerProfile && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span
                  className={`inline-flex items-center gap-1.5 font-semibold ${
                    isStripeActive
                      ? 'text-emerald-700'
                      : taskerProfile.stripeAccountId
                      ? 'text-amber-700'
                      : 'text-slate-600'
                  }`}
                >
                  {isStripeActive ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{stripeStatusLabel}</span>
                </span>
                {taskerSubTab === 'profile' && !isStripeActive && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('tasker', 'payout_setup')}
                    className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-800 underline underline-offset-2 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>How to link Stripe Express</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </nav>
        </div>
      </div>

      {/* Main Full-Page Content */}
      <div className="max-w-[1200px] mx-auto px-4 sm:px-5 py-6 sm:py-8 space-y-6 sm:space-y-8">
        {saveNotice && (
          <div className="border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold rounded-lg px-4 py-2.5 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveNotice}</span>
          </div>
        )}

        {/* Account & Security Page (/profile/security) */}
        {workspaceTab === 'security' ? (
          <div className="space-y-6">
            {securityError && (
              <div className="border border-red-200 bg-red-50 text-red-800 text-xs font-medium rounded-lg px-4 py-2.5">
                {securityError}
              </div>
            )}

            {/* Account Verification Status */}
            <section className="border border-slate-200 rounded-xl p-6 bg-white space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-extrabold text-slate-950">
                    Account Verification &amp; Active Roles
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {firebaseUser.email} · Provider:{' '}
                    {firebaseUser.providerData.map((p) => p.providerId).join(', ') || 'Firebase Auth'}
                  </p>
                </div>
                {firebaseUser.emailVerified ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    Email Verified
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleResendVerificationEmail()}
                    className="px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg cursor-pointer"
                  >
                    Send Verification Email
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    posterProfile
                      ? onNavigateTab('poster', 'profile')
                      : onActivateRole('poster')
                  }
                  className="border border-slate-200 rounded-xl p-4 bg-slate-50 hover:border-slate-300 text-left transition-colors cursor-pointer"
                >
                  <div className="font-bold text-slate-950">Customer</div>
                  <div className="text-slate-600 mt-0.5">
                    {posterProfile
                      ? `Active (${posterProfile.accountStatus || 'pending'}) · Open page →`
                      : 'Not activated · Set up →'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    taskerProfile
                      ? onNavigateTab('tasker', 'profile')
                      : onActivateRole('tasker')
                  }
                  className="border border-slate-200 rounded-xl p-4 bg-slate-50 hover:border-slate-300 text-left transition-colors cursor-pointer"
                >
                  <div className="font-bold text-slate-950">Tasker</div>
                  <div className="text-slate-600 mt-0.5">
                    {taskerProfile
                      ? `Active (${taskerProfile.accountStatus || 'pending'}) · Open page →`
                      : 'Not activated · Set up →'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    businessProfile
                      ? onNavigateTab('business', 'profile')
                      : onActivateRole('business')
                  }
                  className="border border-slate-200 rounded-xl p-4 bg-slate-50 hover:border-slate-300 text-left transition-colors cursor-pointer"
                >
                  <div className="font-bold text-slate-950">Business</div>
                  <div className="text-slate-600 mt-0.5">
                    {businessProfile
                      ? `Active (${businessProfile.accountStatus || 'pending'}) · Open page →`
                      : 'Not activated · Set up →'}
                  </div>
                </button>
              </div>
            </section>

            {/* Notification & Privacy Preferences */}
            <form
              onSubmit={handleSaveUserSettingsForm}
              className="border border-slate-200 rounded-xl p-6 bg-white space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-blue-600" />
                  <div>
                    <h2 className="text-base font-extrabold text-slate-950">
                      Notification &amp; Privacy Settings
                    </h2>
                    <p className="text-xs text-slate-500">
                      Saved privately under your account
                    </p>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5 cursor-pointer">
                  <span className="font-semibold text-slate-800">Bid &amp; offer alerts</span>
                  <input
                    type="checkbox"
                    checked={notifyBids}
                    onChange={(e) => setNotifyBids(e.target.checked)}
                    className="accent-blue-600 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5 cursor-pointer">
                  <span className="font-semibold text-slate-800">Live message notifications</span>
                  <input
                    type="checkbox"
                    checked={notifyMessages}
                    onChange={(e) => setNotifyMessages(e.target.checked)}
                    className="accent-blue-600 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5 cursor-pointer">
                  <span className="font-semibold text-slate-800">Escrow &amp; payout updates</span>
                  <input
                    type="checkbox"
                    checked={notifyEscrow}
                    onChange={(e) => setNotifyEscrow(e.target.checked)}
                    className="accent-blue-600 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5 cursor-pointer">
                  <span className="font-semibold text-slate-800">Product updates &amp; promos</span>
                  <input
                    type="checkbox"
                    checked={notifyMarketing}
                    onChange={(e) => setNotifyMarketing(e.target.checked)}
                    className="accent-blue-600 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5 cursor-pointer">
                  <span className="font-semibold text-slate-800">
                    Show neighborhood only before booking
                  </span>
                  <input
                    type="checkbox"
                    checked={showNeighborhoodOnly}
                    onChange={(e) => setShowNeighborhoodOnly(e.target.checked)}
                    className="accent-blue-600 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5 cursor-pointer">
                  <span className="font-semibold text-slate-800">
                    Require confirmation before escrow release
                  </span>
                  <input
                    type="checkbox"
                    checked={twoStepEscrowConfirm}
                    onChange={(e) => setTwoStepEscrowConfirm(e.target.checked)}
                    className="accent-blue-600 w-4 h-4"
                  />
                </label>
              </div>
            </form>

            {/* Change Password */}
            <section className="border border-slate-200 rounded-xl p-6 bg-white space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-slate-700" />
                <h2 className="text-base font-extrabold text-slate-950">Change Password</h2>
              </div>
              {hasPasswordProvider ? (
                <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="password"
                    placeholder="Current password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="password"
                    placeholder="New password (6+ chars)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <div className="flex gap-2">
                    <input
                      type="password"
                      placeholder="Confirm new"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="submit"
                      disabled={passwordBusy}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      {passwordBusy ? 'Updating...' : 'Update'}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="text-xs text-slate-600">
                  You signed in with Google. Password and 2-step authentication are managed directly
                  through your Google Account security settings.
                </p>
              )}
            </section>

            {/* Deactivate or Delete Account */}
            <section className="border border-red-200 rounded-xl p-6 bg-red-50/40 space-y-4">
              <div>
                <h2 className="text-base font-extrabold text-red-900">
                  Deactivate or Delete Account
                </h2>
                <p className="text-xs text-red-800/80 mt-0.5">
                  Deactivating signs you out and pauses your account until you reactivate on next
                  login. Deleting removes your profile records and login permanently.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={dangerBusy !== null}
                  onClick={() => void handleDeactivateAccount()}
                  className="px-4 py-2 text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {dangerBusy === 'deactivate' ? 'Deactivating...' : 'Deactivate Account'}
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="Type DELETE to confirm"
                    aria-label="Type DELETE to confirm account deletion"
                    className="px-3 py-2 text-xs border border-red-300 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                  <button
                    type="button"
                    disabled={dangerBusy !== null}
                    onClick={() => void handleDeleteAccount()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {dangerBusy === 'delete' ? 'Deleting...' : 'Delete Account'}
                  </button>
                </div>
              </div>
            </section>
          </div>
        ) : workspaceTab === 'poster' && !posterProfile ? (
          <div className="border border-slate-200 rounded-xl p-10 text-center bg-white space-y-3">
            <h2 className="text-lg font-bold text-slate-950">
              You haven&apos;t set up a Customer profile yet
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Activate your Customer profile to publish tasks on the map, fund escrow, and track
              your household spending ledger.
            </p>
            <button
              type="button"
              onClick={() => onActivateRole('poster')}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              Activate Customer Profile
            </button>
          </div>
        ) : workspaceTab === 'tasker' && !taskerProfile ? (
          <div className="border border-slate-200 rounded-xl p-10 text-center bg-white space-y-3">
            <h2 className="text-lg font-bold text-slate-950">
              You haven&apos;t set up a Tasker profile yet
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Activate your Tasker profile to list your skills, verify your ID &amp; insurance,
              connect Stripe Express payouts, and submit offers on nearby jobs.
            </p>
            <button
              type="button"
              onClick={() => onActivateRole('tasker')}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Activate Tasker Profile
            </button>
          </div>
        ) : workspaceTab === 'business' && !businessProfile ? (
          <div className="border border-slate-200 rounded-xl p-10 text-center bg-white space-y-3">
            <h2 className="text-lg font-bold text-slate-950">
              You haven&apos;t set up a Business profile yet
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Activate your Business Client profile to post commercial projects, specify contractor
              requirements, and manage team payouts.
            </p>
            <button
              type="button"
              onClick={() => onActivateRole('business')}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Activate Business Profile
            </button>
          </div>
        ) : (
          <>
            {/* Customer Profile Page (/profile/customer) */}
            {workspaceTab === 'poster' && posterProfile && (
              <form
                onSubmit={handleSavePoster}
                className="border border-slate-200 rounded-xl p-6 space-y-4 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-950">
                      Customer Profile &amp; Neighborhood
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Signed in as {firebaseUser.email} · Private Customer details
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="edit-poster-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Full Name
                    </label>
                    <input
                      id="edit-poster-name"
                      type="text"
                      required
                      value={posterName}
                      onChange={(e) => setPosterName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-poster-area" className="block text-xs font-semibold text-slate-700 mb-1">
                      City / Neighborhood
                    </label>
                    <input
                      id="edit-poster-area"
                      type="text"
                      required
                      value={posterArea}
                      onChange={(e) => setPosterArea(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-poster-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                      Phone (Optional)
                    </label>
                    <input
                      id="edit-poster-phone"
                      type="tel"
                      value={posterPhone}
                      onChange={(e) => setPosterPhone(e.target.value)}
                      placeholder="(404) 555-0190"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="edit-poster-bio" className="block text-xs font-semibold text-slate-700 mb-1">
                    Preferences &amp; Task Notes
                  </label>
                  <textarea
                    id="edit-poster-bio"
                    rows={2}
                    value={posterBio}
                    onChange={(e) => setPosterBio(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </form>
            )}

            {/* Business Profile Page (/profile/business) */}
            {workspaceTab === 'business' && businessProfile && (
              <form
                onSubmit={handleSaveBusiness}
                className="border border-slate-200 rounded-xl p-6 space-y-4 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-2.5">
                    <Building2 className="w-5 h-5 text-slate-700 shrink-0" />
                    <div>
                      <h2 className="text-base font-extrabold text-slate-950">
                        Business Profile &amp; Contractor Standards
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {firebaseUser.email} · Status: {businessProfile.accountStatus || 'pending'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Saving...' : 'Save Business Profile'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="edit-biz-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Business Name
                    </label>
                    <input
                      id="edit-biz-name"
                      type="text"
                      required
                      value={bizCompanyName}
                      onChange={(e) => setBizCompanyName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-biz-contact" className="block text-xs font-semibold text-slate-700 mb-1">
                      Contact Person
                    </label>
                    <input
                      id="edit-biz-contact"
                      type="text"
                      required
                      value={bizContactName}
                      onChange={(e) => setBizContactName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-biz-address" className="block text-xs font-semibold text-slate-700 mb-1">
                      Business Address / City
                    </label>
                    <input
                      id="edit-biz-address"
                      type="text"
                      required
                      value={bizAddress}
                      onChange={(e) => setBizAddress(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-biz-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                      Business Phone (Optional)
                    </label>
                    <input
                      id="edit-biz-phone"
                      type="tel"
                      value={bizPhone}
                      onChange={(e) => setBizPhone(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="edit-biz-info" className="block text-xs font-semibold text-slate-700 mb-1">
                    Company Overview
                  </label>
                  <textarea
                    id="edit-biz-info"
                    rows={2}
                    value={bizInfo}
                    onChange={(e) => setBizInfo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="edit-biz-req" className="block text-xs font-semibold text-slate-700 mb-1">
                    Contractor Requirements
                  </label>
                  <input
                    id="edit-biz-req"
                    type="text"
                    value={bizRequirements}
                    onChange={(e) => setBizRequirements(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </form>
            )}

            {/* Tasker Profile Editor (/profile/tasker) */}
            {workspaceTab === 'tasker' && taskerProfile && taskerSubTab === 'profile' && (
              <form
                onSubmit={handleSaveTasker}
                className="border border-slate-200 rounded-xl p-6 space-y-5 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-950">
                      Public Tasker Profile &amp; Credentials
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Rating {taskerProfile.rating.toFixed(1)} ★ · {taskerProfile.completedTasks}{' '}
                      tasks completed · Visible to Posters on offers
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>

                {/* Verification & Insurance Toggles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3 bg-slate-50">
                    <div className="flex items-center gap-2.5">
                      <UserCheck
                        className={`w-4 h-4 shrink-0 ${
                          idVerified ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      />
                      <div>
                        <div className="text-xs font-bold text-slate-950">Identity Verified</div>
                        <div className="text-[11px] text-slate-500">
                          {idVerified ? 'Badge active on public profile' : 'Currently unverified'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={idVerified}
                      onClick={() => handleToggleVerification('idVerified', !idVerified)}
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                        idVerified ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          idVerified ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3 bg-slate-50">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck
                        className={`w-4 h-4 shrink-0 ${
                          insured ? 'text-blue-600' : 'text-slate-400'
                        }`}
                      />
                      <div>
                        <div className="text-xs font-bold text-slate-950">
                          Liability Insurance
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {insured ? 'Coverage badge visible to Posters' : 'Not toggled on'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={insured}
                      onClick={() => handleToggleVerification('insured', !insured)}
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                        insured ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          insured ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="edit-tasker-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Display Name
                    </label>
                    <input
                      id="edit-tasker-name"
                      type="text"
                      required
                      value={taskerName}
                      onChange={(e) => setTaskerName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-tasker-area" className="block text-xs font-semibold text-slate-700 mb-1">
                      Service Neighborhood
                    </label>
                    <input
                      id="edit-tasker-area"
                      type="text"
                      required
                      value={taskerArea}
                      onChange={(e) => setTaskerArea(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-tasker-rate" className="block text-xs font-semibold text-slate-700 mb-1">
                      Hourly Rate ($ USD)
                    </label>
                    <input
                      id="edit-tasker-rate"
                      type="number"
                      min="15"
                      max="5000"
                      required
                      value={taskerRate}
                      onChange={(e) => setTaskerRate(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="edit-tasker-headline" className="block text-xs font-semibold text-slate-700 mb-1">
                      Specialty Headline
                    </label>
                    <input
                      id="edit-tasker-headline"
                      type="text"
                      required
                      value={taskerHeadline}
                      onChange={(e) => setTaskerHeadline(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-tasker-availability" className="block text-xs font-semibold text-slate-700 mb-1">
                      Availability Schedule
                    </label>
                    <input
                      id="edit-tasker-availability"
                      type="text"
                      value={taskerAvailability}
                      onChange={(e) => setTaskerAvailability(e.target.value)}
                      placeholder="Flexible weekdays & weekends"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="edit-tasker-bio" className="block text-xs font-semibold text-slate-700 mb-1">
                    Bio &amp; Equipment Summary
                  </label>
                  <textarea
                    id="edit-tasker-bio"
                    rows={2}
                    value={taskerBio}
                    onChange={(e) => setTaskerBio(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Skills ({taskerSkills.length}/10)
                  </span>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {taskerSkills.map((skill) => (
                      <button
                        key={skill}
                        type="button"
                        onClick={() =>
                          setTaskerSkills((prev) => prev.filter((s) => s !== skill))
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-red-50 hover:text-red-700 text-slate-800 rounded-md border border-slate-200 cursor-pointer"
                      >
                        <span>{skill}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newSkillInput}
                      onChange={(e) => setNewSkillInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddSkill();
                        }
                      }}
                      placeholder="Add a skill (e.g. TV Mounting)"
                      className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="button"
                      onClick={handleAddSkill}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Dedicated Stripe Express Payout Setup Page (/profile/tasker/payouts) */}
            {workspaceTab === 'tasker' && taskerProfile && taskerSubTab === 'payout_setup' && (
              <section className="border border-slate-200 rounded-xl bg-white p-6 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base font-extrabold text-slate-950">
                        Stripe Express Payout Account
                      </h2>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      {isStripeActive ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          Automatic Payouts Active
                        </span>
                      ) : taskerProfile.stripeAccountId ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {stripeStatusLabel}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                          <CreditCard className="w-3.5 h-3.5 shrink-0" />
                          Not Connected
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
                      {isStripeActive
                        ? 'Your Stripe Express account is verified for automatic destination payouts when Posters confirm completed jobs.'
                        : taskerProfile.stripeAccountId
                        ? 'Finish Stripe-hosted identity and bank verification so your recipient transfers capability becomes active.'
                        : 'Link a Stripe Express account via Stripe-hosted onboarding to receive automatic bank payouts for completed tasks.'}
                    </p>
                    {taskerProfile.stripeAccountId && (
                      <p className="text-[11px] font-mono-num text-slate-500 pt-0.5">
                        Connected Account ID: {taskerProfile.stripeAccountId}
                        {taskerProfile.stripeConnectVersion
                          ? ` · ${taskerProfile.stripeConnectVersion.toUpperCase()}`
                          : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto shrink-0">
                    {!taskerProfile.stripeAccountId ? (
                      <button
                        type="button"
                        disabled={stripeBusy !== null}
                        onClick={() => void handleStartStripeOnboarding()}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        {stripeBusy === 'onboard'
                          ? 'Redirecting to Stripe...'
                          : 'Connect Stripe Express'}
                      </button>
                    ) : isStripeActive ? (
                      <>
                        <button
                          type="button"
                          disabled={stripeBusy !== null}
                          onClick={() => void handleOpenExpressDashboard()}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {stripeBusy === 'dashboard'
                            ? 'Opening...'
                            : 'Open Express Dashboard'}
                        </button>
                        <button
                          type="button"
                          disabled={stripeBusy !== null}
                          onClick={() => void handleSyncStripeStatus()}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${stripeBusy === 'sync' ? 'animate-spin' : ''}`}
                          />
                          {stripeBusy === 'sync' ? 'Checking...' : 'Refresh Status'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={stripeBusy !== null}
                          onClick={() => void handleStartStripeOnboarding()}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {stripeBusy === 'onboard'
                            ? 'Redirecting...'
                            : 'Resume Stripe Verification'}
                        </button>
                        <button
                          type="button"
                          disabled={stripeBusy !== null}
                          onClick={() => void handleSyncStripeStatus()}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${stripeBusy === 'sync' ? 'animate-spin' : ''}`}
                          />
                          {stripeBusy === 'sync' ? 'Checking...' : 'Check Status'}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {!isStripeActive && stripeRequirements.length > 0 && (
                  <div className="border-t border-amber-200 bg-amber-50/70 rounded-lg px-4 py-3 space-y-1.5">
                    <div className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>Outstanding Stripe requirements ({stripeRequirements.length})</span>
                    </div>
                    <ul className="list-disc pl-5 text-[11px] font-mono-num text-amber-800 space-y-0.5">
                      {stripeRequirements.slice(0, 8).map((req) => (
                        <li key={req}>{req}</li>
                      ))}
                      {stripeRequirements.length > 8 && (
                        <li>+{stripeRequirements.length - 8} more items in Stripe onboarding</li>
                      )}
                    </ul>
                  </div>
                )}

                {stripeStatusNote && (
                  <div className="border border-slate-200 bg-slate-50 text-slate-800 text-xs font-medium rounded-lg px-3.5 py-2.5 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{stripeStatusNote}</span>
                  </div>
                )}

                {stripeError && (
                  <div className="border border-red-200 bg-red-50 text-red-800 text-xs font-medium rounded-lg px-3.5 py-2.5">
                    {stripeError}
                  </div>
                )}

                {/* Step-by-Step Guide */}
                <div className="border-t border-slate-200 pt-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-950">
                      How to Link Your Stripe Express Account for Payouts
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Complete these four steps in order. Onboarding typically takes 3 to 5 minutes.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5 pt-1">
                    <div className="space-y-1">
                      <div className="text-xs font-bold text-slate-950">
                        01. Launch Stripe-Hosted Onboarding
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Click <span className="font-semibold text-slate-800">Connect Stripe Express</span> above.
                        Task Me creates a secure, single-use onboarding link and takes you directly
                        to Stripe. If you already use Stripe Express elsewhere, sign in with that
                        same email and mobile number.
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="text-xs font-bold text-slate-950">
                        02. Confirm Identity &amp; Tax Information
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Provide your legal name, date of birth, mobile number for SMS security,
                        residential address, and SSN or EIN. Stripe verifies this automatically so
                        your account can receive contractor transfers and 1099 forms.
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="text-xs font-bold text-slate-950">
                        03. Add Your Payout Bank Account or Debit Card
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Connect a checking account (routing &amp; account number) or eligible debit
                        card where Task Me payouts will be deposited. Banking credentials are
                        handled exclusively by Stripe and never stored on Task Me servers.
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="text-xs font-bold text-slate-950">
                        04. Return &amp; Verify Active Status
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Once Stripe finishes, you will return to this page automatically. Click{' '}
                        <span className="font-semibold text-slate-800">Check Status</span> above to
                        confirm your payout capability reads{' '}
                        <span className="font-semibold text-emerald-700">
                          Automatic Payouts Active
                        </span>
                        .
                      </p>
                    </div>
                  </div>
                </div>

                {/* Escrow Release & Status Reference */}
                <div className="border-t border-slate-200 pt-5 grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <h3 className="text-xs font-extrabold text-slate-950">
                      When Payouts Are Released
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
                      <li>
                        <span className="font-semibold text-slate-800">Before work starts:</span>{' '}
                        When a Customer or Business accepts your offer, they authorize payment into
                        Task Me Escrow.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-800">Upon completion:</span>{' '}
                        Once the client marks the task complete, Task Me sends a Stripe transfer for
                        your net earnings (task total minus the platform fee) straight to your
                        linked Stripe Express balance.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-800">Bank arrival:</span>{' '}
                        Standard bank deposits settle on Stripe&apos;s rolling payout schedule
                        (typically 2 business days after your first completed payout).
                      </li>
                    </ul>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-xs font-extrabold text-slate-950">
                      Account Statuses &amp; Managing Bank Details
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
                      <li>
                        <span className="font-semibold text-amber-800">
                          Onboarding Incomplete / Verification Pending:
                        </span>{' '}
                        Stripe needs additional details or is reviewing your ID. Click{' '}
                        <span className="font-semibold text-slate-800">
                          Resume Stripe Verification
                        </span>{' '}
                        to finish any listed requirements.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-800">
                          Updating your bank or viewing tax forms:
                        </span>{' '}
                        Once active, use{' '}
                        <span className="font-semibold text-slate-800">
                          Open Express Dashboard
                        </span>{' '}
                        to swap bank accounts, inspect individual transfers, or download 1099
                        documents.
                      </li>
                    </ul>
                  </div>
                </div>
              </section>
            )}

            {/* Completed Tasks & Stripe Escrow Payouts (Tasker Profile Page Only) */}
            {workspaceTab === 'tasker' && taskerProfile && taskerSubTab === 'profile' && (
              <section className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base font-extrabold text-slate-950">
                        Completed Tasks &amp; Stripe Escrow Payouts
                      </h2>
                      {isStripeActive ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                          <CreditCard className="w-3.5 h-3.5 shrink-0" />
                          Payouts Active
                        </span>
                      ) : taskerProfile.stripeAccountId ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          {stripeStatusLabel}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                          <CreditCard className="w-3.5 h-3.5 shrink-0" />
                          Stripe Not Connected
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Full history of completed escrow jobs and Stripe Connect transfer IDs
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={payoutsLoading}
                    onClick={() => void loadPayoutHistory(null, false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${payoutsLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                {/* Summary Strip */}
                <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 grid grid-cols-2 sm:grid-cols-4 gap-4 sm:divide-x sm:divide-slate-200">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      Completed Jobs
                    </div>
                    <div className="text-lg font-extrabold text-slate-950 font-mono-num mt-0.5">
                      {completedEntries.length}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {payoutSummary.transferCount} with transfer ID
                    </div>
                  </div>
                  <div className="sm:pl-4">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Gross Released
                    </div>
                    <div className="text-lg font-extrabold text-slate-950 font-mono-num mt-0.5">
                      {formatCurrency(payoutSummary.gross)}
                    </div>
                  </div>
                  <div className="sm:pl-4">
                    <div className="text-[11px] font-semibold text-slate-500">Platform Fees</div>
                    <div className="text-lg font-extrabold text-slate-700 font-mono-num mt-0.5">
                      {formatCurrency(payoutSummary.fees)}
                    </div>
                  </div>
                  <div className="sm:pl-4">
                    <div className="text-[11px] font-semibold text-slate-500">Net Received</div>
                    <div className="text-lg font-extrabold text-emerald-700 font-mono-num mt-0.5">
                      {formatCurrency(payoutSummary.net)}
                    </div>
                  </div>
                </div>

                {payoutsError && (
                  <div className="mx-6 mt-4 border border-red-200 bg-red-50 text-red-800 text-xs font-medium rounded-lg px-3.5 py-2.5">
                    {payoutsError}
                  </div>
                )}

                {completedEntries.length > 0 && (
                  <div className="px-6 py-3 border-b border-slate-100">
                    <div className="relative max-w-sm">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={payoutSearch}
                        onChange={(e) => setPayoutSearch(e.target.value)}
                        placeholder="Search task, poster, or transfer ID..."
                        aria-label="Search completed tasks and Stripe transfers"
                        className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>
                )}

                {payoutsLoading && completedEntries.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Loading completed tasks and Stripe transfers...
                  </div>
                ) : filteredCompletedEntries.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-600">
                    {payoutSearch.trim()
                      ? 'No completed tasks match that search.'
                      : 'No completed escrow payouts yet. Once a Poster completes a job and funds are released, the task and Stripe transfer ID will appear here.'}
                  </div>
                ) : (
                  <>
                    {/* Mobile Card List */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {filteredCompletedEntries.map((entry) => {
                        const isCopied =
                          Boolean(entry.stripeTransferId) &&
                          copiedTransferId === entry.stripeTransferId;
                        return (
                          <div key={`m-${entry.id}`} className="p-4 space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="font-semibold text-sm text-slate-950">
                                  {entry.title}
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5">
                                  {entry.posterName} · {entry.category} ·{' '}
                                  {entry.dateIso
                                    ? formatShortDate(entry.dateIso)
                                    : entry.dateLabel || 'Completed'}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-mono-num text-sm font-extrabold text-emerald-700">
                                  {formatCurrency(entry.netAmount)}
                                </div>
                                <div className="text-[11px] font-mono-num text-slate-500">
                                  Gross {formatCurrency(entry.grossAmount)}
                                  {entry.platformFee !== null
                                    ? ` · Fee -${formatCurrency(entry.platformFee)}`
                                    : ''}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              {entry.stripeTransferId ? (
                                <div className="inline-flex items-center gap-1.5 min-w-0">
                                  <span className="font-mono-num text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-md truncate max-w-[180px]">
                                    {entry.stripeTransferId}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyTransferId(entry.stripeTransferId)}
                                    aria-label={`Copy transfer ID ${entry.stripeTransferId}`}
                                    className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500 hover:text-slate-950 hover:bg-slate-100 rounded-md cursor-pointer"
                                  >
                                    {isCopied ? (
                                      <Check className="w-4 h-4 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-4 h-4" />
                                    )}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400">
                                  {entry.paymentStatus === 'paid'
                                    ? 'Transfer recorded'
                                    : 'Awaiting Stripe transfer'}
                                </span>
                              )}

                              {entry.hasTaskDoc && entry.taskId && (
                                <button
                                  type="button"
                                  onClick={() => onInspectTask(entry.taskId)}
                                  className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                                >
                                  Inspect
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                            <th className="py-2.5 px-4 font-semibold">Completed Task</th>
                            <th className="py-2.5 px-4 font-semibold">Poster</th>
                            <th className="py-2.5 px-4 font-semibold">Stripe Transfer ID</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Gross</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Fee</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Net Payout</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredCompletedEntries.map((entry) => {
                            const isCopied =
                              Boolean(entry.stripeTransferId) &&
                              copiedTransferId === entry.stripeTransferId;
                            return (
                              <tr key={entry.id} className="hover:bg-slate-50/80">
                                <td className="py-3 px-4">
                                  <div className="font-semibold text-slate-950">
                                    {entry.title}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    {entry.category} ·{' '}
                                    {entry.dateIso
                                      ? formatShortDate(entry.dateIso)
                                      : entry.dateLabel || 'Completed'}
                                  </div>
                                </td>
                                <td className="py-3 px-4 text-xs text-slate-700">
                                  {entry.posterName}
                                </td>
                                <td className="py-3 px-4">
                                  {entry.stripeTransferId ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <span className="font-mono-num text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                        {entry.stripeTransferId}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleCopyTransferId(entry.stripeTransferId)
                                        }
                                        aria-label={`Copy transfer ID ${entry.stripeTransferId}`}
                                        className="p-1 text-slate-500 hover:text-slate-950 hover:bg-slate-100 rounded-md cursor-pointer"
                                      >
                                        {isCopied ? (
                                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-xs text-slate-400">
                                      {entry.paymentStatus === 'paid'
                                        ? 'Transfer recorded'
                                        : 'Awaiting Stripe transfer'}
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-600">
                                  {formatCurrency(entry.grossAmount)}
                                </td>
                                <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-500">
                                  {entry.platformFee !== null
                                    ? `-${formatCurrency(entry.platformFee)}`
                                    : '—'}
                                </td>
                                <td className="py-3 px-4 text-right font-mono-num font-bold text-emerald-700">
                                  {formatCurrency(entry.netAmount)}
                                </td>
                                <td className="py-3 px-4 text-right">
                                  {entry.hasTaskDoc && entry.taskId ? (
                                    <button
                                      type="button"
                                      onClick={() => onInspectTask(entry.taskId)}
                                      className="px-2.5 py-1 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                                    >
                                      Inspect
                                    </button>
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

                    {payoutsCursor && (
                      <div className="px-6 py-3 border-t border-slate-100 flex justify-center">
                        <button
                          type="button"
                          disabled={payoutsLoadingMore}
                          onClick={() => void loadPayoutHistory(payoutsCursor, true)}
                          className="px-4 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-60"
                        >
                          {payoutsLoadingMore ? 'Loading...' : 'Load more completed tasks'}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {/* Task History & Escrow Payment Ledger */}
            {(workspaceTab !== 'tasker' || taskerSubTab === 'profile') && (
              <section className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-950">
                      {workspaceTab === 'business'
                        ? 'Business Projects & Contractor Ledger'
                        : workspaceTab === 'poster'
                        ? 'Posted Tasks & Escrow Ledger'
                        : 'Tasker Bids, Jobs & Payout Ledger'}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Live cloud summary across Pending, Held in Escrow, and Released payments
                    </p>
                  </div>

                  <div className="flex items-center gap-6">
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">Held in Escrow</div>
                      <div className="text-sm font-extrabold text-amber-700 font-mono-num">
                        {formatCurrency(totalEscrowHeld)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">
                        {isClientTab ? 'Total Released' : 'Total Earned'}
                      </div>
                      <div className="text-sm font-extrabold text-emerald-700 font-mono-num">
                        {formatCurrency(totalReleased)}
                      </div>
                    </div>
                  </div>
                </div>

                {ledgerTasks.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-600">
                    {isClientTab
                      ? 'No cloud jobs posted yet. Return to the marketplace to post your first project.'
                      : 'No bids or assigned cloud jobs yet. Open any task on the marketplace map to submit an offer.'}
                  </div>
                ) : (
                  <>
                    {/* Mobile Ledger Cards */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {ledgerTasks.map((t) => {
                        const StatusIcon =
                          t.escrowStatus === 'released'
                            ? CheckCircle2
                            : t.escrowStatus === 'held'
                            ? Lock
                            : Clock;
                        const statusColor =
                          t.escrowStatus === 'released'
                            ? 'text-emerald-700'
                            : t.escrowStatus === 'held'
                            ? 'text-amber-700'
                            : 'text-blue-700';
                        const statusText =
                          t.escrowStatus === 'released'
                            ? 'Released'
                            : t.escrowStatus === 'held'
                            ? 'Held in Escrow'
                            : 'Pending';

                        return (
                          <div key={`m-ledger-${t.id}`} className="p-4 space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="font-semibold text-sm text-slate-950">
                                  {t.title}
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5">
                                  {t.category} · {t.when}
                                </div>
                                <div className="text-xs text-slate-600 mt-1">
                                  {isClientTab
                                    ? `Tasker: ${t.assignedTasker || 'Awaiting offer'}`
                                    : `Poster: ${t.posterName || 'Requester'}`}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-mono-num text-sm font-extrabold text-slate-950">
                                  {formatCurrency(t.escrowAmount)}
                                </div>
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-semibold mt-0.5 ${statusColor}`}
                                >
                                  <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                                  {statusText}
                                </span>
                              </div>
                            </div>

                            {t.stripeTransferId && (
                              <div className="text-[11px] font-mono-num text-emerald-700 truncate">
                                {t.stripeTransferId}
                              </div>
                            )}

                            <div className="flex items-center gap-2 pt-1">
                              {isClientTab && t.escrowStatus === 'held' && (
                                <button
                                  type="button"
                                  onClick={() => onMarkComplete(t.id)}
                                  className="flex-1 min-h-[40px] px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer whitespace-nowrap text-center"
                                >
                                  Mark Complete
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onInspectTask(t.id)}
                                className="flex-1 min-h-[40px] px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap text-center"
                              >
                                Inspect
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Ledger Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                            <th className="py-2.5 px-4 font-semibold">Task</th>
                            <th className="py-2.5 px-4 font-semibold">
                              {isClientTab ? 'Assigned Tasker' : 'Poster'}
                            </th>
                            <th className="py-2.5 px-4 font-semibold">Escrow Status</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Amount</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {ledgerTasks.map((t) => {
                            const StatusIcon =
                              t.escrowStatus === 'released'
                                ? CheckCircle2
                                : t.escrowStatus === 'held'
                                ? Lock
                                : Clock;
                            const statusColor =
                              t.escrowStatus === 'released'
                                ? 'text-emerald-700'
                                : t.escrowStatus === 'held'
                                ? 'text-amber-700'
                                : 'text-blue-700';
                            const statusText =
                              t.escrowStatus === 'released'
                                ? 'Released'
                                : t.escrowStatus === 'held'
                                ? 'Held in Escrow'
                                : 'Pending';

                            return (
                              <tr key={t.id} className="hover:bg-slate-50/80">
                                <td className="py-3 px-4">
                                  <div className="font-semibold text-slate-950">{t.title}</div>
                                  <div className="text-xs text-slate-500">
                                    {t.category} · {t.when}
                                  </div>
                                </td>
                                <td className="py-3 px-4 text-xs text-slate-700">
                                  {isClientTab
                                    ? t.assignedTasker || 'Awaiting offer'
                                    : t.posterName || 'Requester'}
                                </td>
                                <td className="py-3 px-4">
                                  <span
                                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusColor}`}
                                  >
                                    <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                                    {statusText}
                                  </span>
                                  {t.stripeTransferId && (
                                    <div className="text-[10px] font-mono-num text-emerald-700 mt-0.5 truncate max-w-[160px]">
                                      {t.stripeTransferId}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-right font-mono-num font-bold text-slate-950">
                                  {formatCurrency(t.escrowAmount)}
                                </td>
                                <td className="py-3 px-4 text-right">
                                  <div className="inline-flex items-center gap-2">
                                    {isClientTab && t.escrowStatus === 'held' && (
                                      <button
                                        type="button"
                                        onClick={() => onMarkComplete(t.id)}
                                        className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer whitespace-nowrap"
                                      >
                                        Mark Complete
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onInspectTask(t.id)}
                                      className="px-2.5 py-1 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                                    >
                                      Inspect
                                    </button>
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
          </>
        )}
      </div>
    </div>
  );
}
