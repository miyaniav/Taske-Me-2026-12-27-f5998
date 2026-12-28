import type { UserRole } from '../types/marketplace';

export type ProfileRouteTab = UserRole | 'security';
export type TaskerRouteSubTab = 'profile' | 'payout_setup';

export type AppRoute =
  | { kind: 'marketplace'; taskId: string | null }
  | { kind: 'auth'; role: UserRole }
  | {
      kind: 'profile';
      tab: ProfileRouteTab;
      taskerSubTab: TaskerRouteSubTab;
    }
  | { kind: 'public_tasker'; identifier: string };

export function parseAuthRoleParam(raw: string | undefined): UserRole {
  const normalized = (raw || '').trim().toLowerCase();
  if (normalized === 'tasker') return 'tasker';
  if (normalized === 'business') return 'business';
  return 'poster';
}

export function getAuthPath(role: UserRole = 'poster'): string {
  if (role === 'tasker') return '/auth/tasker';
  if (role === 'business') return '/auth/business';
  return '/auth/customer';
}

export function getProfilePath(
  tab: ProfileRouteTab,
  taskerSubTab: TaskerRouteSubTab = 'profile'
): string {
  switch (tab) {
    case 'poster':
      return '/profile/customer';
    case 'tasker':
      return taskerSubTab === 'payout_setup' ? '/profile/tasker/payouts' : '/profile/tasker';
    case 'business':
      return '/profile/business';
    case 'security':
      return '/profile/security';
  }
}

export function getPublicTaskerPath(uid: string | undefined, name: string): string {
  const key = (uid && uid.trim()) || name.trim() || 'tasker';
  return `/taskers/${encodeURIComponent(key)}`;
}

export function getMarketplaceTaskPath(taskId: string): string {
  return `/?task=${encodeURIComponent(taskId)}`;
}

export function parseAppRoute(pathname: string, search: string): AppRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const params = new URLSearchParams(search);

  if (segments[0] === 'auth' || segments[0] === 'signin' || segments[0] === 'login') {
    return {
      kind: 'auth',
      role: parseAuthRoleParam(segments[1]),
    };
  }

  if (segments[0] === 'profile') {
    const sub = (segments[1] || '').toLowerCase();
    const nested = (segments[2] || '').toLowerCase();
    if (sub === 'tasker') {
      return {
        kind: 'profile',
        tab: 'tasker',
        taskerSubTab: nested === 'payouts' ? 'payout_setup' : 'profile',
      };
    }
    if (sub === 'business') {
      return { kind: 'profile', tab: 'business', taskerSubTab: 'profile' };
    }
    if (sub === 'security') {
      return { kind: 'profile', tab: 'security', taskerSubTab: 'profile' };
    }
    return { kind: 'profile', tab: 'poster', taskerSubTab: 'profile' };
  }

  if (segments[0] === 'taskers' && segments[1]) {
    let decoded = segments[1];
    try {
      decoded = decodeURIComponent(segments[1]);
    } catch {
      // Keep raw segment if malformed encoding
    }
    return {
      kind: 'public_tasker',
      identifier: decoded,
    };
  }

  return {
    kind: 'marketplace',
    taskId: params.get('task'),
  };
}
