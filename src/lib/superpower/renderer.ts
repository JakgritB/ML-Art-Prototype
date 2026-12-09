import type { DisplayMode } from '@/lib/display-mode/display-mode';
import type {
  GlowPalette,
  StageRect,
  SuperpowerVfxState,
} from './vfx-engine';

export interface SuperpowerRenderContext2D {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  rotate(angle: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void;
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void;
  stroke(): void;
  fill(): void;
  drawImage(
    image: CanvasImageSource,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void;
}

export interface GlowSpriteSurface {
  readonly source: CanvasImageSource;
  readonly size: number;
  dispose(): void;
}

export type GlowSpriteFactory = (
  palette: GlowPalette,
  size: number
) => GlowSpriteSurface | null;

export interface SuperpowerRenderParams {
  readonly displayMode: DisplayMode;
  readonly width: number;
  readonly height: number;
  readonly drawRect: StageRect;
  readonly mirror: boolean;
  readonly videoSource?: CanvasImageSource | null;
}

export interface SuperpowerRendererOptions {
  spriteSize?: number;
  createSprite?: GlowSpriteFactory;
}

export interface SuperpowerRenderer {
  render(
    ctx: SuperpowerRenderContext2D,
    state: SuperpowerVfxState,
    params: SuperpowerRenderParams
  ): void;
  dispose(): void;
}

const DEFAULT_SPRITE_SIZE = 64;
const PALETTES: readonly GlowPalette[] = ['cyan', 'violet', 'amber', 'white'];

const PALETTE_STOPS: Record<
  GlowPalette,
  readonly [number, string][]
> = {
  cyan: [
    [0, 'rgba(224, 242, 254, 1)'],
    [0.24, 'rgba(56, 189, 248, 0.82)'],
    [0.58, 'rgba(14, 165, 233, 0.28)'],
    [1, 'rgba(2, 132, 199, 0)'],
  ],
  violet: [
    [0, 'rgba(250, 232, 255, 1)'],
    [0.26, 'rgba(217, 70, 239, 0.8)'],
    [0.6, 'rgba(139, 92, 246, 0.26)'],
    [1, 'rgba(91, 33, 182, 0)'],
  ],
  amber: [
    [0, 'rgba(254, 249, 195, 1)'],
    [0.26, 'rgba(251, 191, 36, 0.86)'],
    [0.58, 'rgba(249, 115, 22, 0.32)'],
    [1, 'rgba(234, 88, 12, 0)'],
  ],
  white: [
    [0, 'rgba(255, 255, 255, 1)'],
    [0.3, 'rgba(224, 242, 254, 0.72)'],
    [0.65, 'rgba(125, 211, 252, 0.18)'],
    [1, 'rgba(56, 189, 248, 0)'],
  ],
};

function createDomGlowSprite(
  palette: GlowPalette,
  size: number
): GlowSpriteSurface | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [offset, color] of PALETTE_STOPS[palette]) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return {
    source: canvas,
    size,
    dispose() {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

function drawSpriteCentered(
  ctx: SuperpowerRenderContext2D,
  sprite: GlowSpriteSurface | null | undefined,
  cx: number,
  cy: number,
  diameter: number,
  alpha: number
): void {
  if (!sprite || alpha <= 0.01 || diameter <= 1) return;
  const size = Math.max(2, Math.round(diameter));
  const x = Math.round(cx - size / 2);
  const y = Math.round(cy - size / 2);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.drawImage(sprite.source, x, y, size, size);
}

export function createSuperpowerRenderer(
  options: SuperpowerRendererOptions = {}
): SuperpowerRenderer {
  const spriteSize = options.spriteSize ?? DEFAULT_SPRITE_SIZE;
  const createSprite = options.createSprite ?? createDomGlowSprite;

  const sprites: Partial<Record<GlowPalette, GlowSpriteSurface | null>> = {};
  for (const palette of PALETTES) {
    sprites[palette] = createSprite(palette, spriteSize);
  }

  let disposed = false;

  return {
    render(ctx, state, params): void {
      if (disposed || params.width <= 0 || params.height <= 0) return;

      const { displayMode, width, height, drawRect, mirror, videoSource } = params;

      // Step 1: Backdrop & optional live camera feed (strictly iPad Mode only)
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = displayMode === 'projector' ? '#000000' : '#08090d';
      ctx.fillRect(0, 0, width, height);

      if (displayMode === 'ipad' && videoSource) {
        ctx.save();
        if (mirror) {
          ctx.translate(Math.round(drawRect.x * 2 + drawRect.width), 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(
          videoSource,
          Math.round(drawRect.x),
          Math.round(drawRect.y),
          Math.round(drawRect.width),
          Math.round(drawRect.height)
        );
        ctx.restore();

        // Subtle dark studio scrim so additive neon effects pop cleanly on bright rooms
        ctx.fillStyle = 'rgba(4, 6, 12, 0.26)';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();

      // Step 2: Additive luminous VFX layer ('lighter', ZERO ctx.shadowBlur)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 2a. Localized shockwave flash glow
      if (state.screenFlash > 0.01) {
        const origin = state.shockwaves[0]
          ? { x: state.shockwaves[0].x, y: state.shockwaves[0].y }
          : state.primaryPalm ?? { x: width * 0.5, y: height * 0.5 };
        const flashDiameter = Math.max(width, height) * 1.15;
        drawSpriteCentered(
          ctx,
          sprites.amber,
          origin.x,
          origin.y,
          flashDiameter,
          state.screenFlash * 0.65
        );
        drawSpriteCentered(
          ctx,
          sprites.white,
          origin.x,
          origin.y,
          flashDiameter * 0.48,
          state.screenFlash * 0.72
        );
      }

      // 2b. Energy Orb (open-palm)
      if (state.orb.intensity > 0.01 && state.primaryPalm) {
        const { x, y } = state.primaryPalm;
        const pulse = 1 + 0.08 * Math.sin(state.orb.pulsePhase);
        const radius = state.orb.baseRadius * pulse * (0.65 + 0.35 * state.orb.intensity);
        const intensity = state.orb.intensity;

        drawSpriteCentered(ctx, sprites.cyan, x, y, radius * 4.4, intensity * 0.78);
        drawSpriteCentered(ctx, sprites.violet, x, y, radius * 2.8, intensity * 0.35);
        drawSpriteCentered(ctx, sprites.white, x, y, radius * 1.65, intensity * 0.95);

        // Counter-rotating orbital rings
        const ringConfigs = [
          { tilt: state.orb.rotation, rx: radius * 1.45, ry: radius * 0.52, color: 'rgba(56, 189, 248, 0.85)', width: 2.4 },
          { tilt: -state.orb.rotation * 1.35 + 1.05, rx: radius * 1.22, ry: radius * 0.44, color: 'rgba(186, 230, 253, 0.75)', width: 1.8 },
        ];
        for (const ring of ringConfigs) {
          ctx.globalAlpha = intensity;
          ctx.strokeStyle = ring.color;
          ctx.lineWidth = ring.width;
          ctx.beginPath();
          ctx.ellipse(
            Math.round(x),
            Math.round(y),
            Math.round(ring.rx),
            Math.round(ring.ry),
            ring.tilt,
            0,
            Math.PI * 2
          );
          ctx.stroke();

          // Orbiting node glint
          const orbX = x + Math.cos(ring.tilt) * ring.rx;
          const orbY = y + Math.sin(ring.tilt) * ring.rx;
          drawSpriteCentered(ctx, sprites.white, orbX, orbY, radius * 0.65, intensity * 0.8);
        }
      }

      // 2b-ii. Additional concurrent multi-hand Energy Orbs
      for (const palm of state.extraOrbs ?? []) {
        const pulse = 1 + 0.08 * Math.sin(state.orb.pulsePhase + palm.x * 0.01);
        const radius = state.orb.baseRadius * 0.88 * pulse;
        drawSpriteCentered(ctx, sprites.cyan, palm.x, palm.y, radius * 4.0, 0.74);
        drawSpriteCentered(ctx, sprites.violet, palm.x, palm.y, radius * 2.5, 0.32);
        drawSpriteCentered(ctx, sprites.white, palm.x, palm.y, radius * 1.5, 0.9);
      }

      // 2c. Neon Light Trails (index-point — primary + concurrent multi-hand trails)
      const allTrails = [state.trail, ...(state.extraTrails ?? [])];
      for (const nodes of allTrails) {
        if (nodes.length < 2) continue;
        for (let i = 1; i < nodes.length; i += 1) {
          const prev = nodes[i - 1];
          const curr = nodes[i];
          const life = Math.max(0, 1 - curr.ageMs / curr.maxAgeMs);
          if (life <= 0.01) continue;

          // Wide soft outer violet glow stroke
          ctx.globalAlpha = life * 0.42;
          ctx.strokeStyle = '#c084fc';
          ctx.lineWidth = Math.max(2, curr.width * 2.1 * life);
          ctx.beginPath();
          ctx.moveTo(Math.round(prev.x), Math.round(prev.y));
          ctx.lineTo(Math.round(curr.x), Math.round(curr.y));
          ctx.stroke();

          // Mid electric cyan stroke
          ctx.globalAlpha = life * 0.85;
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = Math.max(1.5, curr.width * 1.05 * life);
          ctx.beginPath();
          ctx.moveTo(Math.round(prev.x), Math.round(prev.y));
          ctx.lineTo(Math.round(curr.x), Math.round(curr.y));
          ctx.stroke();

          // Bright white core thread
          ctx.globalAlpha = life * 0.95;
          ctx.strokeStyle = '#f0f9ff';
          ctx.lineWidth = Math.max(1, curr.width * 0.42 * life);
          ctx.beginPath();
          ctx.moveTo(Math.round(prev.x), Math.round(prev.y));
          ctx.lineTo(Math.round(curr.x), Math.round(curr.y));
          ctx.stroke();
        }
      }
      if (state.activeGesture === 'index-point' && state.indexTip) {
        drawSpriteCentered(ctx, sprites.violet, state.indexTip.x, state.indexTip.y, 76, 0.72);
        drawSpriteCentered(ctx, sprites.cyan, state.indexTip.x, state.indexTip.y, 44, 0.88);
        drawSpriteCentered(ctx, sprites.white, state.indexTip.x, state.indexTip.y, 24, 0.98);
      }
      for (const tip of state.extraIndexTips ?? []) {
        drawSpriteCentered(ctx, sprites.violet, tip.x, tip.y, 72, 0.68);
        drawSpriteCentered(ctx, sprites.cyan, tip.x, tip.y, 42, 0.84);
        drawSpriteCentered(ctx, sprites.white, tip.x, tip.y, 22, 0.94);
      }

      // 2d. Fist Charge vortex core (fist-charge)
      if (state.charge.intensity > 0.01 && state.primaryPalm) {
        const { x, y } = state.primaryPalm;
        const level = state.charge.chargeLevel;
        const intensity = state.charge.intensity;
        const coreSize = 64 + level * 92;

        drawSpriteCentered(ctx, sprites.amber, x, y, coreSize * 2.2, intensity * (0.55 + level * 0.45));
        drawSpriteCentered(ctx, sprites.white, x, y, coreSize * 0.95, intensity * (0.65 + level * 0.35));

        // Rotating contracting charge arcs
        const ringRadius = Math.max(22, (74 - level * 22) * intensity);
        ctx.globalAlpha = intensity * 0.85;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.5 + level * 2;
        for (let k = 0; k < 3; k += 1) {
          const startAngle = state.charge.rotation + (k * Math.PI * 2) / 3;
          ctx.beginPath();
          ctx.arc(
            Math.round(x),
            Math.round(y),
            Math.round(ringRadius),
            startAngle,
            startAngle + Math.PI * 0.42
          );
          ctx.stroke();
        }
      }
      for (const palm of state.extraFistPalms ?? []) {
        drawSpriteCentered(ctx, sprites.amber, palm.x, palm.y, 160, 0.72);
        drawSpriteCentered(ctx, sprites.white, palm.x, palm.y, 70, 0.82);
      }

      // 2e. Shockwave Burst rings (fist-burst)
      for (const ring of state.shockwaves) {
        const progress = Math.min(1, ring.ageMs / ring.maxAgeMs);
        const alpha = Math.pow(1 - progress, 1.5);
        if (alpha <= 0.01) continue;

        const rx = Math.round(ring.x);
        const ry = Math.round(ring.y);
        const radius = Math.max(2, Math.round(ring.radius));

        // Outer soft bloom ring
        ctx.globalAlpha = alpha * 0.45;
        ctx.strokeStyle = ring.palette === 'amber' ? '#f97316' : '#38bdf8';
        ctx.lineWidth = Math.max(2, ring.thickness * 2.2 * (1 - progress * 0.45));
        ctx.beginPath();
        ctx.arc(rx, ry, radius, 0, Math.PI * 2);
        ctx.stroke();

        // Crisp luminous core ring
        ctx.globalAlpha = alpha * 0.95;
        ctx.strokeStyle = ring.palette === 'amber' ? '#fef3c7' : '#e0f2fe';
        ctx.lineWidth = Math.max(1.5, ring.thickness * 0.65 * (1 - progress * 0.5));
        ctx.beginPath();
        ctx.arc(rx, ry, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 2f. Two-Hand & Multi-Performer Lightning Arc (two-hand-arc)
      if (state.lightningBolts.length > 0) {
        const endpoints =
          state.arcEndpoints && state.arcEndpoints.length > 0
            ? state.arcEndpoints
            : [state.primaryPalm, state.secondaryPalm].filter(
                (pt): pt is { x: number; y: number } => Boolean(pt)
              );
        for (const pt of endpoints) {
          drawSpriteCentered(ctx, sprites.cyan, pt.x, pt.y, 128, 0.82);
          drawSpriteCentered(ctx, sprites.white, pt.x, pt.y, 52, 0.95);
        }

        for (const bolt of state.lightningBolts) {
          if (bolt.points.length < 2) continue;

          // Wide additive outer glow pass (replaces shadowBlur cleanly on Safari)
          ctx.globalAlpha = bolt.alpha * 0.34;
          ctx.strokeStyle =
            bolt.palette === 'violet' ? '#a855f7' : '#38bdf8';
          ctx.lineWidth = bolt.thickness * 4.2;
          ctx.beginPath();
          ctx.moveTo(Math.round(bolt.points[0].x), Math.round(bolt.points[0].y));
          for (let i = 1; i < bolt.points.length; i += 1) {
            ctx.lineTo(Math.round(bolt.points[i].x), Math.round(bolt.points[i].y));
          }
          ctx.stroke();

          // Bright core electric filament
          ctx.globalAlpha = bolt.alpha;
          ctx.strokeStyle =
            bolt.palette === 'white'
              ? '#f8fafc'
              : bolt.palette === 'violet'
                ? '#e9d5ff'
                : '#bae6fd';
          ctx.lineWidth = bolt.thickness;
          ctx.beginPath();
          ctx.moveTo(Math.round(bolt.points[0].x), Math.round(bolt.points[0].y));
          for (let i = 1; i < bolt.points.length; i += 1) {
            ctx.lineTo(Math.round(bolt.points[i].x), Math.round(bolt.points[i].y));
          }
          ctx.stroke();

          // Stamp small glow sprites at a couple of bolt vertices for lively hot spots
          const midPt = bolt.points[Math.floor(bolt.points.length / 2)];
          if (midPt) {
            drawSpriteCentered(ctx, sprites.cyan, midPt.x, midPt.y, 44, bolt.alpha * 0.45);
          }
        }
      }

      // 2g. All luminous particles via pre-rendered glow sprites
      for (const p of state.particles) {
        const life = Math.max(0, 1 - p.ageMs / p.maxAgeMs);
        if (life <= 0.01) continue;
        const sprite = sprites[p.palette] ?? sprites.cyan;
        const diameter = p.size * (0.45 + 0.55 * life);
        drawSpriteCentered(ctx, sprite, p.x, p.y, diameter, life * 0.9);
      }

      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const palette of PALETTES) {
        sprites[palette]?.dispose();
        sprites[palette] = null;
      }
    },
  };
}
