import type { VoiceVisualState } from './visual-engine';

export interface VoiceRenderOptions {
  readonly mirror?: boolean;
  readonly dpr?: number;
  readonly transparentBackground?: boolean;
}

export interface VoiceCanvasRenderer {
  render(
    ctx: CanvasRenderingContext2D,
    state: VoiceVisualState,
    width: number,
    height: number,
    options?: VoiceRenderOptions
  ): void;
  dispose(): void;
}

const SPRITE_SIZE = 64;
const HUE_BUCKET_COUNT = 12;

function createGlowSprite(hue: number, isHotCore = false): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = SPRITE_SIZE / 2;
  const grad = ctx.createRadialGradient(half, half, 1, half, half, half);
  if (isHotCore) {
    grad.addColorStop(0, 'rgba(255, 255, 245, 1)');
    grad.addColorStop(0.24, `hsla(${hue}, 100%, 82%, 0.88)`);
    grad.addColorStop(0.55, `hsla(${hue}, 95%, 62%, 0.34)`);
    grad.addColorStop(1, `hsla(${hue}, 95%, 55%, 0)`);
  } else {
    grad.addColorStop(0, `hsla(${hue}, 100%, 92%, 1)`);
    grad.addColorStop(0.28, `hsla(${hue}, 96%, 68%, 0.72)`);
    grad.addColorStop(0.62, `hsla(${hue}, 90%, 54%, 0.22)`);
    grad.addColorStop(1, `hsla(${hue}, 90%, 50%, 0)`);
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  return canvas;
}

function hueBucketIndex(hue: number): number {
  const normalized = ((hue % 360) + 360) % 360;
  return Math.round((normalized / 360) * HUE_BUCKET_COUNT) % HUE_BUCKET_COUNT;
}

export function createVoiceCanvasRenderer(): VoiceCanvasRenderer {
  let glowSprites: Array<HTMLCanvasElement | null> | null = null;
  let clapCoreSprite: HTMLCanvasElement | null = null;

  const ensureSprites = () => {
    if (glowSprites) return;
    glowSprites = [];
    for (let i = 0; i < HUE_BUCKET_COUNT; i += 1) {
      const hue = Math.round((i / HUE_BUCKET_COUNT) * 360);
      glowSprites.push(createGlowSprite(hue, false));
    }
    clapCoreSprite = createGlowSprite(46, true);
  };

  const getSpriteForHue = (hue: number): HTMLCanvasElement | null => {
    ensureSprites();
    if (!glowSprites) return null;
    return glowSprites[hueBucketIndex(hue)] ?? null;
  };

  return {
    render(ctx, state, width, height, options = {}) {
      if (width <= 0 || height <= 0) return;

      const dpr = Math.max(1, options.dpr ?? 1);
      const mirror = options.mirror ?? false;

      // Pure-black stage backdrop (#000000) — never draws raw camera feed.
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      if (options.transparentBackground) {
        ctx.clearRect(0, 0, width, height);
      } else {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
      }

      if (mirror) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }

      // Layer 1: Pitch-colored flowing Aurora Waves (3 harmonic ribbons)
      ctx.globalCompositeOperation = 'lighter';
      const { aurora } = state;
      const baseY = height * (0.76 - aurora.elevation * 0.44);
      const waveAmp = height * (0.045 + aurora.amplitude * 0.14);
      const ribbonCount = 3;
      const steps = 40;
      const stepX = width / steps;

      for (let r = 0; r < ribbonCount; r += 1) {
        const ribbonHue = (aurora.hue + (r - 1) * 26 + 360) % 360;
        const ribbonY = baseY + (r - 1) * height * 0.055;
        const ribbonHeight = height * (0.2 + aurora.intensity * 0.16);
        const ribbonAlpha = (0.14 + aurora.intensity * 0.36) * (1 - r * 0.16);

        ctx.beginPath();
        for (let s = 0; s <= steps; s += 1) {
          const x = s * stepX;
          const nx = s / steps;
          const wave =
            Math.sin(nx * Math.PI * (2.2 + r * 0.55) + aurora.phase * (1 + r * 0.22) + r * 1.4) *
              waveAmp +
            Math.cos(nx * Math.PI * 4.5 - aurora.phase * 0.75 + r) *
              waveAmp *
              0.32;
          const y = ribbonY + wave;
          if (s === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }

        // Fill soft upward aurora curtain via linear gradient (no shadowBlur)
        const fillPathBottom = Math.min(height, ribbonY + ribbonHeight * 0.9);
        const fillPathTop = Math.max(0, ribbonY - ribbonHeight * 1.1);
        const grad = ctx.createLinearGradient(0, fillPathTop, 0, fillPathBottom);
        grad.addColorStop(0, `hsla(${ribbonHue}, 95%, 65%, 0)`);
        grad.addColorStop(
          0.42,
          `hsla(${ribbonHue}, 95%, 62%, ${ribbonAlpha.toFixed(3)})`
        );
        grad.addColorStop(
          0.75,
          `hsla(${(ribbonHue + 18) % 360}, 92%, 52%, ${(ribbonAlpha * 0.42).toFixed(3)})`
        );
        grad.addColorStop(1, `hsla(${ribbonHue}, 90%, 45%, 0)`);

        ctx.lineTo(width, fillPathBottom);
        ctx.lineTo(0, fillPathBottom);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        // Luminous aurora crest highlight stroke
        ctx.beginPath();
        for (let s = 0; s <= steps; s += 1) {
          const x = s * stepX;
          const nx = s / steps;
          const wave =
            Math.sin(nx * Math.PI * (2.2 + r * 0.55) + aurora.phase * (1 + r * 0.22) + r * 1.4) *
              waveAmp +
            Math.cos(nx * Math.PI * 4.5 - aurora.phase * 0.75 + r) *
              waveAmp *
              0.32;
          const y = ribbonY + wave;
          if (s === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.strokeStyle = `hsla(${ribbonHue}, 100%, 78%, ${(0.22 + aurora.intensity * 0.55).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.25, (2.2 - r * 0.4) * dpr);
        ctx.stroke();
      }

      // Layer 2: Whisper Fireflies (pre-rendered offscreen glow sprites with integer coords)
      for (let i = 0; i < state.fireflies.length; i += 1) {
        const f = state.fireflies[i];
        if (f.alpha <= 0.01) continue;
        const sprite = getSpriteForHue(f.hue);
        const drawSize = Math.max(4, Math.round(f.size * 2.4 * dpr));
        const dx = Math.round(f.x - drawSize * 0.5);
        const dy = Math.round(f.y - drawSize * 0.5);
        ctx.globalAlpha = f.alpha;
        if (sprite) {
          ctx.drawImage(sprite, dx, dy, drawSize, drawSize);
        } else {
          ctx.fillStyle = `hsl(${f.hue}, 100%, 80%)`;
          ctx.beginPath();
          ctx.arc(Math.round(f.x), Math.round(f.y), Math.max(2, Math.round(f.size * 0.4)), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Layer 3: Expanding Shout Shockwaves & Outward Burst
      for (let i = 0; i < state.shockwaves.length; i += 1) {
        const wave = state.shockwaves[i];
        if (wave.alpha <= 0.01) continue;
        const cx = Math.round(wave.x);
        const cy = Math.round(wave.y);
        const radius = Math.round(wave.radius);

        // Wide translucent outer halo ring (replaces expensive shadowBlur)
        ctx.globalAlpha = wave.alpha * 0.32;
        ctx.strokeStyle = `hsl(${wave.hue}, 100%, 66%)`;
        ctx.lineWidth = Math.max(4, wave.lineWidth * 3.8 * dpr);
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();

        // Crisp luminous inner core ring
        ctx.globalAlpha = wave.alpha * 0.92;
        ctx.strokeStyle = `hsl(${(wave.hue + 14) % 360}, 100%, 88%)`;
        ctx.lineWidth = Math.max(1.5, wave.lineWidth * dpr);
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      for (let i = 0; i < state.burstParticles.length; i += 1) {
        const bp = state.burstParticles[i];
        if (bp.alpha <= 0.01) continue;
        const sprite = getSpriteForHue(bp.hue);
        const drawSize = Math.max(6, Math.round(bp.size * 2.2 * dpr));
        const dx = Math.round(bp.x - drawSize * 0.5);
        const dy = Math.round(bp.y - drawSize * 0.5);
        ctx.globalAlpha = bp.alpha;
        if (sprite) {
          ctx.drawImage(sprite, dx, dy, drawSize, drawSize);
        } else {
          ctx.fillStyle = `hsl(${bp.hue}, 100%, 84%)`;
          ctx.fillRect(dx, dy, drawSize, drawSize);
        }
      }

      // Layer 4: Crisp Clap Center Spark Explosion
      if (state.clapFlash > 0.01) {
        ensureSprites();
        const flashSize = Math.round(
          Math.min(width, height) * (0.28 + state.clapFlash * 0.34)
        );
        const fx = Math.round(width * 0.5 - flashSize * 0.5);
        const fy = Math.round(height * 0.5 - flashSize * 0.5);
        ctx.globalAlpha = state.clapFlash * 0.85;
        if (clapCoreSprite) {
          ctx.drawImage(clapCoreSprite, fx, fy, flashSize, flashSize);
        }
      }

      ctx.lineCap = 'round';
      for (let i = 0; i < state.clapSparks.length; i += 1) {
        const sp = state.clapSparks[i];
        if (sp.alpha <= 0.01) continue;
        const x1 = Math.round(sp.prevX);
        const y1 = Math.round(sp.prevY);
        const x2 = Math.round(sp.x);
        const y2 = Math.round(sp.y);

        ctx.globalAlpha = sp.alpha;
        ctx.strokeStyle = `hsl(${sp.hue}, 100%, 88%)`;
        ctx.lineWidth = Math.max(1.5, sp.size * 0.28 * dpr);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        const sprite = getSpriteForHue(sp.hue);
        const tipSize = Math.max(6, Math.round(sp.size * 2.1 * dpr));
        if (sprite) {
          ctx.drawImage(
            sprite,
            Math.round(sp.x - tipSize * 0.5),
            Math.round(sp.y - tipSize * 0.5),
            tipSize,
            tipSize
          );
        }
      }

      ctx.restore();
    },

    dispose() {
      if (glowSprites) {
        for (const sprite of glowSprites) {
          if (sprite) {
            sprite.width = 0;
            sprite.height = 0;
          }
        }
        glowSprites = null;
      }
      if (clapCoreSprite) {
        clapCoreSprite.width = 0;
        clapCoreSprite.height = 0;
        clapCoreSprite = null;
      }
    },
  };
}
