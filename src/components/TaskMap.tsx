import { useEffect, useMemo, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  AdvancedMarkerAnchorPoint,
  Circle,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { AlertCircle, LocateFixed, MapPin, Navigation } from 'lucide-react';
import type { TaskItem, UserLocation } from '../types/marketplace';
import { METRO_PRESETS, calculateDistanceMiles } from '../data/marketplaceData';

interface TaskMapProps {
  tasks: TaskItem[];
  userLocation: UserLocation;
  radiusMiles: number;
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onOpenTaskDetail: (taskId: string) => void;
  onChangeUserLocation: (loc: UserLocation) => void;
  onLocateMe: () => void;
  isLocating: boolean;
  onChangeRadius: (miles: number) => void;
}

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
const Z_INDEX_SELECTED = 1000;
const Z_INDEX_HOVER = 999;

function getZoomForRadius(radiusMiles: number): number {
  if (radiusMiles <= 3) return 13;
  if (radiusMiles <= 5) return 12;
  if (radiusMiles <= 15) return 11;
  return 10;
}

function MapCameraSync({
  lat,
  lng,
  radiusMiles,
}: {
  lat: number;
  lng: number;
  radiusMiles: number;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.panTo({ lat, lng });
    map.setZoom(getZoomForRadius(radiusMiles));
  }, [map, lat, lng, radiusMiles]);

  return null;
}

function UserLocationMarker({
  userLocation,
}: {
  userLocation: UserLocation;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(false);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: userLocation.lat, lng: userLocation.lng }}
        anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
        zIndex={900}
        title={`Your location: ${userLocation.label}`}
        onClick={() => setInfoOpen((prev) => !prev)}
      >
        <div className="user-location-pin" />
      </AdvancedMarker>
      {infoOpen && marker && (
        <InfoWindow
          anchor={marker}
          onCloseClick={() => setInfoOpen(false)}
          maxWidth={220}
        >
          <div className="text-xs leading-relaxed pr-1">
            <div className="font-bold text-slate-950 mb-0.5">Your Location</div>
            <div className="text-slate-600">{userLocation.label}</div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function TaskPriceMarker({
  task,
  userLat,
  userLng,
  isSelected,
  isHovered,
  zIndex,
  onHover,
  onSelect,
  onOpenDetail,
}: {
  task: TaskItem;
  userLat: number;
  userLng: number;
  isSelected: boolean;
  isHovered: boolean;
  zIndex: number;
  onHover: (taskId: string | null) => void;
  onSelect: (taskId: string) => void;
  onOpenDetail: (taskId: string) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [dismissedForId, setDismissedForId] = useState<string | null>(null);

  useEffect(() => {
    if (!isSelected) {
      setDismissedForId(null);
    }
  }, [isSelected]);

  const showInfo = isSelected && dismissedForId !== task.id && Boolean(marker);
  const dist = calculateDistanceMiles(userLat, userLng, task.lat, task.lng);
  const statusLabel =
    task.escrowStatus === 'held'
      ? 'In Escrow'
      : task.escrowStatus === 'released'
      ? 'Completed'
      : 'Open';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: task.lat, lng: task.lng }}
        anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
        zIndex={isSelected ? Z_INDEX_SELECTED : isHovered ? Z_INDEX_HOVER : zIndex}
        title={`${task.title} — $${task.budget}`}
        onClick={() => {
          setDismissedForId(null);
          onSelect(task.id);
        }}
        onMouseEnter={() => onHover(task.id)}
        onMouseLeave={() => onHover(null)}
      >
        <div
          className={`task-price-marker status-${task.escrowStatus} ${
            isSelected ? 'is-active' : ''
          }`}
        >
          ${task.budget}
        </div>
      </AdvancedMarker>

      {showInfo && marker && (
        <InfoWindow
          anchor={marker}
          onCloseClick={() => setDismissedForId(task.id)}
          maxWidth={270}
        >
          <div className="min-w-[210px] pr-1">
            <div className="text-[11px] font-semibold text-slate-500 mb-1">
              {task.category} · {dist} mi away · {statusLabel}
            </div>
            <div className="text-sm font-bold text-slate-950 leading-snug mb-2">
              {task.title}
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-base font-extrabold text-slate-950 font-mono-num">
                ${task.budget}
              </span>
              <button
                type="button"
                onClick={() => onOpenDetail(task.id)}
                className="bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Open Chat &amp; Escrow
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function GoogleTaskMapCanvas({
  tasks,
  userLocation,
  radiusMiles,
  selectedTaskId,
  onSelectTask,
  onOpenTaskDetail,
}: {
  tasks: TaskItem[];
  userLocation: UserLocation;
  radiusMiles: number;
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onOpenTaskDetail: (taskId: string) => void;
}) {
  const status = useApiLoadingStatus();
  const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null);

  const sortedTasks = useMemo(() => {
    return [...tasks]
      .sort((a, b) => b.lat - a.lat)
      .map((task, idx) => ({ task, baseZIndex: 100 + idx }));
  }, [tasks]);

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-50 p-6 text-center gap-2">
        <AlertCircle className="w-7 h-7 text-amber-600" />
        <p className="text-sm font-semibold text-slate-900">Unable to load Google Maps</p>
        <p className="text-xs text-slate-600 max-w-sm">
          Please check your network connection, API key restrictions, or quota and reload the page.
        </p>
      </div>
    );
  }

  return (
    <GoogleMap
      defaultCenter={{ lat: userLocation.lat, lng: userLocation.lng }}
      defaultZoom={getZoomForRadius(radiusMiles)}
      mapId="DEMO_MAP_ID"
      gestureHandling="greedy"
      streetViewControl={false}
      mapTypeControl={false}
      fullscreenControl={true}
      zoomControl={true}
      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
      className="w-full h-full"
    >
      <MapCameraSync
        lat={userLocation.lat}
        lng={userLocation.lng}
        radiusMiles={radiusMiles}
      />

      <Circle
        center={{ lat: userLocation.lat, lng: userLocation.lng }}
        radius={radiusMiles * 1609.34}
        strokeColor="#0066ff"
        strokeOpacity={0.45}
        strokeWeight={1.5}
        fillColor="#0066ff"
        fillOpacity={0.06}
        clickable={false}
      />

      <UserLocationMarker userLocation={userLocation} />

      {sortedTasks.map(({ task, baseZIndex }) => (
        <TaskPriceMarker
          key={task.id}
          task={task}
          userLat={userLocation.lat}
          userLng={userLocation.lng}
          isSelected={task.id === selectedTaskId}
          isHovered={task.id === hoveredTaskId}
          zIndex={baseZIndex}
          onHover={setHoveredTaskId}
          onSelect={onSelectTask}
          onOpenDetail={onOpenTaskDetail}
        />
      ))}
    </GoogleMap>
  );
}

export default function TaskMap({
  tasks,
  userLocation,
  radiusMiles,
  selectedTaskId,
  onSelectTask,
  onOpenTaskDetail,
  onChangeUserLocation,
  onLocateMe,
  isLocating,
  onChangeRadius,
}: TaskMapProps) {
  return (
    <div className="flex flex-col border border-slate-200 rounded-xl bg-white overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-slate-50">
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="text-sm font-semibold text-slate-900 truncate">
            Near {userLocation.label}
          </span>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            · {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'} shown
          </span>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            aria-label="Select metro area"
            value={userLocation.isLiveGps ? 'custom' : userLocation.label}
            onChange={(e) => {
              const found = METRO_PRESETS.find((m) => m.label === e.target.value);
              if (found) onChangeUserLocation(found);
            }}
            className="w-full sm:w-auto min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {userLocation.isLiveGps && <option value="custom">Current GPS</option>}
            {METRO_PRESETS.map((metro) => (
              <option key={metro.label} value={metro.label}>
                {metro.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Search radius"
            value={radiusMiles}
            onChange={(e) => onChangeRadius(Number(e.target.value))}
            className="w-full sm:w-auto min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value={3}>Within 3 mi</option>
            <option value={5}>Within 5 mi</option>
            <option value={15}>Within 15 mi</option>
            <option value={30}>Within 30 mi</option>
          </select>

          <button
            type="button"
            onClick={onLocateMe}
            disabled={isLocating}
            className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {isLocating ? (
              <Navigation className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <LocateFixed className="w-3.5 h-3.5" />
            )}
            {isLocating ? 'Locating...' : 'Near me'}
          </button>
        </div>
      </div>

      <div className="relative w-full h-[360px] sm:h-[460px] lg:h-[540px] bg-slate-100">
        {MAPS_API_KEY ? (
          <APIProvider
            apiKey={MAPS_API_KEY}
            libraries={['marker']}
            language="en"
            region="US"
          >
            <GoogleTaskMapCanvas
              tasks={tasks}
              userLocation={userLocation}
              radiusMiles={radiusMiles}
              selectedTaskId={selectedTaskId}
              onSelectTask={onSelectTask}
              onOpenTaskDetail={onOpenTaskDetail}
            />
          </APIProvider>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-slate-50 p-6 text-center gap-2">
            <MapPin className="w-7 h-7 text-slate-400" />
            <p className="text-sm font-semibold text-slate-900">Google Maps API key not loaded</p>
            <p className="text-xs text-slate-600 max-w-sm">
              Set <code className="font-mono-num">VITE_GOOGLE_MAPS_API_KEY</code> in your environment
              to display the interactive neighborhood map.
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-200 bg-white text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
            Open for offers
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
            Held in Escrow
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
            Completed &amp; Released
          </span>
        </div>
        <span className="text-slate-500">Click any price pin to inspect or negotiate</span>
      </div>
    </div>
  );
}
