import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  DollarSign,
  MapPin,
  MessageSquare,
  Send,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  ChatSender,
  PosterProfile,
  TaskItem,
  TaskOffer,
  TaskerProfileCloud,
  UserLocation,
} from '../types/marketplace';
import { calculateDistanceMiles } from '../data/marketplaceData';
import {
  DEFAULT_MESSAGES_PAGE_SIZE,
  DEFAULT_OFFERS_PAGE_SIZE,
  fetchMarketplaceFeePercent,
  subscribeToTaskMessages,
  subscribeToTaskOffers,
} from '../services/taskMeCloud';
import EscrowProgressBar from './EscrowProgressBar';

interface TaskDetailModalProps {
  task: TaskItem | null;
  userLocation: UserLocation;
  initialTab?: 'chat' | 'offers';
  currentUserUid?: string | null;
  posterProfile: PosterProfile | null;
  taskerProfile: TaskerProfileCloud | null;
  onClose: () => void;
  onSendMessage: (
    task: TaskItem,
    sender: ChatSender,
    text: string,
    proposedAmount?: number
  ) => Promise<void> | void;
  onSubmitOffer: (
    task: TaskItem,
    amount: number,
    message: string
  ) => Promise<void> | void;
  onAcceptOffer: (task: TaskItem, offer: TaskOffer) => Promise<void> | void;
  onMarkComplete: (task: TaskItem) => Promise<void> | void;
  onInspectTasker: (lookup: { uid?: string; name: string }) => void;
  onRequireTaskerLogin: () => void;
  onRequirePosterLogin: () => void;
}

export default function TaskDetailModal({
  task,
  userLocation,
  initialTab = 'chat',
  currentUserUid,
  posterProfile,
  taskerProfile,
  onClose,
  onSendMessage,
  onSubmitOffer,
  onAcceptOffer,
  onMarkComplete,
  onInspectTasker,
  onRequireTaskerLogin,
  onRequirePosterLogin,
}: TaskDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'chat' | 'offers'>(initialTab);
  const [chatSender, setChatSender] = useState<ChatSender>('customer');
  const [chatText, setChatText] = useState('');
  const [proposedAmount, setProposedAmount] = useState('');

  const [cloudOffers, setCloudOffers] = useState<TaskOffer[]>([]);
  const [hasMoreOffers, setHasMoreOffers] = useState(false);
  const [offersLimit, setOffersLimit] = useState(DEFAULT_OFFERS_PAGE_SIZE);

  const [cloudMessages, setCloudMessages] = useState<ChatMessage[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [messagesLimit, setMessagesLimit] = useState(DEFAULT_MESSAGES_PAGE_SIZE);

  const [offerAmount, setOfferAmount] = useState('');
  const [offerMessage, setOfferMessage] = useState('');
  const [platformFeePercent, setPlatformFeePercent] = useState(15);
  const [submitting, setSubmitting] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [offerError, setOfferError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, task?.id]);

  useEffect(() => {
    if (task) {
      setOfferAmount(String(task.budget));
      setOffersLimit(DEFAULT_OFFERS_PAGE_SIZE);
      setMessagesLimit(DEFAULT_MESSAGES_PAGE_SIZE);
      setChatError(null);
      setOfferError(null);
    }
  }, [task?.id, task?.budget]);

  useEffect(() => {
    if (!task || !currentUserUid) return;
    let active = true;
    void fetchMarketplaceFeePercent().then((pct) => {
      if (active) setPlatformFeePercent(pct);
    });
    return () => {
      active = false;
    };
  }, [task?.id, currentUserUid]);

  const isCloudPoster = Boolean(currentUserUid && task?.posterUid === currentUserUid);
  const isCloudParticipant = Boolean(
    currentUserUid &&
      (task?.posterUid === currentUserUid || task?.assignedTaskerUid === currentUserUid)
  );

  // Scoped, bounded real-time Firestore subscriptions when signed in and viewing a cloud task
  useEffect(() => {
    if (!task || !task.isCloud || !currentUserUid) {
      setCloudOffers([]);
      setHasMoreOffers(false);
      setCloudMessages([]);
      setHasMoreMessages(false);
      return;
    }

    const unsubOffers = subscribeToTaskOffers(
      task.id,
      currentUserUid,
      isCloudPoster,
      (offers, more) => {
        setCloudOffers(offers);
        setHasMoreOffers(more);
      },
      offersLimit
    );
    const unsubMsgs = subscribeToTaskMessages(
      task.id,
      currentUserUid,
      isCloudParticipant,
      (messages, more) => {
        setCloudMessages(messages);
        setHasMoreMessages(more);
        setChatError(null);
      },
      messagesLimit,
      (err) => {
        setChatError(
          err instanceof Error
            ? 'Unable to sync live messages for this task right now.'
            : 'Unable to sync live messages.'
        );
      }
    );
    return () => {
      unsubOffers();
      unsubMsgs();
    };
  }, [
    task?.id,
    task?.isCloud,
    currentUserUid,
    isCloudPoster,
    isCloudParticipant,
    offersLimit,
    messagesLimit,
  ]);

  const displayedOffers = task?.isCloud ? cloudOffers : task?.offers ?? [];
  const displayedMessages = task?.isCloud ? cloudMessages : task?.messages ?? [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [displayedMessages.length, activeTab]);

  if (!task) return null;

  const distMiles = calculateDistanceMiles(
    userLocation.lat,
    userLocation.lng,
    task.lat,
    task.lng
  );

  const isCloudPosterOwner = !task.isCloud || (Boolean(currentUserUid) && task.posterUid === currentUserUid);
  const effectiveSender: ChatSender = task.isCloud
    ? isCloudPoster
      ? 'customer'
      : 'tasker'
    : chatSender;
  const activeSenderLabel =
    effectiveSender === 'customer'
      ? posterProfile?.displayName || task.posterName || 'Poster'
      : taskerProfile?.displayName || task.assignedTasker || 'Tasker';
  const isChatClosed = Boolean(task.isCloud && task.escrowStatus === 'released');
  const needsAuthToChat = Boolean(
    task.isCloud && (!currentUserUid || (effectiveSender === 'tasker' && !taskerProfile))
  );

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;

    if (isChatClosed) {
      setChatError('This task is completed and closed for new messages.');
      return;
    }

    if (task.isCloud && !currentUserUid) {
      onRequireTaskerLogin();
      return;
    }

    if (task.isCloud && effectiveSender === 'tasker' && !taskerProfile) {
      onRequireTaskerLogin();
      return;
    }
    if (task.isCloud && effectiveSender === 'customer' && !posterProfile) {
      onRequirePosterLogin();
      return;
    }

    const parsedOffer = proposedAmount ? Number(proposedAmount) : undefined;
    if (parsedOffer !== undefined && (!currentUserUid || !taskerProfile)) {
      onRequireTaskerLogin();
      return;
    }

    setSubmitting(true);
    setChatError(null);
    try {
      await onSendMessage(task, effectiveSender, trimmed, parsedOffer);
      setChatText('');
      setProposedAmount('');
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : 'Unable to send message. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleOfferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (task.isCloud && isCloudPoster) {
      setOfferError('You cannot submit an offer on your own posted task.');
      return;
    }
    if (!currentUserUid || !taskerProfile) {
      onRequireTaskerLogin();
      return;
    }
    if (taskerProfile.accountStatus === 'suspended') {
      setOfferError('Your Tasker account is suspended and cannot submit offers.');
      return;
    }
    const parsedAmount = Number(offerAmount);
    const trimmedMsg = offerMessage.trim();
    if (!parsedAmount || parsedAmount < 10 || !trimmedMsg) return;

    setSubmitting(true);
    setOfferError(null);
    try {
      await onSubmitOffer(task, parsedAmount, trimmedMsg);
      setOfferMessage('');
      setActiveTab('offers');
    } catch (err) {
      setOfferError(
        err instanceof Error ? err.message : 'Unable to submit offer. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const numericOfferAmount = Number(offerAmount);
  const validOfferPreview = Number.isFinite(numericOfferAmount) && numericOfferAmount > 0;
  const previewFeeAmount = validOfferPreview
    ? Math.round(numericOfferAmount * (platformFeePercent / 100) * 100) / 100
    : 0;
  const previewNetAmount = validOfferPreview
    ? Math.round((numericOfferAmount - previewFeeAmount) * 100) / 100
    : 0;

  const handleQuickSimulateReply = async () => {
    if (task.isCloud) return;
    const sampleReplies =
      chatSender === 'customer'
        ? [
            'Yes, I can be flexible on timing and bring all required tools.',
            `Would you be comfortable locking in $${Math.max(25, task.budget - 10)} in escrow today?`,
            'Sounds great—I am nearby and ready to confirm whenever you accept.',
          ]
        : [
            'Works for me! Please send over your updated offer and I will accept it into escrow.',
            'Are stairs or elevator access available at the entrance?',
            'Appreciate the quick response. Let us finalize the details here.',
          ];
    const replySender: ChatSender = chatSender === 'customer' ? 'tasker' : 'customer';
    const picked = sampleReplies[displayedMessages.length % sampleReplies.length];
    await onSendMessage(task, replySender, picked);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-detail-title"
        className="w-full max-w-3xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden pb-safe"
      >
        <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 mb-0.5 sm:hidden shrink-0" aria-hidden="true" />
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200 flex items-start justify-between gap-3 sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mb-1.5">
              <span className="font-semibold text-blue-700">{task.category}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                {distMiles} mi away
              </span>
              <span aria-hidden="true">·</span>
              <span>{task.when}</span>
              {task.posterName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Posted by {task.posterName}</span>
                </>
              )}
            </div>
            <h3
              id="task-detail-title"
              className="text-lg sm:text-xl font-extrabold text-slate-950 leading-snug"
            >
              {task.title}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 mt-1.5">{task.desc}</p>
          </div>

          <div className="flex items-start gap-2 sm:gap-4 shrink-0">
            <div className="text-right">
              <div className="text-[11px] sm:text-xs text-slate-500">Task Budget</div>
              <div className="text-xl sm:text-2xl font-extrabold text-slate-950 font-mono-num">
                ${task.budget}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close task detail"
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5">
          {/* Interactive Escrow Payment Simulation */}
          <EscrowProgressBar
            status={task.escrowStatus}
            amount={task.escrowAmount}
            assignedTasker={task.assignedTasker}
            completedAt={task.completedAt}
            onMarkComplete={
              isCloudPosterOwner
                ? () => {
                    setOfferError(null);
                    void Promise.resolve(onMarkComplete(task)).catch((err) => {
                      setOfferError(
                        err instanceof Error ? err.message : 'Unable to mark task complete.'
                      );
                    });
                  }
                : undefined
            }
          />

          {/* Segmented Tabs: Negotiation Chat vs Offers */}
          <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-200 pb-3">
            <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'chat'
                    ? 'bg-white text-slate-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Chat ({displayedMessages.length})</span>
                <span className="hidden sm:inline">Negotiation Chat ({displayedMessages.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('offers')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'offers'
                    ? 'bg-white text-slate-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                <DollarSign className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Offers ({displayedOffers.length})</span>
                <span className="hidden sm:inline">Offers &amp; Make an Offer ({displayedOffers.length})</span>
              </button>
            </div>

            {task.escrowStatus === 'pending' &&
              displayedOffers.length > 0 &&
              activeTab === 'chat' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('offers')}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                >
                  Review {displayedOffers.length}{' '}
                  {displayedOffers.length === 1 ? 'offer' : 'offers'} →
                </button>
              )}
          </div>

          {/* Tab 1: Live Negotiation Chat */}
          {activeTab === 'chat' && (
            <div className="space-y-4">
              {task.isCloud ? (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  <div className="text-xs text-slate-700">
                    {needsAuthToChat ? (
                      <span>Sign in with a Tasker profile to message the Poster directly.</span>
                    ) : isChatClosed ? (
                      <span>This job is completed. Messaging history is read-only.</span>
                    ) : (
                      <span>
                        Messaging live as{' '}
                        <span className="font-semibold text-slate-950">{activeSenderLabel}</span> (
                        {effectiveSender === 'customer' ? 'Poster' : 'Tasker'})
                        {!isCloudParticipant && (
                          <span className="text-slate-500">
                            {' '}
                            · You will see all replies once assigned to this task
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  {needsAuthToChat && (
                    <button
                      type="button"
                      onClick={onRequireTaskerLogin}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Sign in to message →
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <span className="font-semibold text-slate-900">Sample preview:</span>
                    <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md">
                      <button
                        type="button"
                        onClick={() => setChatSender('customer')}
                        className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                          chatSender === 'customer'
                            ? 'bg-white text-slate-950 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        Customer
                      </button>
                      <button
                        type="button"
                        onClick={() => setChatSender('tasker')}
                        className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                          chatSender === 'tasker'
                            ? 'bg-white text-slate-950 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        Tasker (
                        {taskerProfile?.displayName ||
                          task.assignedTasker ||
                          displayedOffers[0]?.taskerName ||
                          'Hassan M.'}
                        )
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleQuickSimulateReply()}
                    className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Demo {chatSender === 'customer' ? 'Tasker' : 'Customer'} reply
                  </button>
                </div>
              )}

              {chatError && (
                <div className="border border-red-200 bg-red-50 text-red-800 text-xs font-medium rounded-lg px-3.5 py-2.5">
                  {chatError}
                </div>
              )}

              {/* Message Thread */}
              <div className="border border-slate-200 rounded-xl bg-white p-4 h-64 overflow-y-auto space-y-3">
                {task.isCloud && hasMoreMessages && (
                  <div className="text-center pb-1">
                    <button
                      type="button"
                      onClick={() => setMessagesLimit((prev) => prev + DEFAULT_MESSAGES_PAGE_SIZE)}
                      className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                    >
                      Load earlier messages
                    </button>
                  </div>
                )}
                {displayedMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 text-sm px-4">
                    <MessageSquare className="w-7 h-7 text-slate-300 mb-2" />
                    <p className="font-medium text-slate-700">No messages yet</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Negotiate scope, timing, and pricing between Customer and Tasker below.
                    </p>
                  </div>
                ) : (
                  displayedMessages.map((msg) => {
                    const isCustomer = msg.sender === 'customer';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mb-1">
                          {isCustomer ? (
                            <span className="font-semibold text-slate-700">{msg.senderName}</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onInspectTasker({
                                  uid: msg.authorUid,
                                  name: msg.senderName,
                                })
                              }
                              className="font-semibold text-blue-700 hover:underline cursor-pointer"
                            >
                              {msg.senderName}
                            </button>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{msg.timestamp}</span>
                        </div>
                        <div
                          className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                            isCustomer
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-900 border border-slate-200'
                          }`}
                        >
                          <p>{msg.text}</p>
                          {msg.proposedAmount && (
                            <div
                              className={`mt-2 pt-2 border-t text-xs font-semibold font-mono-num ${
                                isCustomer
                                  ? 'border-blue-500 text-blue-100'
                                  : 'border-slate-200 text-slate-700'
                              }`}
                            >
                              Proposed price: ${msg.proposedAmount}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Chat Composer */}
              <form onSubmit={(e) => void handleChatSubmit(e)} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  disabled={isChatClosed || submitting}
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder={
                    isChatClosed
                      ? 'Messaging is closed for completed tasks'
                      : `Message as ${
                          effectiveSender === 'customer' ? 'Poster' : 'Tasker'
                        } (e.g. "Can you do $130?")`
                  }
                  className="flex-1 min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100 disabled:text-slate-500"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="10"
                    disabled={isChatClosed || submitting}
                    value={proposedAmount}
                    onChange={(e) => setProposedAmount(e.target.value)}
                    placeholder="Quote $"
                    aria-label="Optional proposed price"
                    className="w-28 sm:w-24 min-h-[44px] px-3 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100 disabled:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={isChatClosed || submitting}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-4 h-4" />
                    {submitting ? 'Sending...' : 'Send'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Tab 2: Offers List + Make an Offer Form */}
          {activeTab === 'offers' && (
            <div className="space-y-6">
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-900">
                  Tasker Offers ({displayedOffers.length})
                </h4>

                {displayedOffers.length === 0 ? (
                  <div className="border border-slate-200 rounded-xl p-5 text-sm text-slate-600 bg-slate-50">
                    No offers yet. Sign in as a Tasker below to submit the first quote.
                  </div>
                ) : (
                  displayedOffers.map((offer) => {
                    const isAssigned =
                      task.escrowStatus !== 'pending' &&
                      (task.assignedTaskerUid === offer.taskerUid ||
                        task.assignedTasker === offer.taskerName);

                    return (
                      <div
                        key={offer.id}
                        className="border border-slate-200 rounded-xl p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onInspectTasker({
                                  uid: offer.taskerUid,
                                  name: offer.taskerName,
                                })
                              }
                              className="font-bold text-blue-700 hover:underline text-sm cursor-pointer"
                            >
                              {offer.taskerName}
                            </button>
                            <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                              {offer.taskerRating.toFixed(1)} · {offer.completedTasks} tasks ·{' '}
                              {offer.createdAt}
                            </span>
                          </div>
                          <p className="text-sm text-slate-600">{offer.message}</p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                          <span className="text-lg font-extrabold text-slate-950 font-mono-num">
                            ${offer.amount}
                          </span>

                          {task.escrowStatus === 'pending' && isCloudPosterOwner ? (
                            <button
                              type="button"
                              onClick={() => {
                                setOfferError(null);
                                void Promise.resolve(onAcceptOffer(task, offer)).catch((err) => {
                                  setOfferError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to accept this offer right now.'
                                  );
                                });
                              }}
                              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-0 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              Accept &amp; Fund Escrow
                            </button>
                          ) : isAssigned ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="w-4 h-4" />
                              Assigned
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
                {task.isCloud && hasMoreOffers && (
                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => setOffersLimit((prev) => prev + DEFAULT_OFFERS_PAGE_SIZE)}
                      className="px-3.5 py-1.5 text-xs font-semibold text-blue-700 border border-blue-200 bg-blue-50/50 hover:bg-blue-50 rounded-lg cursor-pointer"
                    >
                      Load more offers
                    </button>
                  </div>
                )}
              </div>

              {offerError && (
                <div className="border border-red-200 bg-red-50 text-red-800 text-xs font-medium rounded-lg px-3.5 py-2.5">
                  {offerError}
                </div>
              )}

              {/* Make an Offer Gate / Form */}
              {task.escrowStatus === 'pending' && (
                task.isCloud && isCloudPoster ? (
                  <div className="border border-slate-200 rounded-xl p-5 bg-slate-50">
                    <h4 className="text-sm font-bold text-slate-950">You posted this task</h4>
                    <p className="text-xs text-slate-600 mt-1">
                      Offers submitted by local Taskers will appear above for you to review and
                      fund in escrow. Posters cannot submit offers on their own tasks.
                    </p>
                  </div>
                ) : !currentUserUid || !taskerProfile ? (
                  <div className="border border-slate-200 rounded-xl p-5 bg-slate-50 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h4 className="text-sm font-bold text-slate-950">
                        Sign in to bid on this task
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">
                        You must be signed in with a Tasker profile to submit a binding offer on
                        Task Me.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onRequireTaskerLogin}
                      className="px-4 py-2 text-xs font-semibold text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {currentUserUid ? 'Set Up Tasker Profile to Bid' : 'Sign In to Bid'}
                    </button>
                  </div>
                ) : taskerProfile.accountStatus === 'suspended' ? (
                  <div className="border border-red-200 rounded-xl p-5 bg-red-50">
                    <h4 className="text-sm font-bold text-red-950">
                      Tasker account suspended
                    </h4>
                    <p className="text-xs text-red-800 mt-1">
                      Your Tasker account is currently suspended and cannot submit new bids.
                    </p>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => void handleOfferSubmit(e)}
                    className="border border-slate-200 rounded-xl p-4 sm:p-5 bg-slate-50 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-slate-950">
                          Submit Offer as {taskerProfile.displayName}
                        </h4>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Your public Tasker profile and quote will be shared with the Poster.
                        </p>
                      </div>
                      {taskerProfile.stripeTransfersStatus !== 'active' && (
                        <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1">
                          Connect Stripe Express in your profile to receive payouts
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                      <div>
                        <label
                          htmlFor="offer-amount"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Offer Amount (USD)
                        </label>
                        <input
                          id="offer-amount"
                          type="number"
                          min="10"
                          step="1"
                          required
                          value={offerAmount}
                          onChange={(e) => setOfferAmount(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>

                      {/* Transparent Live Fee Preview */}
                      <div className="border border-slate-200 bg-white rounded-lg p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between text-slate-600">
                          <span>Customer Pays</span>
                          <span className="font-mono-num font-semibold text-slate-950">
                            ${validOfferPreview ? numericOfferAmount.toFixed(2) : '0.00'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-500">
                          <span>Platform Fee ({platformFeePercent}%)</span>
                          <span className="font-mono-num">-${previewFeeAmount.toFixed(2)}</span>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-slate-100 font-bold text-emerald-700">
                          <span>You Receive</span>
                          <span className="font-mono-num">${previewNetAmount.toFixed(2)}</span>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="offer-pitch"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Message to Poster
                      </label>
                      <textarea
                        id="offer-pitch"
                        rows={2}
                        required
                        value={offerMessage}
                        onChange={(e) => setOfferMessage(e.target.value)}
                        placeholder="Describe your tools, availability, and relevant experience..."
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {submitting ? 'Submitting...' : 'Submit Offer'}
                      </button>
                    </div>
                  </form>
                )
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
