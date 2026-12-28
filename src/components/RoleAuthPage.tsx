import { useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import {
  saveBusinessProfile,
  savePosterProfile,
  saveTaskerProfile,
  saveUserSettings,
} from '../services/taskMeCloud';
import { METRO_PRESETS } from '../data/marketplaceData';
import type {
  BusinessProfile,
  PosterProfile,
  TaskerProfileCloud,
  UserLocation,
  UserRole,
  UserSettings,
} from '../types/marketplace';

export type AuthScreenStep =
  | 'welcome'
  | 'role_select'
  | 'login'
  | 'register'
  | 'forgot_password';

interface RoleAuthPageProps {
  mode: UserRole;
  initialStep?: AuthScreenStep;
  firebaseUser: User | null;
  posterProfile: PosterProfile | null;
  taskerProfile: TaskerProfileCloud | null;
  businessProfile: BusinessProfile | null;
  userSettings: UserSettings | null;
  userLocation: UserLocation;
  onSwitchMode: (nextMode: UserRole) => void;
  onExitAuth: () => void;
  onPosterReady: (profile: PosterProfile) => void;
  onTaskerReady: (profile: TaskerProfileCloud) => void;
  onBusinessReady: (profile: BusinessProfile) => void;
  onUserReloaded: (user: User | null) => void;
  onReactivated: (settings: UserSettings) => void;
  onNavigateAdmin?: () => void;
}

const DEFAULT_SKILL_PRESETS = [
  'Furniture assembly',
  'Home cleaning',
  'Movers',
  'Handyperson',
  'Deliveries',
  'Gardening & landscaping',
  'Painting',
];

const AVAILABILITY_PRESETS = [
  'Flexible weekdays & weekends',
  'Weekdays (Mon–Fri, 8 AM – 6 PM)',
  'Evenings & weekends',
  'Mornings only (7 AM – 12 PM)',
  '24/7 emergency & same-day jobs',
];

const ROLE_META: Record<
  UserRole,
  {
    label: string;
    shortTitle: string;
    subtitle: string;
    portalTag: string;
    highlights: string[];
  }
> = {
  poster: {
    label: 'Customer',
    shortTitle: 'Customer',
    subtitle: 'I need someone to complete a task.',
    portalTag: 'Task Me · Customer Portal',
    highlights: [
      'Publish tasks on the live neighborhood map',
      'Compare verified Tasker ratings, skills, and quotes',
      'Lock payments safely in escrow until job completion',
    ],
  },
  tasker: {
    label: 'Tasker',
    shortTitle: 'Tasker',
    subtitle: 'I want to offer services and earn money.',
    portalTag: 'Task Me · Tasker Portal',
    highlights: [
      'Showcase your hourly rate, availability, and credentials',
      'Submit competitive bids and message customers live',
      'Receive automated Stripe Express escrow payouts',
    ],
  },
  business: {
    label: 'Business',
    shortTitle: 'Business',
    subtitle: 'I need to hire and manage contractors.',
    portalTag: 'Task Me · Business Client Portal',
    highlights: [
      'Manage company job requests and recurring project scopes',
      'Set contractor insurance & verification requirements',
      'Track all funded escrow projects in one team ledger',
    ],
  },
};

export default function RoleAuthPage({
  mode,
  initialStep = 'welcome',
  firebaseUser,
  posterProfile,
  taskerProfile,
  businessProfile,
  userSettings,
  userLocation,
  onSwitchMode,
  onExitAuth,
  onPosterReady,
  onTaskerReady,
  onBusinessReady,
  onUserReloaded,
  onReactivated,
  onNavigateAdmin,
}: RoleAuthPageProps) {
  const [screen, setScreen] = useState<AuthScreenStep>(initialStep);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Login form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Registration form
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regAcceptedTerms, setRegAcceptedTerms] = useState(false);

  // Forgot password
  const [resetEmail, setResetEmail] = useState('');

  // Customer (poster) onboarding
  const [posterName, setPosterName] = useState('');
  const [posterNeighborhood, setPosterNeighborhood] = useState(userLocation.label);
  const [posterPhone, setPosterPhone] = useState('');
  const [posterBio, setPosterBio] = useState('');

  // Tasker onboarding
  const [taskerName, setTaskerName] = useState('');
  const [taskerHeadline, setTaskerHeadline] = useState('Reliable Local Handyperson & Mover');
  const [taskerNeighborhood, setTaskerNeighborhood] = useState(userLocation.label);
  const [taskerAvailability, setTaskerAvailability] = useState(AVAILABILITY_PRESETS[0]);
  const [taskerRate, setTaskerRate] = useState('65');
  const [taskerBio, setTaskerBio] = useState('');
  const [taskerSkills, setTaskerSkills] = useState<string[]>([
    'Furniture assembly',
    'Handyperson',
  ]);
  const [idVerified, setIdVerified] = useState(true);
  const [insured, setInsured] = useState(false);

  // Business onboarding
  const [bizCompanyName, setBizCompanyName] = useState('');
  const [bizContactName, setBizContactName] = useState('');
  const [bizAddress, setBizAddress] = useState(userLocation.label);
  const [bizPhone, setBizPhone] = useState('');
  const [bizInfo, setBizInfo] = useState('');
  const [bizRequirements, setBizRequirements] = useState(
    'ID Verified & Liability Insurance preferred for commercial site work.'
  );

  useEffect(() => {
    setAuthError(null);
    setAuthNotice(null);
    setScreen(initialStep);
    setPosterNeighborhood(userLocation.label);
    setTaskerNeighborhood(userLocation.label);
    setBizAddress(userLocation.label);
  }, [mode, initialStep, userLocation.label]);

  useEffect(() => {
    if (!firebaseUser) return;
    const fallbackName =
      firebaseUser.displayName ||
      [regFirstName, regLastName].filter(Boolean).join(' ').trim() ||
      '';
    if (fallbackName) {
      setPosterName((prev) => prev || fallbackName);
      setTaskerName((prev) => prev || fallbackName);
      setBizContactName((prev) => prev || fallbackName);
    }
    if (regPhone.trim()) {
      setPosterPhone((prev) => prev || regPhone.trim());
      setBizPhone((prev) => prev || regPhone.trim());
    }
  }, [firebaseUser, regFirstName, regLastName, regPhone]);

  const isDeactivated = Boolean(firebaseUser && userSettings?.deactivated);
  const needsEmailVerification = Boolean(firebaseUser && !firebaseUser.emailVerified);
  const needsOnboarding =
    Boolean(firebaseUser) &&
    !isDeactivated &&
    !needsEmailVerification &&
    ((mode === 'poster' && !posterProfile) ||
      (mode === 'tasker' && !taskerProfile) ||
      (mode === 'business' && !businessProfile));

  const formatAuthError = (err: unknown): string => {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';

    switch (code) {
      case 'auth/operation-not-allowed':
      case 'auth/admin-restricted-operation':
        return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Use "Continue with Google" below or enable Email/Password in Firebase Console.';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists. Try signing in or resetting your password.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/weak-password':
        return 'Password must be at least 6 characters long.';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Incorrect email or password. Double-check your credentials or reset your password.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a moment before trying again.';
      case 'auth/internal-error':
        return 'Sign-in failed with auth/internal-error. Check Firebase App Check / Authorized Domains settings or open the app in a standalone tab.';
      case 'auth/popup-blocked':
        return 'Your browser blocked the Google sign-in popup. Allow popups for this page and try again.';
      case 'auth/popup-closed-by-user':
        return 'The Google sign-in popup was closed before completing login.';
      case 'auth/cancelled-popup-request':
        return 'Another sign-in window is already open. Complete sign-in there or try again.';
      case 'auth/unauthorized-domain':
        return `This domain (${window.location.hostname}) is not in Firebase Authentication → Settings → Authorized domains.`;
      case 'auth/web-storage-unsupported':
        return 'Browser storage or third-party cookies are blocked in this embedded frame. Open the app in a new tab to sign in.';
      default:
        return err instanceof Error ? err.message : 'Authentication error. Please try again.';
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setIsBusy(true);
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    if (!loginEmail.trim() || !loginPassword) {
      setAuthError('Enter your email address and password.');
      return;
    }
    setIsBusy(true);
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      await signInWithEmailAndPassword(auth, loginEmail.trim(), loginPassword);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);

    const first = regFirstName.trim();
    const last = regLastName.trim();
    const email = regEmail.trim();
    if (!first || !last || !email) {
      setAuthError('First name, last name, and email address are required.');
      return;
    }
    if (regPassword.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    if (!regAcceptedTerms) {
      setAuthError('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }

    setIsBusy(true);
    try {
      await setPersistence(auth, browserLocalPersistence);
      const cred = await createUserWithEmailAndPassword(auth, email, regPassword);
      await updateProfile(cred.user, { displayName: `${first} ${last}`.trim() });
      try {
        await sendEmailVerification(cred.user);
        setAuthNotice(`Verification link sent to ${email}.`);
      } catch {
        setAuthNotice('Account created. Use Resend Verification Email below if needed.');
      }
      onUserReloaded(cred.user);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    const email = resetEmail.trim();
    if (!email) {
      setAuthError('Enter your account email address.');
      return;
    }
    setIsBusy(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setAuthNotice(`Password reset instructions have been sent to ${email}.`);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!firebaseUser) return;
    setAuthError(null);
    setAuthNotice(null);
    setIsBusy(true);
    try {
      await sendEmailVerification(firebaseUser);
      setAuthNotice(`Verification email resent to ${firebaseUser.email}.`);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleCheckVerified = async () => {
    if (!firebaseUser) return;
    setAuthError(null);
    setAuthNotice(null);
    setIsBusy(true);
    try {
      await firebaseUser.reload();
      await firebaseUser.getIdToken(true);
      onUserReloaded(auth.currentUser);
      if (!auth.currentUser?.emailVerified) {
        setAuthError(
          'Your email is still marked unverified. Open the link in your inbox, then click Continue again.'
        );
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleReactivateAccount = async () => {
    if (!userSettings) return;
    setAuthError(null);
    setIsBusy(true);
    try {
      const updated = await saveUserSettings({
        notifyBids: userSettings.notifyBids,
        notifyMessages: userSettings.notifyMessages,
        notifyEscrow: userSettings.notifyEscrow,
        notifyMarketing: userSettings.notifyMarketing,
        showNeighborhoodOnly: userSettings.showNeighborhoodOnly,
        twoStepEscrowConfirm: userSettings.twoStepEscrowConfirm,
        allowDirectoryListing: userSettings.allowDirectoryListing,
        deactivated: false,
        deactivatedAt: '',
      });
      onReactivated(updated);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to reactivate account.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    await signOut(auth);
    onUserReloaded(null);
    setScreen('login');
  };

  const handleCreatePosterProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setAuthError(null);
    setIsBusy(true);
    try {
      const saved = await savePosterProfile(
        firebaseUser.uid,
        {
          displayName: posterName.trim() || firebaseUser.displayName || 'Task Me Customer',
          neighborhood: posterNeighborhood.trim() || userLocation.label,
          phone: posterPhone.trim(),
          bio:
            posterBio.trim() ||
            'Friendly local customer looking for dependable help around the home.',
          photoUrl: firebaseUser.photoURL || '',
        },
        true
      );
      onPosterReady(saved);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to create Customer profile.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCreateTaskerProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setAuthError(null);
    setIsBusy(true);
    try {
      const saved = await saveTaskerProfile(
        firebaseUser.uid,
        {
          displayName: taskerName.trim() || firebaseUser.displayName || 'Task Me Pro',
          headline: taskerHeadline.trim() || 'Local Task Specialist',
          neighborhood: taskerNeighborhood.trim() || userLocation.label,
          availability: taskerAvailability.trim() || AVAILABILITY_PRESETS[0],
          bio:
            taskerBio.trim() ||
            'Experienced, punctual Tasker bringing my own tools and high attention to detail.',
          skills: taskerSkills.length > 0 ? taskerSkills : ['Handyperson'],
          hourlyRate: Math.max(15, Number(taskerRate) || 55),
          idVerified,
          insured,
          photoUrl: firebaseUser.photoURL || '',
        },
        true
      );
      onTaskerReady(saved);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to create Tasker profile.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCreateBusinessProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setAuthError(null);
    setIsBusy(true);
    try {
      const saved = await saveBusinessProfile({
        companyName: bizCompanyName.trim(),
        contactName: bizContactName.trim() || firebaseUser.displayName || 'Operations Lead',
        businessAddress: bizAddress.trim() || userLocation.label,
        phone: bizPhone.trim(),
        companyInfo:
          bizInfo.trim() ||
          'Commercial and property operations team hiring vetted local Taskers.',
        contractorRequirements:
          bizRequirements.trim() ||
          'ID Verified & Liability Insurance preferred for site access.',
        photoUrl: firebaseUser.photoURL || '',
      });
      onBusinessReady(saved);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to create Business profile.');
    } finally {
      setIsBusy(false);
    }
  };

  const toggleSkill = (skill: string) => {
    setTaskerSkills((prev) =>
      prev.includes(skill)
        ? prev.filter((s) => s !== skill)
        : prev.length < 10
        ? [...prev, skill]
        : prev
    );
  };

  const meta = ROLE_META[mode];
  const isDarkPanel = mode === 'tasker' || mode === 'business';
  const HeaderIcon =
    mode === 'poster' ? ClipboardList : mode === 'tasker' ? Briefcase : Building2;

  const headingText = isDeactivated
    ? 'Reactivate your Task Me account'
    : needsEmailVerification
    ? 'Verify your email address'
    : needsOnboarding
    ? `Complete your ${meta.label} profile`
    : screen === 'welcome'
    ? 'Get Things Done. Get Paid.'
    : screen === 'role_select'
    ? 'Choose your account type'
    : screen === 'register'
    ? `Create your ${meta.label} account`
    : screen === 'forgot_password'
    ? 'Reset your password'
    : 'Sign in to Task Me';

  return (
    <div className="min-h-[calc(100vh-68px)] bg-slate-50 border-t border-slate-200">
      <div className="max-w-[1120px] mx-auto px-4 sm:px-5 py-6 sm:py-12 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={onExitAuth}
            className="inline-flex items-center gap-2 min-h-[40px] text-xs font-semibold text-slate-600 hover:text-slate-950 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Marketplace
          </button>

          {onNavigateAdmin && (
            <button
              type="button"
              onClick={onNavigateAdmin}
              className="min-h-[40px] text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Platform Admin Login →
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left Context Column (Rendered below form on mobile) */}
          <aside
            className={`order-2 lg:order-1 lg:col-span-5 rounded-2xl border p-5 sm:p-8 space-y-6 ${
              isDarkPanel
                ? 'bg-slate-950 text-white border-slate-800'
                : 'bg-white text-slate-950 border-slate-200'
            }`}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                  isDarkPanel
                    ? 'bg-white/10 text-blue-400 border border-white/15'
                    : 'bg-blue-600 text-white'
                }`}
              >
                <HeaderIcon className="w-5 h-5" />
              </div>
              <div>
                <p
                  className={`text-xs font-semibold ${
                    isDarkPanel ? 'text-blue-300' : 'text-blue-700'
                  }`}
                >
                  {meta.portalTag}
                </p>
                <h1
                  id="role-auth-heading"
                  className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-1 text-balance"
                >
                  {headingText}
                </h1>
              </div>
            </div>

            <p
              className={`text-sm leading-relaxed ${
                isDarkPanel ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {meta.subtitle} Sign in once to move seamlessly between your Customer, Tasker, and
              Business workspaces on dedicated role pages.
            </p>

            <ul
              className={`space-y-3 pt-4 border-t text-xs ${
                isDarkPanel ? 'border-slate-800 text-slate-200' : 'border-slate-200 text-slate-700'
              }`}
            >
              {meta.highlights.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      isDarkPanel ? 'text-emerald-400' : 'text-blue-600'
                    }`}
                  />
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ul>

            <div
              className={`pt-4 border-t text-xs space-y-2 ${
                isDarkPanel ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'
              }`}
            >
              <div className="font-semibold">Role Portals</div>
              <div className="flex flex-wrap gap-2">
                {(['poster', 'tasker', 'business'] as UserRole[]).map((roleKey) => (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => onSwitchMode(roleKey)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      mode === roleKey
                        ? isDarkPanel
                          ? 'bg-white text-slate-950'
                          : 'bg-slate-950 text-white'
                        : isDarkPanel
                        ? 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {ROLE_META[roleKey].label}
                  </button>
                ))}
              </div>
            </div>
          </aside>

          {/* Right Form / Onboarding Surface */}
          <section className="order-1 lg:order-2 lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 sm:p-8 space-y-5">
            {authError && (
              <div className="border border-red-200 bg-red-50 text-red-800 text-xs rounded-lg px-3.5 py-2.5 leading-relaxed">
                {authError}
              </div>
            )}
            {authNotice && (
              <div className="border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium rounded-lg px-3.5 py-2.5 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{authNotice}</span>
              </div>
            )}

            {/* Screen 0: Reactivate Deactivated Account */}
            {isDeactivated && (
              <div className="space-y-4">
                <h2 className="text-lg font-extrabold text-slate-950">
                  Reactivate Your Account
                </h2>
                <p className="text-sm text-slate-700 leading-relaxed">
                  Your Task Me account (<span className="font-semibold">{firebaseUser?.email}</span>)
                  is currently deactivated. Reactivate it to resume posting tasks, bidding, and
                  accessing escrow history.
                </p>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleReactivateAccount()}
                    className="flex-1 py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {isBusy ? 'Reactivating...' : 'Reactivate My Account'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSwitchAccount()}
                    className="py-2.5 px-4 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            )}

            {/* Screen 4: Email Verification Screen */}
            {!isDeactivated && needsEmailVerification && (
              <div className="space-y-4">
                <div className="border border-blue-200 bg-blue-50/70 rounded-xl p-4 flex items-start gap-3">
                  <MailCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-slate-950">
                      Check your inbox for a verification link
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      We sent a verification email to{' '}
                      <span className="font-semibold text-slate-950">{firebaseUser?.email}</span>.
                      Task Me requires verified email ownership before creating a profile, bidding,
                      or funding escrow.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleCheckVerified()}
                    className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} />
                    {isBusy ? 'Checking Verification...' : "I've Verified — Continue"}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleResendVerification()}
                    className="w-full py-2.5 px-4 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    Resend Verification Email
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSwitchAccount()}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-900 py-1 cursor-pointer"
                  >
                    Use a different email or Google account
                  </button>
                </div>
              </div>
            )}

            {/* Unauthenticated Screens (1-3) */}
            {!firebaseUser && (
              <>
                {screen === 'welcome' && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-950">
                        Welcome to Task Me
                      </h2>
                      <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                        Choose your account type below, then sign in with Google or email to enter
                        your dedicated workspace page.
                      </p>
                    </div>

                    <div>
                      <span className="block text-xs font-semibold text-slate-700 mb-2">
                        Selected account type
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {(['poster', 'tasker', 'business'] as UserRole[]).map((roleKey) => {
                          const active = mode === roleKey;
                          return (
                            <button
                              key={roleKey}
                              type="button"
                              onClick={() => onSwitchMode(roleKey)}
                              className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                                active
                                  ? 'border-blue-600 bg-blue-50 text-slate-950'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                              }`}
                            >
                              <div className="text-xs font-bold">{ROLE_META[roleKey].shortTitle}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {roleKey === 'poster'
                                  ? 'Hire Taskers'
                                  : roleKey === 'tasker'
                                  ? 'Earn money'
                                  : 'Manage crews'}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleGoogleSignIn()}
                        disabled={isBusy}
                        className="w-full py-3 px-4 text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        {isBusy ? 'Connecting to Google...' : `Continue with Google as ${meta.label}`}
                      </button>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthError(null);
                            setScreen('login');
                          }}
                          className="min-h-[44px] py-2.5 px-4 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                        >
                          Sign In with Email
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthError(null);
                            setScreen('role_select');
                          }}
                          className="min-h-[44px] py-2.5 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                        >
                          Create Account
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {screen === 'role_select' && (
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-950">
                        Choose Your Account Type
                      </h2>
                      <p className="text-xs text-slate-600 mt-1">
                        Pick how you want to use Task Me first. You can add other role profiles
                        anytime from your profile pages. Admin access is invitation-only.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      {(['poster', 'tasker', 'business'] as UserRole[]).map((roleKey) => {
                        const active = mode === roleKey;
                        const Icon =
                          roleKey === 'poster'
                            ? ClipboardList
                            : roleKey === 'tasker'
                            ? Briefcase
                            : Building2;
                        return (
                          <button
                            key={roleKey}
                            type="button"
                            onClick={() => onSwitchMode(roleKey)}
                            className={`w-full p-4 rounded-xl border text-left transition-colors flex items-start gap-3.5 cursor-pointer ${
                              active
                                ? 'border-blue-600 bg-blue-50/70'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                active
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-bold text-slate-950">
                                  {ROLE_META[roleKey].label}
                                </span>
                                {active && (
                                  <span className="text-[11px] font-semibold text-blue-700">
                                    Selected
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-600 mt-0.5">
                                {ROLE_META[roleKey].subtitle}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-col gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError(null);
                          setScreen('register');
                        }}
                        className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" />
                        Continue as {meta.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleGoogleSignIn()}
                        disabled={isBusy}
                        className="w-full py-2.5 px-4 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-60"
                      >
                        Continue with Google as {meta.label}
                      </button>
                      <div className="flex items-center justify-between text-xs pt-1">
                        <button
                          type="button"
                          onClick={() => setScreen('welcome')}
                          className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          Back
                        </button>
                        <button
                          type="button"
                          onClick={() => setScreen('login')}
                          className="font-semibold text-blue-600 hover:underline cursor-pointer"
                        >
                          Already have an account? Sign In
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {screen === 'login' && (
                  <form onSubmit={handleEmailSignIn} className="space-y-4">
                    <h2 className="text-lg font-extrabold text-slate-950">Sign In with Email</h2>
                    <div>
                      <label htmlFor="auth-login-email" className="block text-xs font-semibold text-slate-700 mb-1">
                        Email address
                      </label>
                      <input
                        id="auth-login-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="auth-login-password" className="text-xs font-semibold text-slate-700">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setResetEmail(loginEmail);
                            setAuthError(null);
                            setAuthNotice(null);
                            setScreen('forgot_password');
                          }}
                          className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      </div>
                      <input
                        id="auth-login-password"
                        type="password"
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="accent-blue-600 w-4 h-4"
                      />
                      <span>Remember me on this device</span>
                    </label>

                    <button
                      type="submit"
                      disabled={isBusy}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {isBusy ? 'Signing In...' : 'Sign In'}
                    </button>

                    <div className="relative flex py-1 items-center">
                      <div className="flex-grow border-t border-slate-200" />
                      <span className="shrink mx-3 text-[11px] font-semibold text-slate-400">
                        OR
                      </span>
                      <div className="flex-grow border-t border-slate-200" />
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleGoogleSignIn()}
                      disabled={isBusy}
                      className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Continue with Google
                    </button>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={() => setScreen('welcome')}
                        className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError(null);
                          setScreen('role_select');
                        }}
                        className="font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        Create Account
                      </button>
                    </div>
                  </form>
                )}

                {screen === 'register' && (
                  <form onSubmit={handleEmailRegister} className="space-y-3.5">
                    <div className="flex items-center justify-between text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                      <span>
                        Registering as <strong className="text-slate-950">{meta.label}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setScreen('role_select')}
                        className="font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        Change role
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="auth-reg-first" className="block text-xs font-semibold text-slate-700 mb-1">
                          First name
                        </label>
                        <input
                          id="auth-reg-first"
                          type="text"
                          required
                          value={regFirstName}
                          onChange={(e) => setRegFirstName(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label htmlFor="auth-reg-last" className="block text-xs font-semibold text-slate-700 mb-1">
                          Last name
                        </label>
                        <input
                          id="auth-reg-last"
                          type="text"
                          required
                          value={regLastName}
                          onChange={(e) => setRegLastName(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="auth-reg-email" className="block text-xs font-semibold text-slate-700 mb-1">
                          Email address
                        </label>
                        <input
                          id="auth-reg-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label htmlFor="auth-reg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                          Mobile number
                        </label>
                        <input
                          id="auth-reg-phone"
                          type="tel"
                          value={regPhone}
                          onChange={(e) => setRegPhone(e.target.value)}
                          placeholder="(404) 555-0142"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="auth-reg-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                          Password
                        </label>
                        <input
                          id="auth-reg-pass"
                          type="password"
                          required
                          minLength={6}
                          autoComplete="new-password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label htmlFor="auth-reg-confirm" className="block text-xs font-semibold text-slate-700 mb-1">
                          Confirm password
                        </label>
                        <input
                          id="auth-reg-confirm"
                          type="password"
                          required
                          minLength={6}
                          autoComplete="new-password"
                          value={regConfirmPassword}
                          onChange={(e) => setRegConfirmPassword(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer pt-0.5">
                      <input
                        type="checkbox"
                        checked={regAcceptedTerms}
                        onChange={(e) => setRegAcceptedTerms(e.target.checked)}
                        className="mt-0.5 accent-blue-600 w-4 h-4 shrink-0"
                      />
                      <span>
                        I agree to the Task Me Terms of Service, Escrow Rules, and Privacy Policy.
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={isBusy}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {isBusy ? 'Creating Account...' : 'Create Account'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleGoogleSignIn()}
                      disabled={isBusy}
                      className="w-full py-2.5 px-4 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Sign up faster with Google
                    </button>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={() => setScreen('role_select')}
                        className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={() => setScreen('login')}
                        className="font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        Already have an account? Sign In
                      </button>
                    </div>
                  </form>
                )}

                {screen === 'forgot_password' && (
                  <form onSubmit={handleForgotPassword} className="space-y-4">
                    <div className="flex items-start gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                      <KeyRound className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Enter the email address linked to your Task Me account and we&apos;ll send
                        a password reset link.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="auth-reset-email" className="block text-xs font-semibold text-slate-700 mb-1">
                        Account email address
                      </label>
                      <input
                        id="auth-reset-email"
                        type="email"
                        required
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {isBusy ? 'Sending Reset Link...' : 'Send Password Reset Email'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setAuthNotice(null);
                        setScreen('login');
                      }}
                      className="w-full py-2 text-xs font-semibold text-slate-600 hover:text-slate-950 cursor-pointer"
                    >
                      Back to Sign In
                    </button>
                  </form>
                )}
              </>
            )}

            {/* Screen 5A: Customer Onboarding */}
            {needsOnboarding && mode === 'poster' && (
              <form onSubmit={handleCreatePosterProfile} className="space-y-4">
                <p className="text-xs text-slate-600">
                  Signed in as{' '}
                  <span className="font-semibold text-slate-900">{firebaseUser?.email}</span>. Save
                  your Customer profile to publish tasks and hire Taskers.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="onboard-poster-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Full Name
                    </label>
                    <input
                      id="onboard-poster-name"
                      type="text"
                      required
                      value={posterName}
                      onChange={(e) => setPosterName(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="onboard-poster-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                      Phone Number (Optional)
                    </label>
                    <input
                      id="onboard-poster-phone"
                      type="tel"
                      value={posterPhone}
                      onChange={(e) => setPosterPhone(e.target.value)}
                      placeholder="(404) 555-0190"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="onboard-poster-area" className="block text-xs font-semibold text-slate-700 mb-1">
                    Home City / Neighborhood
                  </label>
                  <select
                    id="onboard-poster-area"
                    required
                    value={posterNeighborhood}
                    onChange={(e) => setPosterNeighborhood(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {!METRO_PRESETS.some((metro) => metro.label === userLocation.label) && (
                      <option value={userLocation.label}>{userLocation.label}</option>
                    )}
                    {METRO_PRESETS.map((metro) => (
                      <option key={metro.label} value={metro.label}>
                        {metro.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="onboard-poster-bio" className="block text-xs font-semibold text-slate-700 mb-1">
                    Preferences &amp; Household Notes (Optional)
                  </label>
                  <textarea
                    id="onboard-poster-bio"
                    rows={2}
                    value={posterBio}
                    onChange={(e) => setPosterBio(e.target.value)}
                    placeholder="Share parking instructions, gate codes, or communication preferences..."
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isBusy ? 'Saving Customer Profile...' : 'Save Customer Profile & Continue'}
                </button>
              </form>
            )}

            {/* Screen 5B: Tasker Onboarding */}
            {needsOnboarding && mode === 'tasker' && (
              <form onSubmit={handleCreateTaskerProfile} className="space-y-4">
                <p className="text-xs text-slate-600">
                  Signed in as{' '}
                  <span className="font-semibold text-slate-900">{firebaseUser?.email}</span>. Set
                  up your public Tasker profile to bid on nearby jobs.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="onboard-tasker-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Full / Display Name
                    </label>
                    <input
                      id="onboard-tasker-name"
                      type="text"
                      required
                      value={taskerName}
                      onChange={(e) => setTaskerName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="onboard-tasker-rate" className="block text-xs font-semibold text-slate-700 mb-1">
                      Hourly Rate ($ USD)
                    </label>
                    <input
                      id="onboard-tasker-rate"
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="onboard-tasker-area" className="block text-xs font-semibold text-slate-700 mb-1">
                      Service Area / City
                    </label>
                    <select
                      id="onboard-tasker-area"
                      required
                      value={taskerNeighborhood}
                      onChange={(e) => setTaskerNeighborhood(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {!METRO_PRESETS.some((metro) => metro.label === userLocation.label) && (
                        <option value={userLocation.label}>{userLocation.label}</option>
                      )}
                      {METRO_PRESETS.map((metro) => (
                        <option key={metro.label} value={metro.label}>
                          {metro.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="onboard-tasker-availability" className="block text-xs font-semibold text-slate-700 mb-1">
                      Availability
                    </label>
                    <select
                      id="onboard-tasker-availability"
                      value={taskerAvailability}
                      onChange={(e) => setTaskerAvailability(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {AVAILABILITY_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="onboard-tasker-headline" className="block text-xs font-semibold text-slate-700 mb-1">
                    Specialty Headline
                  </label>
                  <input
                    id="onboard-tasker-headline"
                    type="text"
                    required
                    value={taskerHeadline}
                    onChange={(e) => setTaskerHeadline(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Service Categories &amp; Skills ({taskerSkills.length}/10)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {DEFAULT_SKILL_PRESETS.map((skill) => {
                      const active = taskerSkills.includes(skill);
                      return (
                        <button
                          key={skill}
                          type="button"
                          onClick={() => toggleSkill(skill)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'bg-slate-950 text-white border-slate-950'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                          }`}
                        >
                          {skill}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label htmlFor="onboard-tasker-bio" className="block text-xs font-semibold text-slate-700 mb-1">
                    Experience &amp; Tools Bio
                  </label>
                  <textarea
                    id="onboard-tasker-bio"
                    rows={2}
                    value={taskerBio}
                    onChange={(e) => setTaskerBio(e.target.value)}
                    placeholder="Share your tools, vehicle, or years of experience..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <label className="flex items-center justify-between border border-slate-200 rounded-lg px-3 py-2.5 min-h-[44px] text-xs font-semibold text-slate-700 cursor-pointer">
                    <span>Identity Verified</span>
                    <input
                      type="checkbox"
                      checked={idVerified}
                      onChange={(e) => setIdVerified(e.target.checked)}
                      className="accent-blue-600 w-4 h-4"
                    />
                  </label>
                  <label className="flex items-center justify-between border border-slate-200 rounded-lg px-3 py-2.5 min-h-[44px] text-xs font-semibold text-slate-700 cursor-pointer">
                    <span>Liability Insured</span>
                    <input
                      type="checkbox"
                      checked={insured}
                      onChange={(e) => setInsured(e.target.checked)}
                      className="accent-blue-600 w-4 h-4"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isBusy ? 'Creating Tasker Profile...' : 'Save Tasker Profile & Start'}
                </button>
              </form>
            )}

            {/* Screen 5C: Business Onboarding */}
            {needsOnboarding && mode === 'business' && (
              <form onSubmit={handleCreateBusinessProfile} className="space-y-4">
                <p className="text-xs text-slate-600">
                  Signed in as{' '}
                  <span className="font-semibold text-slate-900">{firebaseUser?.email}</span>. Set
                  up your Business Client profile to post projects and manage contractors.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="onboard-biz-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Business Name
                    </label>
                    <input
                      id="onboard-biz-name"
                      type="text"
                      required
                      value={bizCompanyName}
                      onChange={(e) => setBizCompanyName(e.target.value)}
                      placeholder="e.g. Peachtree Property Group"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="onboard-biz-contact" className="block text-xs font-semibold text-slate-700 mb-1">
                      Contact Person
                    </label>
                    <input
                      id="onboard-biz-contact"
                      type="text"
                      required
                      value={bizContactName}
                      onChange={(e) => setBizContactName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="onboard-biz-address" className="block text-xs font-semibold text-slate-700 mb-1">
                      Business Address / City
                    </label>
                    <input
                      id="onboard-biz-address"
                      type="text"
                      required
                      value={bizAddress}
                      onChange={(e) => setBizAddress(e.target.value)}
                      placeholder="1200 Peachtree St, Atlanta, GA"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="onboard-biz-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                      Business Phone (Optional)
                    </label>
                    <input
                      id="onboard-biz-phone"
                      type="tel"
                      value={bizPhone}
                      onChange={(e) => setBizPhone(e.target.value)}
                      placeholder="(404) 555-0188"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="onboard-biz-info" className="block text-xs font-semibold text-slate-700 mb-1">
                    Company Info
                  </label>
                  <textarea
                    id="onboard-biz-info"
                    rows={2}
                    value={bizInfo}
                    onChange={(e) => setBizInfo(e.target.value)}
                    placeholder="Describe your facilities, turnover schedules, or recurring contractor needs..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="onboard-biz-req" className="block text-xs font-semibold text-slate-700 mb-1">
                    Contractor Requirements
                  </label>
                  <input
                    id="onboard-biz-req"
                    type="text"
                    value={bizRequirements}
                    onChange={(e) => setBizRequirements(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isBusy ? 'Saving Business Profile...' : 'Save Business Profile & Continue'}
                </button>
              </form>
            )}

            {needsOnboarding && (
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>Want a different account type?</span>
                <div className="flex items-center gap-3">
                  {(['poster', 'tasker', 'business'] as UserRole[])
                    .filter((r) => r !== mode)
                    .map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => onSwitchMode(r)}
                        className="font-semibold text-blue-600 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        {ROLE_META[r].label} →
                      </button>
                    ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
