export type EscrowStatus = 'pending' | 'held' | 'released';

export type ChatSender = 'customer' | 'tasker';

export type UserRole = 'poster' | 'tasker' | 'business';

export type AccountStatus = 'pending' | 'approved' | 'suspended';

export type PaymentStatus = 'pending_payment' | 'escrow_held' | 'paid' | 'refunded';

export type StripeTransfersStatus = 'active' | 'pending' | 'inactive' | 'restricted';

export interface PosterProfile {
  uid: string;
  displayName: string;
  neighborhood: string;
  bio: string;
  phone?: string;
  photoUrl: string;
  accountStatus?: AccountStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TaskerProfileCloud {
  uid: string;
  displayName: string;
  headline: string;
  neighborhood: string;
  bio: string;
  availability?: string;
  skills: string[];
  hourlyRate: number;
  idVerified: boolean;
  insured: boolean;
  rating: number;
  completedTasks: number;
  photoUrl: string;
  accountStatus?: AccountStatus;
  stripeAccountId?: string;
  stripeConnectVersion?: 'v1' | 'v2';
  stripeTransfersStatus?: StripeTransfersStatus;
  stripeRequirementsDue?: string[];
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BusinessProfile {
  uid: string;
  companyName: string;
  contactName: string;
  businessAddress: string;
  phone?: string;
  companyInfo: string;
  contractorRequirements: string;
  photoUrl: string;
  accountStatus?: AccountStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserSettings {
  uid: string;
  notifyBids: boolean;
  notifyMessages: boolean;
  notifyEscrow: boolean;
  notifyMarketing: boolean;
  showNeighborhoodOnly: boolean;
  twoStepEscrowConfirm: boolean;
  allowDirectoryListing: boolean;
  deactivated: boolean;
  deactivatedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminUserRecord {
  uid: string;
  role: UserRole;
  displayName: string;
  neighborhood: string;
  headline?: string;
  bio: string;
  hourlyRate?: number;
  idVerified?: boolean;
  insured?: boolean;
  rating?: number;
  completedTasks?: number;
  photoUrl: string;
  accountStatus: AccountStatus;
  stripeAccountId?: string;
  stripeConnectVersion?: 'v1' | 'v2';
  stripeTransfersStatus?: StripeTransfersStatus;
  stripeRequirementsDue?: string[];
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
  createdAtIso: string;
}

export interface AdminRosterEntry {
  uid: string;
  email: string;
  grantedBy: string;
  createdAtIso: string;
}

export interface AdminRevenueCategory {
  category: string;
  released: number;
  held: number;
  pending: number;
  count: number;
}

export interface AdminTaskLedgerItem {
  id: string;
  title: string;
  category: string;
  posterName: string;
  posterUid: string;
  assignedTasker?: string;
  assignedTaskerUid?: string;
  escrowStatus: EscrowStatus;
  escrowAmount: number;
  platformFee: number;
  paymentStatus?: PaymentStatus;
  paymentIntentId?: string;
  platformFeePercent?: number;
  platformFeeCents?: number;
  taskerNetCents?: number;
  stripeTransferId?: string;
  stripeRefundId?: string;
  stripeDisputeId?: string;
  stripeDisputeStatus?: string;
  lastPaymentError?: string;
  location: string;
  createdAtIso: string;
}

export interface AdminOverview {
  platformFeePercent: number;
  totalReleasedRevenue: number;
  platformFeeRevenue: number;
  totalHeldEscrow: number;
  totalPendingPipeline: number;
  taskCounts: {
    total: number;
    pending: number;
    held: number;
    released: number;
  };
  accountCounts: {
    total: number;
    posters: number;
    taskers: number;
    businesses?: number;
    pendingApprovals: number;
    approved: number;
    suspended: number;
  };
  categoryBreakdown: AdminRevenueCategory[];
  recentTasks: AdminTaskLedgerItem[];
}

export interface ChatMessage {
  id: string;
  sender: ChatSender;
  senderName: string;
  authorUid?: string;
  text: string;
  timestamp: string;
  proposedAmount?: number;
}

export interface TaskOffer {
  id: string;
  taskerUid?: string;
  taskerName: string;
  taskerRating: number;
  completedTasks: number;
  amount: number;
  message: string;
  createdAt: string;
}

export interface TaskItem {
  id: string;
  posterUid?: string;
  posterName?: string;
  isCloud?: boolean;
  title: string;
  category: string;
  location: string;
  budget: number;
  offersCount: number;
  messagesCount?: number;
  when: string;
  desc: string;
  lat: number;
  lng: number;
  offsetLat: number;
  offsetLng: number;
  escrowStatus: EscrowStatus;
  escrowAmount: number;
  assignedTasker?: string;
  assignedTaskerUid?: string;
  completedAt?: string;
  paymentStatus?: PaymentStatus;
  platformFeePercent?: number;
  platformFeeCents?: number;
  taskerNetCents?: number;
  stripeTransferId?: string;
  stripeRefundId?: string;
  stripeDisputeId?: string;
  stripeDisputeStatus?: string;
  lastPaymentError?: string;
  paidAtIso?: string;
  offers: TaskOffer[];
  messages: ChatMessage[];
}

export interface TaskerPayoutTransaction {
  id: string;
  type: 'payout' | 'refund';
  taskId: string;
  taskerId: string;
  customerId: string;
  grossAmountCents: number;
  platformFeeCents: number;
  netPayoutCents: number;
  stripeTransferId?: string;
  stripeRefundId?: string;
  reason?: string;
  createdAtIso: string;
}

export interface TaskerCompletedTaskRecord {
  id: string;
  title: string;
  category: string;
  location: string;
  posterName: string;
  posterUid: string;
  escrowStatus: EscrowStatus;
  escrowAmount: number;
  paymentStatus?: PaymentStatus;
  platformFeePercent?: number;
  platformFeeCents?: number;
  taskerNetCents?: number;
  stripeTransferId?: string;
  stripeRefundId?: string;
  completedAt?: string;
  paidAtIso?: string;
  createdAtIso: string;
}

export interface TaskerPayoutsResponse {
  completedTasks: TaskerCompletedTaskRecord[];
  transactions: TaskerPayoutTransaction[];
  nextCursor: string | null;
}

export interface UserLocation {
  label: string;
  lat: number;
  lng: number;
  isLiveGps?: boolean;
}

export interface TaskerProfile {
  uid: string;
  name: string;
  initial: string;
  image?: string;
  rating: string;
  ratingsCount: string;
  completion: string;
  hourlyRate: number;
  neighborhood: string;
  skills: string[];
  idVerified: boolean;
  insured: boolean;
  specialities: string;
  bio: string;
  badges: string[];
  review: string;
  reviewer: string;
}

export interface CategoryInfo {
  name: string;
  desc: string;
  iconKey:
    | 'truck'
    | 'sparkles'
    | 'armchair'
    | 'package'
    | 'trees'
    | 'paintbrush'
    | 'wrench'
    | 'briefcase'
    | 'palette'
    | 'frame';
}
