import type { User } from 'firebase/auth';
import { Briefcase, Compass, Map as MapIcon, UserCheck, UserCircle } from 'lucide-react';
import type {
  BusinessProfile,
  PosterProfile,
  TaskerProfileCloud,
  UserRole,
} from '../types/marketplace';

interface NavbarProps {
  firebaseUser: User | null;
  posterProfile: PosterProfile | null;
  taskerProfile: TaskerProfileCloud | null;
  businessProfile: BusinessProfile | null;
  activeRole: UserRole;
  activeRouteKind?: 'marketplace' | 'auth' | 'profile' | 'public_tasker';
  onNavigateHome: () => void;
  onNavigateSection: (sectionId: 'marketplace' | 'task-map') => void;
  onPostTaskClick: () => void;
  onEarnMoneyClick: () => void;
  onSignInClick: () => void;
  onOpenProfileWorkspace: () => void;
}

export default function Navbar({
  firebaseUser,
  posterProfile,
  taskerProfile,
  businessProfile,
  activeRole,
  activeRouteKind = 'marketplace',
  onNavigateHome,
  onNavigateSection,
  onPostTaskClick,
  onEarnMoneyClick,
  onSignInClick,
  onOpenProfileWorkspace,
}: NavbarProps) {
  const isSignedIn = Boolean(
    firebaseUser && (posterProfile || taskerProfile || businessProfile)
  );
  const activeName =
    activeRole === 'tasker'
      ? taskerProfile?.displayName || posterProfile?.displayName || businessProfile?.companyName
      : activeRole === 'business'
      ? businessProfile?.companyName || posterProfile?.displayName || taskerProfile?.displayName
      : posterProfile?.displayName || businessProfile?.companyName || taskerProfile?.displayName;

  const primaryCtaLabel =
    activeRole === 'tasker' && isSignedIn
      ? 'Find jobs'
      : activeRole === 'business' && isSignedIn
      ? 'Post project'
      : 'Post a task';

  const handlePrimaryCta = () => {
    if (activeRole === 'tasker' && isSignedIn) {
      onNavigateSection('task-map');
      return;
    }
    onPostTaskClick();
  };

  return (
    <>
      <header className="relative md:sticky md:top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-5 h-14 md:h-[68px] flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigateHome();
            }}
            className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0 min-h-[44px] flex items-center"
          >
            Task Me
          </a>

          {/* Zone 2: 4 concise single-line nav links (Desktop) */}
          <nav
            aria-label="Main navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="/#marketplace"
              onClick={(e) => {
                e.preventDefault();
                onNavigateSection('marketplace');
              }}
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Browse tasks
            </a>
            <a
              href="/#task-map"
              onClick={(e) => {
                e.preventDefault();
                onNavigateSection('task-map');
              }}
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Task map
            </a>
            <button
              type="button"
              onClick={onEarnMoneyClick}
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Earn money
            </button>
            {isSignedIn ? (
              <button
                type="button"
                onClick={onOpenProfileWorkspace}
                className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer font-semibold text-slate-900"
              >
                {activeName ? `${activeName} · Profile` : 'My Profile'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignInClick}
                className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer font-semibold text-slate-900"
              >
                Sign in
              </button>
            )}
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="px-3.5 sm:px-4 py-2 min-h-[40px] md:min-h-0 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {primaryCtaLabel}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Navigation Bar (Thumb Zone) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          <button
            type="button"
            onClick={() => onNavigateSection('marketplace')}
            className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-semibold tracking-tight transition-colors cursor-pointer ${
              activeRouteKind === 'marketplace'
                ? 'text-blue-600'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <Compass className="w-5 h-5" />
            <span className="mt-0.5 whitespace-nowrap">Tasks</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateSection('task-map')}
            className="flex flex-col items-center justify-center min-h-[44px] text-[11px] font-semibold tracking-tight text-slate-600 hover:text-slate-950 transition-colors cursor-pointer"
          >
            <MapIcon className="w-5 h-5" />
            <span className="mt-0.5 whitespace-nowrap">Map</span>
          </button>

          <button
            type="button"
            onClick={onEarnMoneyClick}
            className="flex flex-col items-center justify-center min-h-[44px] text-[11px] font-semibold tracking-tight text-slate-600 hover:text-slate-950 transition-colors cursor-pointer"
          >
            <Briefcase className="w-5 h-5" />
            <span className="mt-0.5 whitespace-nowrap">Earn</span>
          </button>

          {isSignedIn ? (
            <button
              type="button"
              onClick={onOpenProfileWorkspace}
              className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-semibold tracking-tight transition-colors cursor-pointer ${
                activeRouteKind === 'profile'
                  ? 'text-blue-600'
                  : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              <UserCheck className="w-5 h-5" />
              <span className="mt-0.5 whitespace-nowrap max-w-[72px] truncate">
                {activeName ? activeName.split(' ')[0] : 'Profile'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignInClick}
              className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-semibold tracking-tight transition-colors cursor-pointer ${
                activeRouteKind === 'auth'
                  ? 'text-blue-600'
                  : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              <UserCircle className="w-5 h-5" />
              <span className="mt-0.5 whitespace-nowrap">Sign in</span>
            </button>
          )}
        </div>
      </nav>
    </>
  );
}
