'use client';

import { useCallback, useEffect, useRef } from 'react';
import {
  StationShell,
  type StationRenderContext,
} from '@/components/station/StationShell';
import type { StationSessionHandle } from '@/lib/lifecycle/station-lifecycle';
import { getStationById, type StationId } from '@/lib/stations';

interface StationPlaceholderProps {
  stationId: StationId;
}

export function StationPlaceholder({ stationId }: StationPlaceholderProps) {
  const station = getStationById(stationId);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderStateRef = useRef<{
    displayMode: StationRenderContext['displayMode'];
    blackoutMaskEnabled: boolean;
    blackoutPaddingPx: number;
    mirror: boolean;
  }>({
    displayMode: 'ipad',
    blackoutMaskEnabled: station.defaultBlackoutEnabled,
    blackoutPaddingPx: 12,
    mirror: true,
  });

  const handleStart = useCallback(
    (session: StationSessionHandle) => {
      let running = true;
      let rafId = 0;

      const draw = (timeMs: number) => {
        if (!running || session.signal.aborted) return;

        const canvas = canvasRef.current;
        if (canvas) {
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
          const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }

          const ctx = canvas.getContext('2d');
          if (ctx) {
            const {
              displayMode,
              blackoutMaskEnabled,
              blackoutPaddingPx,
              mirror,
            } = renderStateRef.current;
            const t = timeMs * 0.001;

            ctx.save();
            ctx.fillStyle = displayMode === 'projector' ? '#000000' : '#08090d';
            ctx.fillRect(0, 0, width, height);

            if (mirror) {
              ctx.translate(width, 0);
              ctx.scale(-1, 1);
            }

            const cx = Math.round(width * 0.5 + Math.cos(t * 0.9) * width * 0.14);
            const cy = Math.round(height * 0.5 + Math.sin(t * 1.1) * height * 0.1);
            const radius = Math.round(Math.min(width, height) * 0.24);

            const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
            grad.addColorStop(0, `${station.accentHex}cc`);
            grad.addColorStop(0.45, `${station.accentHex}38`);
            grad.addColorStop(1, `${station.accentHex}00`);

            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = `${station.accentHex}66`;
            ctx.lineWidth = Math.max(1.5, dpr * 1.5);
            for (let ring = 0; ring < 2; ring += 1) {
              const r = Math.round(
                radius * (0.55 + ring * 0.35 + 0.08 * Math.sin(t * 1.6 + ring))
              );
              ctx.beginPath();
              ctx.arc(Math.round(width * 0.5), Math.round(height * 0.5), r, 0, Math.PI * 2);
              ctx.stroke();
            }

            ctx.restore();

            if (
              displayMode === 'projector' &&
              station.supportsBlackout &&
              blackoutMaskEnabled
            ) {
              const pad = Math.round(blackoutPaddingPx * dpr);
              const bw = Math.round(Math.min(width, height) * 0.24) + pad * 2;
              const bh = Math.round(height * 0.56) + pad * 2;
              const bx = Math.round((width - bw) * 0.5);
              const by = Math.round(height - bh);
              ctx.fillStyle = '#000000';
              ctx.fillRect(bx, by, bw, bh);
            }
          }
        }

        rafId = window.requestAnimationFrame(draw);
      };

      rafId = window.requestAnimationFrame(draw);
      session.registerTeardown(() => {
        running = false;
        window.cancelAnimationFrame(rafId);
      });
    },
    [station.accentHex, station.supportsBlackout]
  );

  return (
    <StationShell station={station} onStart={handleStart}>
      {(ctx) => (
        <PlaceholderStage
          context={ctx}
          canvasRef={canvasRef}
          renderStateRef={renderStateRef}
        />
      )}
    </StationShell>
  );
}

function PlaceholderStage({
  context,
  canvasRef,
  renderStateRef,
}: {
  context: StationRenderContext;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  renderStateRef: React.MutableRefObject<{
    displayMode: StationRenderContext['displayMode'];
    blackoutMaskEnabled: boolean;
    blackoutPaddingPx: number;
    mirror: boolean;
  }>;
}) {
  useEffect(() => {
    renderStateRef.current = {
      displayMode: context.displayMode,
      blackoutMaskEnabled: context.calibration.blackoutMaskEnabled,
      blackoutPaddingPx: context.calibration.blackoutPaddingPx,
      mirror: context.calibration.mirror,
    };
  }, [
    context.displayMode,
    context.calibration.blackoutMaskEnabled,
    context.calibration.blackoutPaddingPx,
    context.calibration.mirror,
    renderStateRef,
  ]);

  return (
    <canvas
      ref={(node) => {
        canvasRef.current = node;
        context.bindWebGLCanvas(node);
      }}
      data-testid="station-stage-canvas"
      className="block h-full w-full"
    />
  );
}
