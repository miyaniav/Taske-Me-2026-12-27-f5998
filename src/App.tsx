import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  Armchair,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  Columns2,
  Frame,
  List,
  Lock,
  Map as MapIcon,
  MessageSquare,
  Package,
  Paintbrush,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Trees,
  Truck,
  Wrench,
} from 'lucide-react';
import { auth } from './lib/firebase';
import {
  DEFAULT_TASKS_PAGE_SIZE,
  acceptCloudOfferIntoEscrow,
  checkIsAdmin,
  createCloudTask,
  fetchBusinessProfile,
  fetchPosterProfile,
  fetchTaskerProfile,
  fetchUserSettings,
  markCloudTaskComplete,
  sendCloudMessage,
  submitCloudOffer,
  subscribeToMyAssignedTasks,
  subscribeToMyPostedTasks,
  subscribeToOpenCloudTasks,
} from './services/taskMeCloud';
import { syncConnectAccountStatus } from './services/stripeFunctions';
import Navbar from './components/Navbar';
import TaskMap from './components/TaskMap';
import TaskDetailModal from './components/TaskDetailModal';
import PostTaskModal from './components/PostTaskModal';
import RoleAuthPage, { type AuthScreenStep } from './components/RoleAuthPage';
import ProfileWorkspacePage from './components/ProfileWorkspacePage';
import PublicTaskerPage from './components/PublicTaskerPage';
import EscrowProgressBar from './components/EscrowProgressBar';
import {
  getAuthPath,
  getMarketplaceTaskPath,
  getProfilePath,
  getPublicTaskerPath,
  parseAppRoute,
  type AppRoute,
  type ProfileRouteTab,
  type TaskerRouteSubTab,
} from './lib/routes';
import {
  CATEGORIES,
  DIRECTORY,
  INITIAL_TASKS,
  METRO_PRESETS,
  TASKERS,
  calculateDistanceMiles,
} from './data/marketplaceData';
import type {
  BusinessProfile,
  CategoryInfo,
  ChatSender,
  EscrowStatus,
  PosterProfile,
  TaskItem,
  TaskOffer,
  TaskerProfileCloud,
  UserLocation,
  UserRole,
  UserSettings,
} from './types/marketplace';

const SAMPLE_STORAGE_KEY = 'taskme_sample_tasks_v1';

const CATEGORY_ICONS: Record<CategoryInfo['iconKey'], typeof Truck> = {
  truck: Truck,
  sparkles: Sparkles,
  armchair: Armchair,
  package: Package,
  trees: Trees,
  paintbrush: Paintbrush,
  wrench: Wrench,
  briefcase: Briefcase,
  palette: Paintbrush,
  frame: Frame,
};

export default function App() {
  // Firebase Auth & Role Profiles
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [posterProfile, setPosterProfile] = useState<PosterProfile | null>(null);
  const [taskerProfile, setTaskerProfile] = useState<TaskerProfileCloud | null>(null);
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [activeRole, setActiveRole] = useState<UserRole>('poster');
  const [workspaceFilter, setWorkspaceFilter] = useState<'all' | 'mine'>('all');

  // Client-side Route & Navigation State
  const [route, setRoute] = useState<AppRoute>(() =>
    parseAppRoute(window.location.pathname, window.location.search)
  );
  const [authInitialStep, setAuthInitialStep] = useState<AuthScreenStep>('welcome');
  const [pendingPostIntent, setPendingPostIntent] = useState<{
    category: string;
    title: string;
  } | null>(null);
  const [pendingTaskerReturnTaskId, setPendingTaskerReturnTaskId] = useState<string | null>(null);
  const [pendingProfileReturnPath, setPendingProfileReturnPath] = useState<string | null>(null);
  const [publicTaskerReturnTaskId, setPublicTaskerReturnTaskId] = useState<string | null>(null);

  // Sample & Cloud Tasks
  const [sampleTasks, setSampleTasks] = useState<TaskItem[]>(() => {
    try {
      const saved = localStorage.getItem(SAMPLE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Fallback to seed tasks
    }
    return INITIAL_TASKS;
  });
  const [openCloudTasks, setOpenCloudTasks] = useState<TaskItem[]>([]);
  const [postedCloudTasks, setPostedCloudTasks] = useState<TaskItem[]>([]);
  const [assignedCloudTasks, setAssignedCloudTasks] = useState<TaskItem[]>([]);
  const [openTasksLimit, setOpenTasksLimit] = useState(DEFAULT_TASKS_PAGE_SIZE);
  const [hasMoreOpenTasks, setHasMoreOpenTasks] = useState(false);

  // Map & Filter State
  const [userLocation, setUserLocation] = useState<UserLocation>(METRO_PRESETS[0]);
  const [radiusMiles, setRadiusMiles] = useState<number>(15);
  const [isLocating, setIsLocating] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [escrowFilter, setEscrowFilter] = useState<'All' | EscrowStatus>('All');
  const [viewMode, setViewMode] = useState<'split' | 'list' | 'map'>('split');

  // Active Task Selection & Composer Modals
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(INITIAL_TASKS[0].id);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [detailInitialTab, setDetailInitialTab] = useState<'chat' | 'offers'>('chat');

  const [heroPrompt, setHeroPrompt] = useState('');
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [postInitialCat, setPostInitialCat] = useState('Furniture assembly');
  const [postInitialTitle, setPostInitialTitle] = useState('');

  const [activeTaskerIdx, setActiveTaskerIdx] = useState(0);
  const [activeDirTab, setActiveDirTab] = useState<string>(Object.keys(DIRECTORY)[0]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [heroImageError, setHeroImageError] = useState(false);
  const [taskerImageError, setTaskerImageError] = useState<Record<string, boolean>>({});
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const navigate = (
    to: string,
    options?: { replace?: boolean; scrollTop?: boolean }
  ) => {
    const targetUrl = new URL(to, window.location.origin);
    const nextPathAndSearch = `${targetUrl.pathname}${targetUrl.search}`;
    const currentPathAndSearch = `${window.location.pathname}${window.location.search}`;
    if (nextPathAndSearch !== currentPathAndSearch) {
      if (options?.replace) {
        window.history.replaceState({}, '', `${nextPathAndSearch}${targetUrl.hash}`);
      } else {
        window.history.pushState({}, '', `${nextPathAndSearch}${targetUrl.hash}`);
      }
    }
    setRoute(parseAppRoute(targetUrl.pathname, targetUrl.search));
    if (options?.scrollTop !== false) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseAppRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (route.kind === 'marketplace' && route.taskId) {
      setSelectedTaskId(route.taskId);
      setDetailTaskId(route.taskId);
    }
  }, [route]);

  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  // Firebase Auth Subscription
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setPosterProfile(null);
        setTaskerProfile(null);
        setBusinessProfile(null);
        setUserSettings(null);
        setIsAdmin(false);
        setWorkspaceFilter('all');
        setAuthReady(true);
        return;
      }
      try {
        const [pProf, tProf, bProf, settings, adminFlag] = await Promise.all([
          fetchPosterProfile(user.uid),
          fetchTaskerProfile(user.uid, true),
          fetchBusinessProfile(),
          fetchUserSettings(),
          checkIsAdmin(),
        ]);
        setPosterProfile(pProf);
        setTaskerProfile(tProf);
        setBusinessProfile(bProf);
        setUserSettings(settings);
        setIsAdmin(adminFlag);

        if (settings.deactivated) {
          navigate(getAuthPath('poster'), { replace: true });
        } else if (!pProf && tProf) {
          setActiveRole('tasker');
        } else if (!pProf && !tProf && bProf) {
          setActiveRole('business');
        }
      } catch {
        // Handled by handleFirestoreError if fatal
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Protect /profile/* when signed out
  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser && route.kind === 'profile') {
      setPendingProfileReturnPath(getProfilePath(route.tab, route.taskerSubTab));
      setAuthInitialStep('welcome');
      navigate(getAuthPath(route.tab === 'security' ? 'poster' : route.tab), { replace: true });
    }
  }, [authReady, firebaseUser, route]);

  // Handle return/refresh from Stripe-hosted Connect v2 onboarding
  const handledOnboardingRef = useRef(false);
  useEffect(() => {
    if (handledOnboardingRef.current || !authReady || !firebaseUser || !taskerProfile) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const onboardingState = params.get('onboarding');
    if (onboardingState !== 'return' && onboardingState !== 'refresh') {
      return;
    }

    handledOnboardingRef.current = true;
    setActiveRole('tasker');
    navigate(getProfilePath('tasker', 'payout_setup'), { replace: true });

    void (async () => {
      try {
        const res = await syncConnectAccountStatus();
        setTaskerProfile((prev) =>
          prev
            ? {
                ...prev,
                stripeAccountId: res.stripeAccountId || prev.stripeAccountId,
                stripeConnectVersion: 'v2',
                stripeTransfersStatus: res.stripeTransfersStatus,
                stripeRequirementsDue: res.stripeRequirementsDue ?? [],
                payoutsEnabled: res.payoutsEnabled,
              }
            : prev
        );
        if (res.stripeTransfersStatus === 'active') {
          setToastMessage('Stripe Express payouts are now active on your account.');
        } else {
          setToastMessage(
            `Stripe verification status: ${res.stripeTransfersStatus}. Finish any remaining items to activate payouts.`
          );
        }
      } catch (err) {
        setToastMessage(
          err instanceof Error
            ? err.message
            : 'Returned from Stripe. Use Check Status in your Tasker Profile to refresh readiness.'
        );
      }
    })();
  }, [authReady, firebaseUser, taskerProfile]);

  // Scoped, bounded Firestore listeners gated on auth; decoupled from userLocation to prevent re-reads
  const currentUid = firebaseUser?.uid ?? null;
  useEffect(() => {
    if (!authReady || !currentUid) {
      setOpenCloudTasks([]);
      setPostedCloudTasks([]);
      setAssignedCloudTasks([]);
      setHasMoreOpenTasks(false);
      return;
    }

    const unsubOpen = subscribeToOpenCloudTasks(
      (tasks, hasMore) => {
        setOpenCloudTasks(tasks);
        setHasMoreOpenTasks(hasMore);
      },
      () => {
        // Keep sample tasks available if cloud read fails
      },
      openTasksLimit
    );
    const unsubPosted = subscribeToMyPostedTasks(
      currentUid,
      setPostedCloudTasks,
      () => {}
    );
    const unsubAssigned = subscribeToMyAssignedTasks(
      currentUid,
      setAssignedCloudTasks,
      () => {}
    );

    return () => {
      unsubOpen();
      unsubPosted();
      unsubAssigned();
    };
  }, [authReady, currentUid, openTasksLimit]);

  // Auto-complete login/onboarding routing once verified, active, and matching role profile exists
  useEffect(() => {
    if (route.kind !== 'auth' || !firebaseUser) return;
    if (!firebaseUser.emailVerified || userSettings?.deactivated) return;

    if (route.role === 'poster' && posterProfile) {
      setActiveRole('poster');
      if (pendingPostIntent) {
        setPostInitialCat(pendingPostIntent.category);
        setPostInitialTitle(pendingPostIntent.title);
        setPendingPostIntent(null);
        navigate('/', { replace: true });
        setPostModalOpen(true);
      } else if (pendingProfileReturnPath) {
        const dest = pendingProfileReturnPath;
        setPendingProfileReturnPath(null);
        navigate(dest, { replace: true });
      } else {
        navigate(getProfilePath('poster'), { replace: true });
      }
      showToast(`Signed in as Customer (${posterProfile.displayName}).`);
    } else if (route.role === 'tasker' && taskerProfile) {
      setActiveRole('tasker');
      if (pendingTaskerReturnTaskId) {
        const returnId = pendingTaskerReturnTaskId;
        setPendingTaskerReturnTaskId(null);
        setDetailInitialTab('offers');
        navigate(getMarketplaceTaskPath(returnId), { replace: true });
      } else if (pendingProfileReturnPath) {
        const dest = pendingProfileReturnPath;
        setPendingProfileReturnPath(null);
        navigate(dest, { replace: true });
      } else {
        navigate(getProfilePath('tasker'), { replace: true });
      }
      showToast(`Signed in as Tasker (${taskerProfile.displayName}).`);
    } else if (route.role === 'business' && businessProfile) {
      setActiveRole('business');
      if (pendingPostIntent) {
        setPostInitialCat(pendingPostIntent.category);
        setPostInitialTitle(pendingPostIntent.title);
        setPendingPostIntent(null);
        navigate('/', { replace: true });
        setPostModalOpen(true);
      } else if (pendingProfileReturnPath) {
        const dest = pendingProfileReturnPath;
        setPendingProfileReturnPath(null);
        navigate(dest, { replace: true });
      } else {
        navigate(getProfilePath('business'), { replace: true });
      }
      showToast(`Signed in as Business (${businessProfile.companyName}).`);
    }
  }, [
    route,
    firebaseUser,
    posterProfile,
    taskerProfile,
    businessProfile,
    userSettings?.deactivated,
    pendingPostIntent,
    pendingTaskerReturnTaskId,
    pendingProfileReturnPath,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(SAMPLE_STORAGE_KEY, JSON.stringify(sampleTasks));
    } catch {
      // Ignore quota issues
    }
  }, [sampleTasks]);

  const showToast = (msg: string) => setToastMessage(msg);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 3600);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const cloudTasks = useMemo(() => {
    const byId = new Map<string, TaskItem>();
    for (const task of [...postedCloudTasks, ...assignedCloudTasks, ...openCloudTasks]) {
      if (!byId.has(task.id)) {
        byId.set(task.id, {
          ...task,
          lat: userLocation.lat + task.offsetLat,
          lng: userLocation.lng + task.offsetLng,
        });
      }
    }
    return Array.from(byId.values());
  }, [openCloudTasks, postedCloudTasks, assignedCloudTasks, userLocation.lat, userLocation.lng]);

  const allTasks = useMemo(() => [...cloudTasks, ...sampleTasks], [cloudTasks, sampleTasks]);

  const handleChangeUserLocation = (nextLoc: UserLocation) => {
    setUserLocation(nextLoc);
    setSampleTasks((prev) =>
      prev.map((task) => ({
        ...task,
        lat: nextLoc.lat + task.offsetLat,
        lng: nextLoc.lng + task.offsetLng,
      }))
    );
    showToast(`Map centered near ${nextLoc.label}`);
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      showToast('Browser geolocation is unavailable. Select a metro area from the menu.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLoc: UserLocation = {
          label: 'Your GPS Location',
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          isLiveGps: true,
        };
        setIsLocating(false);
        handleChangeUserLocation(nextLoc);
      },
      () => {
        setIsLocating(false);
        showToast('Location access declined. Showing tasks around Austin, TX.');
      },
      { enableHighAccuracy: false, timeout: 6000 }
    );
  };

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTasks.filter((task) => {
      if (workspaceFilter === 'mine' && firebaseUser) {
        const isMine =
          activeRole === 'tasker'
            ? task.assignedTaskerUid === firebaseUser.uid ||
              task.offers.some((o) => o.taskerUid === firebaseUser.uid)
            : task.posterUid === firebaseUser.uid;
        if (!isMine) return false;
      }
      const matchesCat = categoryFilter === 'All' || task.category === categoryFilter;
      const matchesEscrow = escrowFilter === 'All' || task.escrowStatus === escrowFilter;
      const matchesSearch =
        !q ||
        task.title.toLowerCase().includes(q) ||
        task.location.toLowerCase().includes(q) ||
        task.desc.toLowerCase().includes(q);
      const dist = calculateDistanceMiles(
        userLocation.lat,
        userLocation.lng,
        task.lat,
        task.lng
      );
      return matchesCat && matchesEscrow && matchesSearch && dist <= radiusMiles;
    });
  }, [
    allTasks,
    workspaceFilter,
    firebaseUser,
    activeRole,
    categoryFilter,
    escrowFilter,
    searchQuery,
    userLocation,
    radiusMiles,
  ]);

  const activeDetailTask = useMemo(
    () => allTasks.find((t) => t.id === detailTaskId) ?? null,
    [allTasks, detailTaskId]
  );

  // Role-gated entry points
  const handlePostTaskEntry = (category = 'Furniture assembly', prefillTitle = '') => {
    const hasClientProfile = Boolean(posterProfile || businessProfile);
    if (!firebaseUser || !firebaseUser.emailVerified || userSettings?.deactivated || !hasClientProfile) {
      setPendingPostIntent({ category, title: prefillTitle });
      setAuthInitialStep('welcome');
      navigate(getAuthPath(activeRole === 'business' ? 'business' : 'poster'));
      return;
    }
    setActiveRole(businessProfile && !posterProfile ? 'business' : activeRole === 'business' ? 'business' : 'poster');
    if (route.kind !== 'marketplace') {
      navigate('/', { scrollTop: false });
    }
    setPostInitialCat(category);
    setPostInitialTitle(prefillTitle);
    setPostModalOpen(true);
  };

  const handleEarnMoneyEntry = (returnTaskId?: string) => {
    if (!firebaseUser || !firebaseUser.emailVerified || userSettings?.deactivated || !taskerProfile) {
      setPendingTaskerReturnTaskId(returnTaskId ?? null);
      setAuthInitialStep('welcome');
      navigate(getAuthPath('tasker'));
      return;
    }
    setActiveRole('tasker');
    if (returnTaskId) {
      setDetailInitialTab('offers');
      navigate(getMarketplaceTaskPath(returnTaskId), { scrollTop: false });
    } else {
      navigate(getProfilePath('tasker'));
    }
  };

  const openTaskDetail = (taskId: string, tab: 'chat' | 'offers' = 'chat') => {
    setSelectedTaskId(taskId);
    setDetailInitialTab(tab);
    setDetailTaskId(taskId);
    if (route.kind !== 'marketplace') {
      navigate(getMarketplaceTaskPath(taskId), { scrollTop: false });
    }
  };

  const openAuthPage = (role: UserRole, step: AuthScreenStep = 'welcome') => {
    setAuthInitialStep(step);
    navigate(getAuthPath(role));
  };

  const openProfilePage = (tab: ProfileRouteTab, subTab: TaskerRouteSubTab = 'profile') => {
    if (tab !== 'security') {
      setActiveRole(tab);
    }
    navigate(getProfilePath(tab, subTab));
  };

  const openPublicTaskerPage = (
    lookup: { uid?: string; name: string },
    fromTaskId?: string | null
  ) => {
    setPublicTaskerReturnTaskId(fromTaskId ?? null);
    setDetailTaskId(null);
    navigate(getPublicTaskerPath(lookup.uid, lookup.name));
  };

  const navigateToSection = (sectionId: 'marketplace' | 'task-map') => {
    if (sectionId === 'task-map' && viewMode === 'list') {
      setViewMode('split');
    }
    if (route.kind !== 'marketplace') {
      navigate('/', { scrollTop: false });
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleCreateTask = async (payload: {
    title: string;
    category: string;
    location: string;
    budget: number;
    when: string;
    desc: string;
  }) => {
    const clientName =
      activeRole === 'business' && businessProfile
        ? businessProfile.companyName
        : posterProfile?.displayName || businessProfile?.companyName;
    if (!firebaseUser || !clientName) {
      openAuthPage(activeRole === 'business' ? 'business' : 'poster');
      return;
    }

    const offsetLat = (Math.random() - 0.5) * 0.032;
    const offsetLng = (Math.random() - 0.5) * 0.036;

    const newTaskId = await createCloudTask({
      posterUid: firebaseUser.uid,
      posterName: clientName,
      title: payload.title,
      category: payload.category,
      location: payload.location,
      desc: payload.desc,
      when: payload.when,
      budget: payload.budget,
      lat: userLocation.lat + offsetLat,
      lng: userLocation.lng + offsetLng,
      offsetLat,
      offsetLng,
    });

    setSelectedTaskId(newTaskId);
    setCategoryFilter('All');
    setEscrowFilter('All');
    setDetailInitialTab('offers');
    setDetailTaskId(newTaskId);
    showToast('Task published to Task Me Cloud with Pending Escrow status.');
  };

  const handleSendMessage = async (
    task: TaskItem,
    sender: ChatSender,
    text: string,
    proposedAmount?: number
  ) => {
    const nowLabel = new Date().toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });

    if (task.isCloud && firebaseUser) {
      const senderName =
        sender === 'customer'
          ? posterProfile?.displayName || firebaseUser.displayName || 'Poster'
          : taskerProfile?.displayName || firebaseUser.displayName || 'Tasker';
      await sendCloudMessage(task.id, {
        authorUid: firebaseUser.uid,
        senderRole: sender,
        senderName,
        text,
        proposedAmount,
      });
      return;
    }

    setSampleTasks((prev) =>
      prev.map((t) => {
        if (t.id !== task.id) return t;
        const taskerLabel = t.assignedTasker || t.offers[0]?.taskerName || 'Hassan M.';
        const senderName =
          sender === 'customer'
            ? posterProfile?.displayName || 'You (Requester)'
            : taskerProfile?.displayName || taskerLabel;
        return {
          ...t,
          messages: [
            ...t.messages,
            {
              id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              sender,
              senderName,
              authorUid: sender === 'tasker' ? taskerProfile?.uid : undefined,
              text,
              timestamp: nowLabel,
              proposedAmount,
            },
          ],
        };
      })
    );
  };

  const handleSubmitOffer = async (
    task: TaskItem,
    amount: number,
    message: string
  ) => {
    if (!firebaseUser || !taskerProfile) {
      handleEarnMoneyEntry(task.id);
      return;
    }

    if (task.isCloud) {
      await submitCloudOffer(task.id, {
        taskerUid: firebaseUser.uid,
        taskerName: taskerProfile.displayName,
        taskerRating: taskerProfile.rating,
        completedTasks: taskerProfile.completedTasks,
        amount,
        message,
      });
      showToast(`Offer of $${amount} submitted to cloud.`);
      return;
    }

    const nowLabel = new Date().toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });

    setSampleTasks((prev) =>
      prev.map((t) => {
        if (t.id !== task.id) return t;
        const newOffer: TaskOffer = {
          id: `off-${Date.now()}`,
          taskerUid: taskerProfile.uid,
          taskerName: taskerProfile.displayName,
          taskerRating: taskerProfile.rating,
          completedTasks: taskerProfile.completedTasks,
          amount,
          message,
          createdAt: 'Just now',
        };
        return {
          ...t,
          offersCount: t.offersCount + 1,
          offers: [newOffer, ...t.offers],
          messages: [
            ...t.messages,
            {
              id: `msg-${Date.now()}`,
              sender: 'tasker',
              senderName: taskerProfile.displayName,
              authorUid: taskerProfile.uid,
              text: message,
              timestamp: nowLabel,
              proposedAmount: amount,
            },
          ],
        };
      })
    );
    showToast(`Offer of $${amount} submitted by ${taskerProfile.displayName}.`);
  };

  const handleAcceptOffer = async (task: TaskItem, offer: TaskOffer) => {
    if (task.isCloud) {
      if (!firebaseUser || !posterProfile) {
        openAuthPage('poster');
        return;
      }
      await acceptCloudOfferIntoEscrow(
        task.id,
        firebaseUser.uid,
        posterProfile.displayName,
        offer
      );
      showToast(`$${offer.amount} held in Task Me Escrow for ${offer.taskerName}.`);
      return;
    }

    const nowLabel = new Date().toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });

    setSampleTasks((prev) =>
      prev.map((t) => {
        if (t.id !== task.id) return t;
        return {
          ...t,
          escrowStatus: 'held',
          escrowAmount: offer.amount,
          assignedTasker: offer.taskerName,
          assignedTaskerUid: offer.taskerUid,
          messages: [
            ...t.messages,
            {
              id: `msg-${Date.now()}`,
              sender: 'customer',
              senderName: posterProfile?.displayName || 'You (Requester)',
              text: `Offer accepted! $${offer.amount} is now securely held in Task Me Escrow for ${offer.taskerName}.`,
              timestamp: nowLabel,
              proposedAmount: offer.amount,
            },
          ],
        };
      })
    );
    showToast(`$${offer.amount} held in Task Me Escrow for ${offer.taskerName}.`);
  };

  const handleMarkComplete = async (task: TaskItem) => {
    if (task.isCloud) {
      if (!firebaseUser || !posterProfile) {
        openAuthPage('poster');
        return;
      }
      await markCloudTaskComplete(
        task.id,
        firebaseUser.uid,
        posterProfile.displayName,
        task.escrowAmount
      );
      showToast(
        `$${task.escrowAmount} released from escrow to ${task.assignedTasker || 'Tasker'}.`
      );
      return;
    }

    const nowLabel = new Date().toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });

    setSampleTasks((prev) =>
      prev.map((t) => {
        if (t.id !== task.id) return t;
        return {
          ...t,
          escrowStatus: 'released',
          completedAt: `Released today at ${nowLabel}`,
          messages: [
            ...t.messages,
            {
              id: `msg-${Date.now()}`,
              sender: 'customer',
              senderName: posterProfile?.displayName || 'You (Requester)',
              text: `Marked task as complete! Escrow funds ($${t.escrowAmount}) have been released.`,
              timestamp: nowLabel,
            },
          ],
        };
      })
    );
    showToast(
      `$${task.escrowAmount} released from escrow to ${task.assignedTasker || 'Tasker'}.`
    );
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setPosterProfile(null);
    setTaskerProfile(null);
    setBusinessProfile(null);
    setUserSettings(null);
    setIsAdmin(false);
    if (route.kind === 'profile') {
      navigate('/', { replace: true });
    }
    showToast('Signed out of Task Me.');
  };

  const activeTasker = TASKERS[activeTaskerIdx];
  const isSignedInWithProfile = Boolean(
    firebaseUser &&
      firebaseUser.emailVerified &&
      !userSettings?.deactivated &&
      (posterProfile || taskerProfile || businessProfile)
  );
  const effectivePosterProfile: PosterProfile | null =
    posterProfile ??
    (businessProfile
      ? {
          uid: businessProfile.uid,
          displayName: businessProfile.companyName,
          neighborhood: businessProfile.businessAddress,
          bio: businessProfile.companyInfo,
          phone: businessProfile.phone,
          photoUrl: businessProfile.photoUrl,
          accountStatus: businessProfile.accountStatus,
        }
      : null);

  const navigateToAdmin = () => {
    window.history.pushState({}, '', '/admin');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-950 pb-16 md:pb-0">
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <Navbar
        firebaseUser={firebaseUser}
        posterProfile={posterProfile}
        taskerProfile={taskerProfile}
        businessProfile={businessProfile}
        activeRole={activeRole}
        activeRouteKind={route.kind}
        onNavigateHome={() => navigate('/')}
        onNavigateSection={navigateToSection}
        onPostTaskClick={() => handlePostTaskEntry()}
        onEarnMoneyClick={() => handleEarnMoneyEntry()}
        onSignInClick={() => openAuthPage('poster', 'welcome')}
        onOpenProfileWorkspace={() => openProfilePage(activeRole)}
      />

      {route.kind === 'auth' ? (
        <main className="flex-1">
          <RoleAuthPage
            mode={route.role}
            initialStep={authInitialStep}
            firebaseUser={firebaseUser}
            posterProfile={posterProfile}
            taskerProfile={taskerProfile}
            businessProfile={businessProfile}
            userSettings={userSettings}
            userLocation={userLocation}
            onSwitchMode={(nextMode) => openAuthPage(nextMode, authInitialStep)}
            onExitAuth={() => {
              setPendingPostIntent(null);
              setPendingTaskerReturnTaskId(null);
              setPendingProfileReturnPath(null);
              navigate('/');
            }}
            onPosterReady={(savedPoster) => {
              setPosterProfile(savedPoster);
              setActiveRole('poster');
              if (pendingPostIntent) {
                setPostInitialCat(pendingPostIntent.category);
                setPostInitialTitle(pendingPostIntent.title);
                setPendingPostIntent(null);
                navigate('/', { replace: true });
                setPostModalOpen(true);
              } else {
                navigate(getProfilePath('poster'), { replace: true });
              }
              showToast(`Welcome to Task Me, ${savedPoster.displayName}!`);
            }}
            onTaskerReady={(savedTasker) => {
              setTaskerProfile(savedTasker);
              setActiveRole('tasker');
              if (pendingTaskerReturnTaskId) {
                const returnId = pendingTaskerReturnTaskId;
                setPendingTaskerReturnTaskId(null);
                setDetailInitialTab('offers');
                navigate(getMarketplaceTaskPath(returnId), { replace: true });
              } else {
                navigate(getProfilePath('tasker'), { replace: true });
              }
              showToast(`Tasker profile ready, ${savedTasker.displayName}!`);
            }}
            onBusinessReady={(savedBusiness) => {
              setBusinessProfile(savedBusiness);
              setActiveRole('business');
              if (pendingPostIntent) {
                setPostInitialCat(pendingPostIntent.category);
                setPostInitialTitle(pendingPostIntent.title);
                setPendingPostIntent(null);
                navigate('/', { replace: true });
                setPostModalOpen(true);
              } else {
                navigate(getProfilePath('business'), { replace: true });
              }
              showToast(`Business account ready, ${savedBusiness.companyName}!`);
            }}
            onUserReloaded={(reloadedUser) => setFirebaseUser(reloadedUser)}
            onReactivated={(updatedSettings) => {
              setUserSettings(updatedSettings);
              navigate(getProfilePath(activeRole), { replace: true });
              showToast('Welcome back! Your Task Me account has been reactivated.');
            }}
            onNavigateAdmin={navigateToAdmin}
          />
        </main>
      ) : route.kind === 'profile' ? (
        <main className="flex-1">
          {!authReady || !firebaseUser ? (
            <div className="min-h-[calc(100vh-68px)] bg-slate-50 flex items-center justify-center px-5 py-16 text-sm text-slate-600">
              Loading your account profile...
            </div>
          ) : (
            <ProfileWorkspacePage
              workspaceTab={route.tab}
              taskerSubTab={route.taskerSubTab}
              firebaseUser={firebaseUser}
              posterProfile={posterProfile}
              taskerProfile={taskerProfile}
              businessProfile={businessProfile}
              userSettings={userSettings}
              isAdmin={isAdmin}
              tasks={allTasks}
              onNavigateTab={(tab, subTab = 'profile') => openProfilePage(tab, subTab)}
              onExitProfile={() => navigate('/')}
              onActivateRole={(role) => openAuthPage(role, 'welcome')}
              onUpdatePosterProfile={setPosterProfile}
              onUpdateTaskerProfile={setTaskerProfile}
              onUpdateBusinessProfile={setBusinessProfile}
              onUpdateUserSettings={setUserSettings}
              onInspectTask={(id) => {
                setDetailInitialTab('chat');
                setSelectedTaskId(id);
                setDetailTaskId(id);
                navigate(getMarketplaceTaskPath(id));
              }}
              onOpenAdmin={navigateToAdmin}
              onMarkComplete={(id) => {
                const found = allTasks.find((t) => t.id === id);
                if (found) void handleMarkComplete(found);
              }}
              onSignOut={() => void handleSignOut()}
            />
          )}
        </main>
      ) : route.kind === 'public_tasker' ? (
        <main className="flex-1">
          <PublicTaskerPage
            identifier={route.identifier}
            authReady={authReady}
            isSignedIn={Boolean(firebaseUser)}
            onBack={() => {
              const returnId = publicTaskerReturnTaskId;
              setPublicTaskerReturnTaskId(null);
              if (returnId) {
                setDetailInitialTab('offers');
                setSelectedTaskId(returnId);
                setDetailTaskId(returnId);
                navigate(getMarketplaceTaskPath(returnId));
              } else {
                navigate('/');
              }
            }}
            onExploreTasks={() => {
              setPublicTaskerReturnTaskId(null);
              navigateToSection('task-map');
            }}
            onPostTask={() => {
              setPublicTaskerReturnTaskId(null);
              handlePostTaskEntry();
            }}
            onSignInToViewFull={() => openAuthPage('poster', 'welcome')}
          />
        </main>
      ) : (
        <>
          <main className="flex-1">
        {/* Hero Section */}
        <section className="bg-slate-50 border-b border-slate-200">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-5 py-8 sm:py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
              {/* Left Column */}
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold text-blue-700 mb-2.5 sm:mb-3">
                  Task Me local marketplace · Verified profiles &amp; escrow protection
                </p>
                <h1
                  className="font-extrabold tracking-tight text-slate-950 leading-[1.06] mb-3.5 sm:mb-4 text-balance"
                  style={{ fontSize: 'clamp(2rem, 4vw, 3.75rem)' }}
                >
                  Get anything done near you
                </h1>
                <p className="text-sm sm:text-lg text-slate-600 max-w-xl leading-relaxed mb-6 sm:mb-7">
                  Sign in as a Poster to get help fast, or join as a Tasker to earn money on local
                  jobs mapped around your neighborhood.
                </p>

                {/* Quick Task Composer (Gated to Poster Login) */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handlePostTaskEntry('Furniture assembly', heroPrompt.trim());
                  }}
                  className="bg-white border border-slate-200 rounded-xl p-2 flex flex-col sm:flex-row gap-2 max-w-xl mb-4 sm:mb-5"
                >
                  <input
                    type="text"
                    value={heroPrompt}
                    onChange={(e) => setHeroPrompt(e.target.value)}
                    placeholder="What do you need done? (e.g. Mount 65-inch TV)"
                    aria-label="What do you need done?"
                    className="flex-1 min-h-[44px] sm:min-h-0 px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] sm:min-h-0 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Post a task
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                  <button
                    type="button"
                    onClick={() => handleEarnMoneyEntry()}
                    className="min-h-[40px] sm:min-h-0 inline-flex items-center font-semibold text-slate-950 hover:text-blue-600 underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Earn money as a Tasker
                  </button>
                  <a
                    href="#task-map"
                    className="min-h-[40px] sm:min-h-0 inline-flex items-center font-semibold text-slate-600 hover:text-slate-950 transition-colors whitespace-nowrap"
                  >
                    Explore live task map
                  </a>
                </div>
              </div>

              {/* Right Column */}
              <div className="lg:col-span-6">
                <div className="relative h-56 sm:h-96 lg:h-full lg:min-h-[340px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-200">
                  {!heroImageError ? (
                    <img
                      src="/src/assets/images/hero_tasker_home_1796466551939.jpg"
                      alt="Skilled Tasker assembling an oak bookshelf in a sunlit apartment"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImageError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex items-center justify-center p-8 text-white">
                      <div className="text-center space-y-2">
                        <Wrench className="w-10 h-10 mx-auto text-blue-400" />
                        <p className="font-semibold">Trusted Local Taskers</p>
                      </div>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
                  <div className="absolute bottom-5 left-5 right-5 text-white flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <p className="text-xs text-slate-300 font-medium">
                        Furniture assembly · South Congress · Escrow Released
                      </p>
                      <p className="text-base font-bold mt-0.5">
                        Oak shelving &amp; flatpack installation
                      </p>
                    </div>
                    <span className="font-mono-num text-lg font-extrabold text-white">$145</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Role-Based Dashboard Hub (Customer / Tasker / Business / Admin) */}
        {isSignedInWithProfile && (
          <section className="bg-white border-b border-slate-200">
            <div className="max-w-[1200px] mx-auto px-5 py-6 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-blue-700">
                  <span>
                    {activeRole === 'poster'
                      ? 'Customer Dashboard · Find Taskers & My Jobs'
                      : activeRole === 'tasker'
                      ? 'Tasker Dashboard · Available Jobs & My Earnings'
                      : 'Business Dashboard · Projects & Contractor Management'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500 font-normal">
                    {activeRole === 'poster'
                      ? `${postedCloudTasks.length} posted jobs`
                      : activeRole === 'tasker'
                      ? `${openCloudTasks.length} open cloud jobs · ${assignedCloudTasks.length} assigned`
                      : `${postedCloudTasks.length} company projects`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(['poster', 'tasker', 'business'] as UserRole[]).map((roleKey) => {
                    const hasRoleProfile =
                      roleKey === 'poster'
                        ? Boolean(posterProfile)
                        : roleKey === 'tasker'
                        ? Boolean(taskerProfile)
                        : Boolean(businessProfile);
                    const label =
                      roleKey === 'poster'
                        ? 'Customer'
                        : roleKey === 'tasker'
                        ? 'Tasker'
                        : 'Business';
                    return (
                      <button
                        key={roleKey}
                        type="button"
                        onClick={() => {
                          if (!hasRoleProfile) {
                            openAuthPage(roleKey, 'welcome');
                          } else {
                            setActiveRole(roleKey);
                          }
                        }}
                        className={`px-3 py-1 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                          activeRole === roleKey
                            ? 'bg-slate-950 text-white border-slate-950'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {hasRoleProfile ? label : `+ Activate ${label}`}
                      </button>
                    );
                  })}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={navigateToAdmin}
                      className="px-3 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      Platform Admin →
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
                <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setWorkspaceFilter('all')}
                    className={`px-3 py-2 sm:py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap text-center ${
                      workspaceFilter === 'all'
                        ? 'bg-white text-slate-950 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {activeRole === 'tasker' ? 'Available Jobs' : 'All Nearby'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceFilter('mine')}
                    className={`px-3 py-2 sm:py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap text-center ${
                      workspaceFilter === 'mine'
                        ? 'bg-white text-slate-950 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {activeRole === 'tasker'
                      ? 'My Assigned Jobs'
                      : activeRole === 'business'
                      ? 'My Projects'
                      : 'My Jobs'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    openProfilePage(
                      activeRole,
                      activeRole === 'tasker' ? 'payout_setup' : 'profile'
                    )
                  }
                  className="px-3.5 py-2.5 sm:py-2 min-h-[40px] sm:min-h-0 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap text-center"
                >
                  {activeRole === 'tasker'
                    ? 'Earnings & Stripe Payouts'
                    : activeRole === 'business'
                    ? 'Contractor Settings'
                    : 'Profile & Security'}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Interactive Marketplace + Leaflet Map Section */}
        <section id="marketplace" className="py-12 sm:py-16 border-b border-slate-200">
          <div id="task-map" className="max-w-[1200px] mx-auto px-4 sm:px-5">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end justify-between gap-4 sm:gap-6 mb-6 sm:mb-8">
              <div>
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 text-balance">
                  Browse live tasks &amp; nearby map
                </h2>
                <p className="text-slate-600 mt-2 max-w-2xl text-sm sm:text-base">
                  Inspect open jobs near {userLocation.label}, review public Tasker profiles,
                  negotiate in chat, and release escrow funds upon completion.
                </p>
              </div>

              <div className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'split'
                      ? 'bg-white text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5 shrink-0" />
                  Split view
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'list'
                      ? 'bg-white text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <List className="w-3.5 h-3.5 shrink-0" />
                  List
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('map')}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'map'
                      ? 'bg-white text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <MapIcon className="w-3.5 h-3.5 shrink-0" />
                  Map
                </button>
              </div>
            </div>

            {/* Search & Filters */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 mb-6">
              <div className="w-full sm:flex-1 sm:min-w-[240px] relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tasks (e.g., sofa, TV mount, deep clean)..."
                  aria-label="Search tasks"
                  className="w-full min-h-[44px] sm:min-h-0 pl-10 pr-4 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="All">All Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by escrow status"
                  value={escrowFilter}
                  onChange={(e) => setEscrowFilter(e.target.value as 'All' | EscrowStatus)}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="All">All Escrow States</option>
                  <option value="pending">Pending Offer</option>
                  <option value="held">Held in Escrow</option>
                  <option value="released">Released / Complete</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => handlePostTaskEntry()}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2.5 text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                + Post a task
              </button>
            </div>

            {/* Split / List / Map Workspace */}
            <div
              className={
                viewMode === 'split'
                  ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
                  : 'block'
              }
            >
              {viewMode !== 'map' && (
                <div
                  className={`${
                    viewMode === 'split'
                      ? 'lg:col-span-5 space-y-4 lg:max-h-[640px] lg:overflow-y-auto lg:pr-1'
                      : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5'
                  }`}
                >
                  {filteredTasks.length === 0 ? (
                    <div className="col-span-full border border-slate-200 rounded-xl p-8 text-center bg-slate-50">
                      <p className="font-semibold text-slate-900">No tasks match these filters</p>
                      <p className="text-sm text-slate-600 mt-1 mb-4">
                        Try expanding the search radius or posting a new task near you.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCategoryFilter('All');
                          setEscrowFilter('All');
                          setRadiusMiles(30);
                        }}
                        className="px-4 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        Reset filters
                      </button>
                    </div>
                  ) : (
                    filteredTasks.map((task) => {
                      const dist = calculateDistanceMiles(
                        userLocation.lat,
                        userLocation.lng,
                        task.lat,
                        task.lng
                      );
                      const isSelected = task.id === selectedTaskId;
                      const canMarkComplete =
                        task.escrowStatus === 'held' &&
                        (!task.isCloud ||
                          (Boolean(firebaseUser?.uid) && task.posterUid === firebaseUser?.uid));

                      return (
                        <article
                          key={task.id}
                          onClick={() => setSelectedTaskId(task.id)}
                          className={`rounded-xl border p-5 bg-white transition-colors cursor-pointer flex flex-col justify-between gap-4 ${
                            isSelected
                              ? 'border-blue-600 ring-1 ring-blue-600/20'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mb-1.5">
                              <span className="font-semibold text-blue-700">{task.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">{dist} mi away</span>
                              <span aria-hidden="true">·</span>
                              <span>{task.when}</span>
                              {task.isCloud && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-emerald-700">Cloud</span>
                                </>
                              )}
                            </div>

                            <div className="flex items-start justify-between gap-3">
                              <h3 className="text-base font-bold text-slate-950 leading-snug">
                                {task.title}
                              </h3>
                              <span className="text-lg font-extrabold text-slate-950 font-mono-num shrink-0">
                                ${task.budget}
                              </span>
                            </div>

                            <p className="text-xs text-slate-600 mt-1.5 line-clamp-2">{task.desc}</p>

                            {task.assignedTasker && (
                              <p className="text-xs text-slate-500 mt-2">
                                Assigned to{' '}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPublicTaskerPage({
                                      uid: task.assignedTaskerUid,
                                      name: task.assignedTasker!,
                                    });
                                  }}
                                  className="font-semibold text-blue-700 hover:underline cursor-pointer"
                                >
                                  {task.assignedTasker}
                                </button>
                              </p>
                            )}
                          </div>

                          <div className="space-y-3">
                            <EscrowProgressBar
                              status={task.escrowStatus}
                              amount={task.escrowAmount}
                              compact
                            />

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <span className="text-xs text-slate-500">
                                {task.offersCount}{' '}
                                {task.offersCount === 1 ? 'offer' : 'offers'}
                              </span>

                              <div className="flex items-center gap-2">
                                {canMarkComplete && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleMarkComplete(task);
                                    }}
                                    className="px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    Mark as Complete
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openTaskDetail(task.id, 'chat');
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  {task.escrowStatus === 'pending'
                                    ? 'Chat & Offer'
                                    : 'View Escrow'}
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                  {hasMoreOpenTasks && (
                    <div className="col-span-full text-center pt-2">
                      <button
                        type="button"
                        onClick={() => setOpenTasksLimit((prev) => prev + DEFAULT_TASKS_PAGE_SIZE)}
                        className="px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors cursor-pointer"
                      >
                        Load more cloud tasks
                      </button>
                    </div>
                  )}
                </div>
              )}

              {viewMode !== 'list' && (
                <div className={viewMode === 'split' ? 'lg:col-span-7 lg:sticky lg:top-24' : ''}>
                  <TaskMap
                    tasks={filteredTasks}
                    userLocation={userLocation}
                    radiusMiles={radiusMiles}
                    selectedTaskId={selectedTaskId}
                    onSelectTask={(id) => setSelectedTaskId(id)}
                    onOpenTaskDetail={(id) => openTaskDetail(id, 'chat')}
                    onChangeUserLocation={handleChangeUserLocation}
                    onLocateMe={handleLocateMe}
                    isLocating={isLocating}
                    onChangeRadius={setRadiusMiles}
                  />
                </div>
              )}
            </div>
          </div>
        </section>

        {/* How It Works & Categories */}
        <section id="how-it-works" className="py-16 border-b border-slate-200">
          <div className="max-w-[1200px] mx-auto px-5">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
              <div>
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
                  Post a task, negotiate, and pay safely
                </h2>
                <p className="text-slate-600 mt-2 max-w-xl">
                  Separate Poster and Tasker portals keep every job, credential, and escrow ledger
                  organized.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handlePostTaskEntry()}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
              >
                Post a task
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
              <div className="border border-slate-200 rounded-xl p-6 bg-white">
                <div className="text-xs font-bold text-blue-700 mb-2">01. Poster Sign-In</div>
                <h3 className="text-base font-bold text-slate-950 mb-1.5">
                  Publish your task on the map
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Log in as a Poster to create your profile, set a fair budget, and publish your
                  job for nearby Taskers.
                </p>
              </div>
              <div className="border border-slate-200 rounded-xl p-6 bg-white">
                <div className="text-xs font-bold text-blue-700 mb-2">
                  02. Negotiate &amp; Fund Escrow
                </div>
                <h3 className="text-base font-bold text-slate-950 mb-1.5">
                  Inspect Tasker profiles &amp; chat
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Click any Tasker to verify ID and insurance badges, negotiate scope in chat, and
                  lock funds into Task Me Escrow.
                </p>
              </div>
              <div className="border border-slate-200 rounded-xl p-6 bg-white">
                <div className="text-xs font-bold text-blue-700 mb-2">
                  03. Complete &amp; Release
                </div>
                <h3 className="text-base font-bold text-slate-950 mb-1.5">
                  Release funds when satisfied
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Click Mark as Complete once the job is done to release payment from escrow and
                  update your ledger.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              {CATEGORIES.map((cat) => {
                const IconComp = CATEGORY_ICONS[cat.iconKey];
                return (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => handlePostTaskEntry(cat.name)}
                    className="text-left border border-slate-200 rounded-xl p-4 bg-white hover:border-blue-600 transition-colors cursor-pointer group"
                  >
                    <div className="w-10 h-10 rounded-lg bg-slate-100 group-hover:bg-blue-50 text-slate-700 group-hover:text-blue-600 flex items-center justify-center mb-3 transition-colors">
                      <IconComp className="w-5 h-5" />
                    </div>
                    <h4 className="text-sm font-bold text-slate-950">{cat.name}</h4>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{cat.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Trust & Escrow Protection */}
        <section className="py-16 bg-slate-50 border-b border-slate-200">
          <div className="max-w-[1200px] mx-auto px-5">
            <div className="mb-10">
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
                Built-in protection from quote to payout
              </h2>
              <p className="text-slate-600 mt-2 max-w-xl">
                Every task includes transparent escrow tracking, verified review history, and
                profile verification badges.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="border border-slate-200 rounded-xl p-6 bg-white">
                <Lock className="w-6 h-6 text-blue-600 mb-4" />
                <h3 className="text-lg font-bold text-slate-950 mb-2">Task Me Escrow</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Funds move from Pending to Held in Escrow when an offer is accepted, and are only
                  released when you click Mark as Complete.
                </p>
              </div>
              <div className="border border-slate-200 rounded-xl p-6 bg-white">
                <Star className="w-6 h-6 text-blue-600 mb-4" />
                <h3 className="text-lg font-bold text-slate-950 mb-2">Public Tasker Profiles</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Review skills, hourly rates, completion history, and verified neighbor reviews
                  before accepting any offer.
                </p>
              </div>
              <div className="border border-slate-200 rounded-xl p-6 bg-white">
                <ShieldCheck className="w-6 h-6 text-blue-600 mb-4" />
                <h3 className="text-lg font-bold text-slate-950 mb-2">ID &amp; Insurance Badges</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Taskers manage identity verification and liability insurance credentials directly
                  inside their Task Me profile.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Be Your Own Boss / Featured Taskers */}
        <section id="become-tasker" className="py-16 bg-slate-950 text-white">
          <div className="max-w-[1200px] mx-auto px-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
              <div className="lg:col-span-5">
                <p className="text-xs font-semibold text-blue-400 mb-3">
                  160,000+ active Taskers
                </p>
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-4 text-balance">
                  Be your own boss on Task Me
                </h2>
                <p className="text-slate-300 text-base leading-relaxed mb-6">
                  Sign in through the dedicated Tasker portal to showcase your skills, toggle your
                  verification &amp; insurance credentials, and bid on local tasks.
                </p>

                <ul className="space-y-3 mb-8 text-sm text-slate-200">
                  <li className="flex items-center gap-3">
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Dedicated Tasker login, profile editor, and payout ledger</span>
                  </li>
                  <li className="flex items-center gap-3">
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Browse nearby tasks on the live interactive map</span>
                  </li>
                  <li className="flex items-center gap-3">
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Escrow protection guarantees payout upon completion</span>
                  </li>
                </ul>

                <button
                  type="button"
                  onClick={() => handleEarnMoneyEntry()}
                  className="px-5 py-3 text-sm font-semibold text-slate-950 bg-white hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  Earn money as a Tasker
                </button>
              </div>

              <div className="lg:col-span-7">
                <div className="flex overflow-x-auto sm:flex-wrap gap-2 mb-5 pb-1">
                  {TASKERS.map((tk, idx) => (
                    <button
                      key={tk.name}
                      type="button"
                      onClick={() => setActiveTaskerIdx(idx)}
                      className={`px-4 py-2 min-h-[40px] sm:min-h-0 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        idx === activeTaskerIdx
                          ? 'bg-white text-slate-950'
                          : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
                      }`}
                    >
                      {tk.name}
                    </button>
                  ))}
                </div>

                <div className="bg-white text-slate-950 rounded-2xl p-6 sm:p-7 border border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                    <div className="flex items-center gap-4">
                      {activeTasker.image && !taskerImageError[activeTasker.name] ? (
                        <img
                          src={activeTasker.image}
                          alt={`${activeTasker.name} — featured Tasker`}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setTaskerImageError((prev) => ({
                              ...prev,
                              [activeTasker.name]: true,
                            }))
                          }
                          className="w-16 h-16 rounded-full object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-full bg-blue-600 text-white font-extrabold text-xl flex items-center justify-center shrink-0">
                          {activeTasker.initial}
                        </div>
                      )}
                      <div>
                        <h3 className="text-xl font-extrabold text-slate-950">
                          {activeTasker.name}
                        </h3>
                        <p className="text-xs text-slate-600 mt-0.5">{activeTasker.specialities}</p>
                        <p className="text-xs text-slate-500 mt-1">
                          {activeTasker.badges.join(' · ')}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-6">
                      <div>
                        <div className="text-lg font-extrabold text-slate-950 font-mono-num">
                          {activeTasker.rating} ★
                        </div>
                        <div className="text-xs text-slate-500">{activeTasker.ratingsCount}</div>
                      </div>
                      <div>
                        <div className="text-lg font-extrabold text-slate-950 font-mono-num">
                          {activeTasker.completion}
                        </div>
                        <div className="text-xs text-slate-500">Completion</div>
                      </div>
                    </div>
                  </div>

                  <p className="text-sm text-slate-700 leading-relaxed mb-5">{activeTasker.bio}</p>

                  <div className="border-t border-slate-200 pt-4 flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <p className="text-sm text-slate-700 italic">“{activeTasker.review}”</p>
                      <p className="text-xs font-bold text-slate-950 mt-2">
                        — {activeTasker.reviewer} · Verified Customer
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openPublicTaskerPage({
                          uid: activeTasker.uid,
                          name: activeTasker.name,
                        })
                      }
                      className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      View public profile →
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Top Categories Directory */}
        <section className="py-16 bg-slate-50 border-b border-slate-200">
          <div className="max-w-[1200px] mx-auto px-5">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-950 mb-2">
              Explore popular local tasks
            </h2>
            <p className="text-sm text-slate-600 mb-6">
              Select any task template below to start posting near {userLocation.label}.
            </p>

            <div className="flex flex-wrap gap-2 mb-6">
              {Object.keys(DIRECTORY).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveDirTab(tab)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    tab === activeDirTab
                      ? 'bg-slate-950 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-950'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-slate-950 text-slate-400 py-12">
        <div className="max-w-[1200px] mx-auto px-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-10">
            <div>
              <h4 className="text-sm font-bold text-white mb-3">Task Me</h4>
              <ul className="space-y-2 text-xs">
                <li>
                  <a href="#marketplace" className="hover:text-white">
                    Browse tasks
                  </a>
                </li>
                <li>
                  <a href="#task-map" className="hover:text-white">
                    Interactive task map
                  </a>
                </li>
                <li>
                  <a href="#how-it-works" className="hover:text-white">
                    Escrow protection
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <h4 className="text-sm font-bold text-white mb-3">Portals</h4>
              <ul className="space-y-2 text-xs">
                <li>
                  <button
                    type="button"
                    onClick={() => openAuthPage('poster', 'welcome')}
                    className="hover:text-white cursor-pointer"
                  >
                    Customer Login
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => openAuthPage('tasker', 'welcome')}
                    className="hover:text-white cursor-pointer"
                  >
                    Tasker Login
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => openAuthPage('business', 'welcome')}
                    className="hover:text-white cursor-pointer"
                  >
                    Business Client Login
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={navigateToAdmin}
                    className="hover:text-white cursor-pointer"
                  >
                    Admin Console
                  </button>
                </li>
              </ul>
            </div>
            <div>
              <h4 className="text-sm font-bold text-white mb-3">Popular Cities</h4>
              <ul className="space-y-2 text-xs">
                {METRO_PRESETS.map((metro) => (
                  <li key={metro.label}>
                    <button
                      type="button"
                      onClick={() => {
                        handleChangeUserLocation(metro);
                        document
                          .getElementById('task-map')
                          ?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="hover:text-white cursor-pointer"
                    >
                      {metro.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-sm font-bold text-white mb-3">Workspace</h4>
              <ul className="space-y-2 text-xs">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.removeItem(SAMPLE_STORAGE_KEY);
                      setSampleTasks(INITIAL_TASKS);
                      setUserLocation(METRO_PRESETS[0]);
                      setSelectedTaskId(INITIAL_TASKS[0].id);
                      showToast('Sample tasks reset to defaults.');
                    }}
                    className="hover:text-white cursor-pointer"
                  >
                    Reset sample tasks
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
            <span>© {new Date().getFullYear()} Task Me Local Services Marketplace</span>
            <span>US · Australia · United Kingdom · Canada</span>
          </div>
        </div>
        </footer>
        </>
      )}

      {/* Post Task Modal */}
      <PostTaskModal
        isOpen={postModalOpen}
        initialCategory={postInitialCat}
        initialTitle={postInitialTitle}
        userLocation={userLocation}
        onClose={() => setPostModalOpen(false)}
        onCreateTask={(payload) => void handleCreateTask(payload)}
      />

      {/* Task Detail, Negotiation Chat & Escrow Payment Modal */}
      <TaskDetailModal
        task={activeDetailTask}
        userLocation={userLocation}
        initialTab={detailInitialTab}
        currentUserUid={firebaseUser?.uid}
        posterProfile={effectivePosterProfile}
        taskerProfile={taskerProfile}
        onClose={() => {
          setDetailTaskId(null);
          if (route.kind === 'marketplace' && route.taskId) {
            navigate('/', { replace: true, scrollTop: false });
          }
        }}
        onSendMessage={handleSendMessage}
        onSubmitOffer={handleSubmitOffer}
        onAcceptOffer={handleAcceptOffer}
        onMarkComplete={handleMarkComplete}
        onInspectTasker={(lookup) =>
          openPublicTaskerPage(lookup, activeDetailTask?.id ?? null)
        }
        onRequireTaskerLogin={() => handleEarnMoneyEntry(activeDetailTask?.id)}
        onRequirePosterLogin={() => openAuthPage('poster', 'welcome')}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-[70] flex items-center gap-2.5 bg-slate-950 text-white px-4 py-3 rounded-xl shadow-xl border border-slate-800 text-sm font-medium sm:max-w-sm"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
