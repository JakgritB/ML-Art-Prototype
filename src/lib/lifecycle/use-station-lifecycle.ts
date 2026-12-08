'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import {
  StationCoordinator,
  StationLifecycleController,
  type StationLifecycleSnapshot,
  type StationSessionHandle,
  type StationStartFn,
} from './station-lifecycle';

export interface UseStationLifecycleOptions {
  coordinator?: StationCoordinator;
}

export interface UseStationLifecycleResult {
  snapshot: StationLifecycleSnapshot;
  session: StationSessionHandle | null;
  start: (startFn?: StationStartFn) => Promise<void>;
  resume: (startFn?: StationStartFn) => Promise<void>;
  stop: () => void;
  notifyWebGLContextLost: () => void;
  bindWebGLCanvas: (canvas: HTMLCanvasElement | null) => void;
}

export function useStationLifecycle(
  stationId: string,
  options: UseStationLifecycleOptions = {}
): UseStationLifecycleResult {
  const controllerRef = useRef<StationLifecycleController | null>(null);
  if (
    !controllerRef.current ||
    controllerRef.current.stationId !== stationId
  ) {
    controllerRef.current?.stop();
    controllerRef.current = new StationLifecycleController(stationId, {
      coordinator: options.coordinator,
    });
  }
  const controller = controllerRef.current;

  const snapshot = useSyncExternalStore(
    useCallback((listener) => controller.subscribe(listener), [controller]),
    useCallback(() => controller.getSnapshot(), [controller]),
    useCallback(() => controller.getSnapshot(), [controller])
  );

  const canvasCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onVisibilityChange = () => {
      controller.handleVisibilityChange(document.visibilityState);
    };
    const onPageHide = () => {
      controller.stop();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      canvasCleanupRef.current?.();
      canvasCleanupRef.current = null;
      controller.stop();
    };
  }, [controller]);

  const bindWebGLCanvas = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      canvasCleanupRef.current?.();
      canvasCleanupRef.current = null;
      if (!canvas) return;

      const onContextLost = (event: Event) => {
        event.preventDefault();
        controller.handleWebGLContextLost();
      };
      canvas.addEventListener('webglcontextlost', onContextLost);
      canvasCleanupRef.current = () => {
        canvas.removeEventListener('webglcontextlost', onContextLost);
      };
    },
    [controller]
  );

  const start = useCallback(
    (startFn?: StationStartFn) => controller.start(startFn),
    [controller]
  );
  const resume = useCallback(
    (startFn?: StationStartFn) => controller.resume(startFn),
    [controller]
  );
  const stop = useCallback(() => controller.stop(), [controller]);
  const notifyWebGLContextLost = useCallback(
    () => controller.handleWebGLContextLost(),
    [controller]
  );

  return {
    snapshot,
    session: controller.getActiveSession(),
    start,
    resume,
    stop,
    notifyWebGLContextLost,
    bindWebGLCanvas,
  };
}
