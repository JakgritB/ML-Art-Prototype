'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  FlipHorizontal2,
  HelpCircle,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  Projector,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Tablet,
  UserX,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useReducer, useState } from 'react';
import { QuickGuide } from '@/components/station/QuickGuide';
import {
  BLACKOUT_PADDING_MAX,
  BLACKOUT_PADDING_MIN,
  createInitialDisplayModeState,
  displayModeReducer,
  isCalibrationShortcutKey,
  type DisplayMode,
  type PreferredFacingMode,
  type ProjectorCalibration,
} from '@/lib/display-mode/display-mode';
import { primeSessionMediaPermissions } from '@/lib/lifecycle/permission-primer';
import {
  StationCoordinator,
  type StationLifecyclePhase,
  type StationSessionHandle,
  type StationStartFn,
} from '@/lib/lifecycle/station-lifecycle';
import { useStationLifecycle } from '@/lib/lifecycle/use-station-lifecycle';
import type { StationDefinition } from '@/lib/stations';

export interface StationRenderContext {
  readonly phase: StationLifecyclePhase;
  readonly displayMode: DisplayMode;
  readonly pureBlackBackdrop: boolean;
  readonly controlsVisible: boolean;
  readonly preferredFacingMode: PreferredFacingMode;
  readonly calibration: ProjectorCalibration;
  readonly session: StationSessionHandle | null;
  readonly start: (startFn?: StationStartFn) => Promise<void>;
  readonly stop: () => void;
  readonly bindWebGLCanvas: (canvas: HTMLCanvasElement | null) => void;
  readonly notifyWebGLContextLost: () => void;
}

export type StationSlot =
  | ReactNode
  | ((context: StationRenderContext) => ReactNode);

export interface DemoFallbackAction {
  readonly label: string;
  readonly onSelect: () => void;
}

export interface StationShellProps {
  station: StationDefinition;
  onStart?: StationStartFn;
  coordinator?: StationCoordinator;
  topBarExtras?: StationSlot;
  bottomBar?: StationSlot;
  settingsExtras?: StationSlot;
  projectorCalibrationExtras?: StationSlot;
  demoFallbackAction?: DemoFallbackAction;
  children: StationSlot;
}

function renderSlot(slot: StationSlot | undefined, ctx: StationRenderContext): ReactNode {
  if (typeof slot === 'function') {
    return slot(ctx);
  }
  return slot ?? null;
}

export function StationShell({
  station,
  onStart,
  coordinator,
  topBarExtras,
  bottomBar,
  settingsExtras,
  projectorCalibrationExtras,
  demoFallbackAction,
  children,
}: StationShellProps) {
  const lifecycle = useStationLifecycle(station.id, { coordinator });
  const [infoOpen, setInfoOpen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [lastInteraction, setLastInteraction] = useState(0);
  const [displayState, dispatchDisplay] = useReducer(
    displayModeReducer,
    {
      supportsBlackout: station.supportsBlackout,
      defaultBlackoutEnabled: station.defaultBlackoutEnabled,
    },
    createInitialDisplayModeState
  );

  useEffect(() => {
    if (lifecycle.snapshot.phase !== 'active' || infoOpen || displayState.calibrationOpen) return;
    const timer = window.setTimeout(() => setControlsVisible(false), 5000);
    return () => window.clearTimeout(timer);
  }, [lifecycle.snapshot.phase, infoOpen, displayState.calibrationOpen, lastInteraction]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        isCalibrationShortcutKey({
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          targetTagName: target?.tagName,
          targetIsContentEditable: target?.isContentEditable,
        })
      ) {
        event.preventDefault();
        dispatchDisplay({ type: 'TOGGLE_CALIBRATION' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [displayState.displayMode]);

  useEffect(() => {
    const onFullscreenChange = () => {
      dispatchDisplay({
        type: 'SET_FULLSCREEN',
        fullscreen: Boolean(document.fullscreenElement),
      });
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () =>
      document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const isCurrentlyFullscreen =
      Boolean(document.fullscreenElement) || displayState.calibration.fullscreen;

    if (isCurrentlyFullscreen) {
      if (typeof document.exitFullscreen === 'function' && document.fullscreenElement) {
        void Promise.resolve(document.exitFullscreen()).catch(() => {});
      }
      dispatchDisplay({ type: 'SET_FULLSCREEN', fullscreen: false });
      return;
    }

    const root = document.documentElement;
    if (typeof root.requestFullscreen === 'function') {
      void Promise.resolve(root.requestFullscreen()).catch(() => {});
    }
    dispatchDisplay({ type: 'SET_FULLSCREEN', fullscreen: true });
  }, [displayState.calibration.fullscreen]);

  const handleStart = useCallback(() => {
    void lifecycle.start(async (session) => {
      await primeSessionMediaPermissions({
        facingMode: displayState.preferredFacingMode,
      });
      if (session.signal.aborted) return;
      if (onStart) {
        await onStart(session);
      }
    });
  }, [displayState.preferredFacingMode, lifecycle, onStart]);

  const handleResume = useCallback(() => {
    void lifecycle.resume(onStart);
  }, [lifecycle, onStart]);

  const chromeVisible = lifecycle.snapshot.phase !== 'active' || controlsVisible;

  const renderContext: StationRenderContext = {
    phase: lifecycle.snapshot.phase,
    displayMode: displayState.displayMode,
    pureBlackBackdrop: displayState.pureBlackBackdrop,
    controlsVisible: chromeVisible,
    preferredFacingMode: displayState.preferredFacingMode,
    calibration: displayState.calibration,
    session: lifecycle.session,
    start: lifecycle.start,
    stop: lifecycle.stop,
    bindWebGLCanvas: lifecycle.bindWebGLCanvas,
    notifyWebGLContextLost: lifecycle.notifyWebGLContextLost,
  };

  const renderedTopExtras = renderSlot(topBarExtras, renderContext);
  const renderedBottomBar = renderSlot(bottomBar, renderContext);
  const renderedSettingsExtras = renderSlot(
    settingsExtras ?? projectorCalibrationExtras,
    renderContext
  );

  return (
    <div
      data-station-shell={station.id}
      data-display-mode={displayState.displayMode}
      data-lifecycle-phase={lifecycle.snapshot.phase}
      onPointerDownCapture={() => { setControlsVisible(true); setLastInteraction(value => value + 1); }}
      className="relative h-dvh w-full overflow-hidden text-zinc-100 select-none"
      style={{
        backgroundColor: displayState.pureBlackBackdrop ? '#000000' : '#08090d',
      }}
    >
      {/* Full-viewport interactive stage (90%+ unobstructed) */}
      <div className="absolute inset-0">
        {renderSlot(children, renderContext)}
      </div>

      {/* Floating glass top controls */}
      {chromeVisible && (
        <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-2 p-3 sm:p-4">
          <div className="pointer-events-auto flex items-center gap-2">
            <Link
              href="/"
              onClick={() => lifecycle.stop()}
              aria-label="กลับหน้าหลัก"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-white/12 bg-black/55 px-3.5 text-sm font-medium text-zinc-100 backdrop-blur-md transition hover:border-white/25 hover:bg-black/75"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Puppydoo Puppa</span>
            </Link>

            <div className="inline-flex h-10 items-center gap-2 rounded-full border border-white/10 bg-black/45 px-3.5 backdrop-blur-md">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: station.accentHex }}
              />
              <span className="text-sm font-semibold text-white">
                {station.titleTh}
              </span>
              <span className="hidden text-[11px] font-medium tracking-[0.16em] text-zinc-400 uppercase md:inline">
                {station.subtitleEn}
              </span>
            </div>
          </div>

          {/* Prominent Top-Center Quick Guide Capsule */}
          <div className="pointer-events-auto sm:absolute sm:left-1/2 sm:-translate-x-1/2">
            <button
              type="button"
              aria-label="วิธีเล่น"
              aria-expanded={infoOpen}
              onClick={() => setInfoOpen((prev) => !prev)}
              className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-xs font-semibold tracking-wide backdrop-blur-md transition ${
                infoOpen
                  ? 'border-white/40 bg-white text-zinc-950 shadow-[0_0_24px_rgba(255,255,255,0.25)]'
                  : 'border-white/25 bg-black/70 text-white shadow-[0_0_20px_rgba(0,0,0,0.4)] hover:border-white/40 hover:bg-black/85'
              }`}
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              <span>วิธีเล่น</span>
            </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            {renderedTopExtras}

            <div
              role="group"
              aria-label="Display Mode"
              className="inline-flex h-10 items-center rounded-full border border-white/12 bg-black/55 p-1 backdrop-blur-md"
            >
              <button
                type="button"
                aria-pressed={displayState.displayMode === 'ipad'}
                onClick={() =>
                  dispatchDisplay({ type: 'SET_DISPLAY_MODE', mode: 'ipad' })
                }
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                  displayState.displayMode === 'ipad'
                    ? 'bg-white text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Tablet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Camera Mode</span>
              </button>
              <button
                type="button"
                aria-pressed={displayState.displayMode === 'projector'}
                onClick={() => {
                  setInfoOpen(false);
                  dispatchDisplay({
                    type: 'SET_DISPLAY_MODE',
                    mode: 'projector',
                  });
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                  displayState.displayMode === 'projector'
                    ? 'bg-white text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Projector className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Projector Mode</span>
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Reopenable SVG Quick Guide overlay (from top-center วิธีเล่น capsule) */}
      {infoOpen && lifecycle.snapshot.phase !== 'idle' && (
        <QuickGuide
          station={station}
          mode="overlay"
          onDismiss={() => setInfoOpen(false)}
        />
      )}

      {/* Discreet Projector Mode corner tap hotspot when chrome is auto-hidden */}
      {displayState.displayMode === 'projector' &&
        !displayState.calibrationOpen &&
        !chromeVisible && (
        <button
          type="button"
          aria-label="เปิดตั้งค่าสเตชัน"
          onClick={() => dispatchDisplay({ type: 'TOGGLE_CALIBRATION' })}
          className="fixed top-0 right-0 z-30 flex h-14 w-14 items-center justify-center rounded-bl-2xl text-zinc-500 opacity-0 transition hover:bg-white/10 hover:opacity-40 focus-visible:opacity-80 focus-visible:outline-2 focus-visible:outline-white"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      )}

      {/* Unified Station Settings Drawer (usable in both Camera Mode and Projector Mode) */}
      {displayState.calibrationOpen && (
        <aside
          role="dialog"
          aria-label="ตั้งค่าสเตชัน"
          className="fixed right-4 bottom-20 z-40 flex max-h-[calc(100dvh-7rem)] w-80 max-w-[calc(100vw-2rem)] flex-col gap-4 overflow-y-auto rounded-3xl border border-white/15 bg-[#0c0d12]/95 p-5 text-sm text-zinc-100 shadow-2xl backdrop-blur-xl"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-zinc-300" aria-hidden="true" />
              <span className="font-semibold text-white">ตั้งค่าสเตชัน</span>
            </div>
            <button
              type="button"
              aria-label="ปิดตั้งค่าสเตชัน"
              onClick={() =>
                dispatchDisplay({ type: 'SET_CALIBRATION_OPEN', open: false })
              }
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.05] text-zinc-300 transition hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col gap-3.5">
            {displayState.displayMode === 'projector' && station.supportsBlackout && (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-zinc-200">
                    <UserX className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                    <span>Actor Blackout Mask</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-label="Actor Blackout Mask"
                    aria-checked={displayState.calibration.blackoutMaskEnabled}
                    onClick={() =>
                      dispatchDisplay({
                        type: 'SET_BLACKOUT_MASK',
                        enabled: !displayState.calibration.blackoutMaskEnabled,
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                      displayState.calibration.blackoutMaskEnabled
                        ? 'bg-sky-400'
                        : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-zinc-950 transition-transform ${
                        displayState.calibration.blackoutMaskEnabled
                          ? 'translate-x-6'
                          : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <label className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-zinc-300">
                    <span>Blackout Padding</span>
                    <span className="font-mono text-zinc-100">
                      {displayState.calibration.blackoutPaddingPx} px
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Blackout Padding"
                    min={BLACKOUT_PADDING_MIN}
                    max={BLACKOUT_PADDING_MAX}
                    step={1}
                    value={displayState.calibration.blackoutPaddingPx}
                    onChange={(event) =>
                      dispatchDisplay({
                        type: 'SET_BLACKOUT_PADDING',
                        paddingPx: Number(event.target.value),
                      })
                    }
                    className="h-2 w-full cursor-pointer accent-sky-400"
                  />
                </label>
              </>
            )}

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-zinc-200">
                <FlipHorizontal2
                  className="h-4 w-4 text-zinc-400"
                  aria-hidden="true"
                />
                <span>Mirror</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Mirror"
                aria-checked={displayState.calibration.mirror}
                onClick={() =>
                  dispatchDisplay({
                    type: 'SET_MIRROR',
                    mirror: !displayState.calibration.mirror,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                  displayState.calibration.mirror ? 'bg-sky-400' : 'bg-zinc-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-zinc-950 transition-transform ${
                    displayState.calibration.mirror
                      ? 'translate-x-6'
                      : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3 text-xs font-medium text-zinc-100 transition hover:border-white/25 hover:bg-white/12"
            >
              {displayState.calibration.fullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {displayState.calibration.fullscreen
                  ? 'Exit Fullscreen'
                  : 'Fullscreen'}
              </span>
            </button>

            {renderedSettingsExtras && (
              <div className="border-t border-white/10 pt-3">
                {renderedSettingsExtras}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={() =>
                dispatchDisplay({
                  type: 'SET_DISPLAY_MODE',
                  mode: displayState.displayMode === 'projector' ? 'ipad' : 'projector',
                })
              }
              className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200"
            >
              {displayState.displayMode === 'projector' ? (
                <>
                  <Tablet className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Camera Mode</span>
                </>
              ) : (
                <>
                  <Projector className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Projector Mode</span>
                </>
              )}
            </button>
            <Link
              href="/"
              onClick={() => lifecycle.stop()}
              aria-label="กลับหน้าหลัก"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-3 text-xs font-medium text-zinc-200 transition hover:bg-white/12"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hub</span>
            </Link>
          </div>
        </aside>
      )}

      {/* Entry Visual SVG Quick Guide (dismissing starts the Station immediately) */}
      {lifecycle.snapshot.phase === 'idle' && (
        <QuickGuide
          station={station}
          mode="entry"
          onDismiss={handleStart}
        />
      )}

      {/* Starting transition indicator */}
      {lifecycle.snapshot.phase === 'starting' && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-[#08090d]/70 backdrop-blur-sm">
          <div className="inline-flex items-center gap-3 rounded-full border border-white/12 bg-black/70 px-5 py-3 text-sm font-medium text-zinc-100">
            <Loader2 className="h-4 w-4 animate-spin text-sky-400" aria-hidden="true" />
            <span>กำลังเตรียมสเตชัน</span>
          </div>
        </div>
      )}

      {/* Paused overlay (visibilitychange or WebGL context loss) */}
      {lifecycle.snapshot.phase === 'paused' && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/82 px-6 backdrop-blur-md">
          <div className="flex w-full max-w-xs flex-col items-center gap-5 rounded-3xl border border-white/12 bg-[#11131b]/95 p-6 text-center shadow-2xl">
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-semibold text-white">หยุดพักชั่วคราว</h2>
              <span className="text-xs text-zinc-400">
                {lifecycle.snapshot.pauseReason === 'webgl-context-lost'
                  ? 'การเชื่อมต่อกราฟิกถูกพักไว้ แตะเพื่อกู้คืน'
                  : 'แตะเพื่อเปิดใช้งานต่อจากจุดเดิม'}
              </span>
            </div>

            <button
              type="button"
              onClick={handleResume}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-100 active:scale-[0.98]"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>เริ่มต่อ</span>
            </button>
          </div>
        </div>
      )}

      {/* Error / Permission-denied recovery overlay */}
      {lifecycle.snapshot.phase === 'error' && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-[#08090d]/88 px-6 backdrop-blur-md">
          <div
            role="alert"
            className="flex w-full max-w-sm flex-col items-center gap-5 rounded-3xl border border-white/12 bg-[#12141d]/95 p-6 text-center shadow-2xl"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/25 bg-amber-400/10 text-amber-300">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>

            <div className="flex flex-col gap-1.5">
              <h2 className="text-lg font-semibold text-white">
                {lifecycle.snapshot.error?.kind === 'permission-denied'
                  ? station.startKind === 'microphone'
                    ? 'ยังไม่ได้อนุญาตกล้องหรือไมโครโฟน'
                    : 'ยังไม่ได้อนุญาตกล้อง'
                  : 'เชื่อมต่ออุปกรณ์ไม่สำเร็จ'}
              </h2>
              <p className="text-sm leading-relaxed text-zinc-400">
                {lifecycle.snapshot.error?.kind === 'permission-denied'
                  ? station.startKind === 'microphone'
                    ? 'เปิดใน Safari: แตะไอคอน aA หรือ การตั้งค่าเว็บไซต์ → อนุญาตกล้องและไมโครโฟน แล้วลองใหม่'
                    : 'เปิดใน Safari: แตะไอคอน aA หรือ การตั้งค่าเว็บไซต์ → กล้อง → อนุญาต แล้วลองใหม่'
                  : 'ตรวจสอบว่าไม่มีแอปอื่นใช้งานกล้องหรือไมโครโฟนอยู่ แล้วกดลองอีกครั้ง'}
              </p>
            </div>

            <div className="flex w-full flex-col gap-2.5">
              <button
                type="button"
                onClick={handleStart}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-100 active:scale-[0.98]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>ลองอีกครั้ง</span>
              </button>

              {demoFallbackAction && (
                <button
                  type="button"
                  onClick={demoFallbackAction.onSelect}
                  className="inline-flex h-11 w-full items-center justify-center rounded-full border border-white/15 bg-white/[0.06] px-5 text-sm font-medium text-zinc-200 transition hover:border-white/30 hover:bg-white/10"
                >
                  {demoFallbackAction.label}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Unified floating bottom bar + Station Settings button (both Display Modes) */}
      {chromeVisible && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center p-3 sm:p-4">
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2">
            {renderedBottomBar}
            <button
              type="button"
              aria-label="ตั้งค่าสเตชัน"
              aria-expanded={displayState.calibrationOpen}
              onClick={() => dispatchDisplay({ type: 'TOGGLE_CALIBRATION' })}
              className={`inline-flex h-11 items-center gap-2 rounded-full border px-4 text-xs font-semibold backdrop-blur-md transition ${
                displayState.calibrationOpen
                  ? 'border-white/35 bg-white text-zinc-950 shadow-lg'
                  : 'border-white/15 bg-black/65 text-zinc-100 hover:border-white/30 hover:bg-black/80'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>ตั้งค่า</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
