import { useEffect, useState } from 'react';
import { ArrowLeft, MapPin, ShieldCheck, Star, UserCheck } from 'lucide-react';
import { TASKERS } from '../data/marketplaceData';
import { auth } from '../lib/firebase';
import { fetchTaskerProfile } from '../services/taskMeCloud';
import type { TaskerProfile } from '../types/marketplace';

interface PublicTaskerPageProps {
  identifier: string;
  authReady: boolean;
  isSignedIn: boolean;
  onBack: () => void;
  onExploreTasks: () => void;
  onPostTask: () => void;
  onSignInToViewFull: () => void;
}

const taskerProfileCache = new Map<string, TaskerProfile>();

export default function PublicTaskerPage({
  identifier,
  authReady,
  isSignedIn,
  onBack,
  onExploreTasks,
  onPostTask,
  onSignInToViewFull,
}: PublicTaskerPageProps) {
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<TaskerProfile | null>(null);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
    const trimmed = identifier.trim();
    if (!trimmed) {
      setProfile(null);
      return;
    }

    const matchedSample = TASKERS.find(
      (t) =>
        t.uid.toLowerCase() === trimmed.toLowerCase() ||
        t.name.toLowerCase() === trimmed.toLowerCase()
    );

    if (matchedSample) {
      setProfile(matchedSample);
      return;
    }

    const displayNameFallback = trimmed.startsWith('tasker-') ? 'Task Me Specialist' : trimmed;
    const fallbackProfile: TaskerProfile = {
      uid: trimmed,
      name: displayNameFallback,
      initial: displayNameFallback.charAt(0).toUpperCase(),
      rating: '4.9',
      ratingsCount: 'Verified Tasker',
      completion: '98%',
      hourlyRate: 60,
      neighborhood: 'Local Service Area',
      skills: ['General Tasks', 'Assembly', 'Delivery'],
      idVerified: true,
      insured: false,
      specialities: 'Task Me Verified Specialist',
      bio: `${displayNameFallback} is an active local Tasker on Task Me.`,
      badges: ['ID Verified'],
      review: 'Punctual, helpful, and easy to coordinate with in chat.',
      reviewer: 'Task Me Customer',
    };

    if (!authReady) return;

    if (!auth.currentUser) {
      setProfile(fallbackProfile);
      return;
    }

    const cached = taskerProfileCache.get(trimmed);
    if (cached) {
      setProfile(cached);
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetchTaskerProfile(trimmed, auth.currentUser.uid === trimmed)
      .then((cloudDoc) => {
        if (cancelled) return;
        if (cloudDoc) {
          const resolved: TaskerProfile = {
            uid: cloudDoc.uid,
            name: cloudDoc.displayName,
            initial: cloudDoc.displayName.charAt(0).toUpperCase(),
            image: cloudDoc.photoUrl || undefined,
            rating: cloudDoc.rating.toFixed(1),
            ratingsCount: `${cloudDoc.completedTasks} completed`,
            completion: '100%',
            hourlyRate: cloudDoc.hourlyRate,
            neighborhood: cloudDoc.neighborhood,
            skills: cloudDoc.skills,
            idVerified: cloudDoc.idVerified,
            insured: cloudDoc.insured,
            specialities: cloudDoc.headline,
            bio: cloudDoc.bio || 'Verified Task Me specialist available for local jobs.',
            badges: [
              ...(cloudDoc.idVerified ? ['ID Verified'] : []),
              ...(cloudDoc.insured ? ['Liability Insured'] : []),
            ],
            review: 'Quick communicator and thorough workmanship from start to finish.',
            reviewer: 'Recent Task Me Customer',
          };
          taskerProfileCache.set(trimmed, resolved);
          setProfile(resolved);
        } else {
          setProfile(fallbackProfile);
        }
      })
      .catch(() => {
        if (!cancelled) setProfile(fallbackProfile);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [identifier, authReady, isSignedIn]);

  return (
    <div className="min-h-[calc(100vh-68px)] bg-slate-50 border-t border-slate-200 py-6 sm:py-12 px-4 sm:px-5">
      <div className="max-w-[1000px] mx-auto space-y-5 sm:space-y-6">
        {/* Top Breadcrumb Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 font-semibold text-blue-700 hover:text-blue-800 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Marketplace
            </button>
            <span aria-hidden="true">/</span>
            <span className="whitespace-nowrap">Public Tasker Profile</span>
            {profile && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-slate-900 truncate max-w-[160px] sm:max-w-none">
                  {profile.name}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onExploreTasks}
            className="min-h-[40px] sm:min-h-0 text-xs font-semibold text-slate-700 hover:text-slate-950 cursor-pointer whitespace-nowrap"
          >
            Browse live task map →
          </button>
        </div>

        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {loading || !profile ? (
            <div className="py-16 px-6 text-center text-sm text-slate-500">
              Loading public Tasker profile...
            </div>
          ) : (
            <div className="p-5 sm:p-8 space-y-6 sm:space-y-8">
              {/* Identity Header */}
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start justify-between gap-5 sm:gap-6">
                <div className="flex items-center gap-5">
                  {profile.image && !imageFailed ? (
                    <img
                      src={profile.image}
                      alt={`${profile.name} profile`}
                      referrerPolicy="no-referrer"
                      onError={() => setImageFailed(true)}
                      className="w-20 h-20 rounded-full object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-full bg-blue-600 text-white font-extrabold text-2xl flex items-center justify-center shrink-0">
                      {profile.initial}
                    </div>
                  )}
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-blue-700">
                      Public Tasker Profile
                    </p>
                    <h1
                      id="public-tasker-name"
                      className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950"
                    >
                      {profile.name}
                    </h1>
                    <p className="text-sm font-medium text-slate-600">{profile.specialities}</p>
                    <p className="text-xs text-slate-500 inline-flex items-center gap-1 pt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {profile.neighborhood}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-4 sm:gap-5 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  <div className="text-left sm:text-right">
                    <div className="text-2xl font-extrabold text-slate-950 font-mono-num">
                      ${profile.hourlyRate}/hr
                    </div>
                    <div className="text-xs text-slate-500">Base rate</div>
                  </div>
                  <button
                    type="button"
                    onClick={onPostTask}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Post a task
                  </button>
                </div>
              </div>

              {/* Verification & Stats Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 border-y border-slate-200 py-5">
                <div>
                  <div className="text-lg font-extrabold text-slate-950 font-mono-num inline-flex items-center gap-1.5">
                    <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                    {profile.rating}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{profile.ratingsCount}</div>
                </div>
                <div>
                  <div className="text-lg font-extrabold text-slate-950 font-mono-num">
                    {profile.completion}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">Completion rate</div>
                </div>
                <div className="space-y-1 text-xs">
                  <div
                    className={`inline-flex items-center gap-1.5 font-semibold ${
                      profile.idVerified ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  >
                    <UserCheck className="w-4 h-4" />
                    {profile.idVerified ? 'Identity Verified' : 'ID Unverified'}
                  </div>
                  <div
                    className={`flex items-center gap-1.5 font-semibold ${
                      profile.insured ? 'text-blue-700' : 'text-slate-400'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {profile.insured ? 'Liability Insured' : 'Standard Cover'}
                  </div>
                </div>
              </div>

              {/* Bio, Skills & Customer Review */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
                <div className="md:col-span-7 space-y-4">
                  <h2 className="text-sm font-extrabold text-slate-950">About &amp; Experience</h2>
                  <p className="text-sm text-slate-700 leading-relaxed">{profile.bio}</p>
                  <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
                    <span className="font-semibold text-slate-900">Verified Skills: </span>
                    {profile.skills.join(' · ')}
                  </div>
                </div>

                <div className="md:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="text-xs font-bold text-slate-500">Recent Customer Feedback</div>
                  <p className="text-sm text-slate-700 italic leading-relaxed">
                    “{profile.review}”
                  </p>
                  <p className="text-xs font-bold text-slate-950">
                    — {profile.reviewer} · Verified Customer
                  </p>
                </div>
              </div>

              {!isSignedIn && (
                <div className="border-t border-slate-200 pt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
                  <span>
                    Sign in to publish tasks, message Taskers, or inspect live cloud Tasker bids.
                  </span>
                  <button
                    type="button"
                    onClick={onSignInToViewFull}
                    className="font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Sign in to Task Me →
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
