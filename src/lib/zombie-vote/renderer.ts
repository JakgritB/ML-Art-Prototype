import type { DisplayMode } from '@/lib/display-mode/display-mode';
import type { ZombieEntity, ZombieVoteGameState } from './engine';

export interface ZombieVoteRenderer {
  renderBackdrop(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: ZombieVoteGameState,
    displayMode: DisplayMode,
    timeSec: number
  ): void;
  renderForeground(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: ZombieVoteGameState,
    displayMode: DisplayMode,
    timeSec: number,
    cameraView?: boolean
  ): void;
  render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: ZombieVoteGameState,
    displayMode: DisplayMode,
    timeSec: number,
    cameraView?: boolean
  ): void;
  dispose(): void;
}

type GlowColorKey = 'crimson' | 'cyan' | 'emerald' | 'amber' | 'white';

const GLOW_PALETTE: Record<GlowColorKey, readonly [string, string]> = {
  crimson: ['rgba(239, 68, 68, 0.92)', 'rgba(239, 68, 68, 0)'],
  cyan: ['rgba(56, 189, 248, 0.92)', 'rgba(56, 189, 248, 0)'],
  emerald: ['rgba(16, 185, 129, 0.92)', 'rgba(16, 185, 129, 0)'],
  amber: ['rgba(245, 158, 11, 0.92)', 'rgba(245, 158, 11, 0)'],
  white: ['rgba(248, 250, 252, 0.92)', 'rgba(248, 250, 252, 0)'],
};

function createGlowSprite(inner: string, outer: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const gctx = off.getContext('2d');
  if (!gctx) return null;
  const half = size / 2;
  const grad = gctx.createRadialGradient(half, half, 2, half, half, half);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.42, inner.replace('0.92', '0.36'));
  grad.addColorStop(1, outer);
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, size, size);
  return off;
}

/**
 * Atmospheric Canvas 2D theatrical renderer for Zombie Vote.
 * Avoids `ctx.shadowBlur` for smooth 60 FPS on iPad Safari by using pre-rendered
 * offscreen glow sprites with additive blending (`lighter`) and integer coordinates.
 */
export function createZombieVoteRenderer(): ZombieVoteRenderer {
  const sprites: Partial<Record<GlowColorKey, HTMLCanvasElement | null>> = {};

  function getSprite(color: GlowColorKey): HTMLCanvasElement | null {
    if (!(color in sprites)) {
      const [inner, outer] = GLOW_PALETTE[color];
      sprites[color] = createGlowSprite(inner, outer);
    }
    return sprites[color] ?? null;
  }

  function drawGlow(
    ctx: CanvasRenderingContext2D,
    color: GlowColorKey,
    x: number,
    y: number,
    radius: number,
    alpha = 1
  ): void {
    const sprite = getSprite(color);
    if (!sprite || radius <= 1 || alpha <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, alpha);
    const d = Math.round(radius * 2);
    ctx.drawImage(sprite, Math.round(x - radius), Math.round(y - radius), d, d);
    ctx.restore();
  }

  function drawTheaterHallBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    projector: boolean,
    t: number
  ): void {
    if (projector) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
    } else {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#090910');
      bg.addColorStop(0.62, '#170d16');
      bg.addColorStop(1, '#0c080c');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    }

    const floorY = Math.round(h * 0.7);

    // Stage floor perspective planks (eye-level horizon)
    ctx.fillStyle = projector ? '#09070b' : '#181119';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = projector ? 'rgba(244, 63, 94, 0.24)' : 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    for (let i = 1; i <= 7; i += 1) {
      const gx = Math.round((w / 8) * i);
      ctx.moveTo(gx, floorY);
      ctx.lineTo(Math.round(w * 0.5 + (gx - w * 0.5) * 1.9), h);
    }
    ctx.stroke();

    // Backstage proscenium light bars for eye-level depth
    ctx.fillStyle = projector ? 'rgba(244, 63, 94, 0.14)' : 'rgba(244, 63, 94, 0.18)';
    ctx.fillRect(Math.round(w * 0.14), Math.round(floorY - h * 0.02), Math.round(w * 0.72), 3);

    // Overhead volumetric stage spotlights
    const beamSway = Math.sin(t * 0.7) * w * 0.04;
    for (const ratio of [0.24, 0.54, 0.8]) {
      const topX = Math.round(w * ratio);
      const botX = Math.round(topX + beamSway * (ratio > 0.5 ? -1 : 1));
      const beamGrad = ctx.createLinearGradient(topX, 0, botX, h * 0.88);
      beamGrad.addColorStop(0, 'rgba(244, 63, 94, 0.18)');
      beamGrad.addColorStop(0.55, 'rgba(244, 63, 94, 0.05)');
      beamGrad.addColorStop(1, 'rgba(244, 63, 94, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(topX - 18, 0);
      ctx.lineTo(topX + 18, 0);
      ctx.lineTo(botX + w * 0.12, h * 0.88);
      ctx.lineTo(botX - w * 0.12, h * 0.88);
      ctx.closePath();
      ctx.fill();
    }

    // Velvet theater side curtains
    const curtainW = Math.round(w * 0.085);
    ctx.fillStyle = projector ? '#18050a' : '#2a0b15';
    ctx.fillRect(0, 0, curtainW, h);
    ctx.fillRect(w - curtainW, 0, curtainW, h);
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(curtainW, 0);
    ctx.lineTo(curtainW, h);
    ctx.moveTo(w - curtainW, 0);
    ctx.lineTo(w - curtainW, h);
    ctx.stroke();
  }

  function drawRooftopBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    projector: boolean,
    t: number
  ): void {
    const floorY = Math.round(h * 0.7);
    if (projector) {
      const sky = ctx.createLinearGradient(0, 0, 0, floorY);
      sky.addColorStop(0, '#000000');
      sky.addColorStop(0.65, '#071322');
      sky.addColorStop(1, '#0b1e33');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, floorY);
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, floorY);
      sky.addColorStop(0, '#040a16');
      sky.addColorStop(0.6, '#0c1f35');
      sky.addColorStop(1, '#102c44');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, floorY);
    }

    // Distant skyline silhouettes
    ctx.fillStyle = projector ? '#050b14' : '#091423';
    const buildings = [0.06, 0.14, 0.25, 0.36, 0.49, 0.62, 0.74, 0.86];
    buildings.forEach((bx, idx) => {
      const bw = Math.round(w * (0.065 + (idx % 3) * 0.02));
      const bh = Math.round(h * (0.14 + ((idx * 19) % 16) * 0.014));
      const x = Math.round(w * bx);
      const y = floorY - bh;
      ctx.fillRect(x, y, bw, bh);

      // Tiny cyan/amber lit skyline windows
      ctx.fillStyle = idx % 2 === 0 ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 191, 36, 0.38)';
      for (let wy = y + 10; wy < floorY - 12; wy += 16) {
        for (let wx = x + 6; wx < x + bw - 8; wx += 12) {
          if ((wx + wy + idx) % 3 !== 0) {
            ctx.fillRect(wx, wy, 4, 6);
          }
        }
      }
      ctx.fillStyle = projector ? '#050b14' : '#091423';
    });

    // Sweeping sky searchlight
    const sweepAngle = Math.sin(t * 0.55) * 0.32;
    ctx.save();
    ctx.translate(Math.round(w * 0.78), floorY);
    ctx.rotate(-Math.PI * 0.5 + sweepAngle);
    const searchGrad = ctx.createLinearGradient(0, 0, h * 0.8, 0);
    searchGrad.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
    searchGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = searchGrad;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(h * 0.85, -80);
    ctx.lineTo(h * 0.85, 80);
    ctx.lineTo(0, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Rooftop concrete deck + parapet rail
    ctx.fillStyle = projector ? '#06090e' : '#101824';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();

    // Blinking red rooftop aviation beacon
    const beaconPulse = 0.5 + 0.5 * Math.sin(t * 5);
    drawGlow(ctx, 'crimson', w * 0.9, floorY - 16, 28, 0.4 + beaconPulse * 0.5);

    // Diagonal neon rain streaks
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.26)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < 42; i += 1) {
      const rx = ((i * 97 + t * 320) % (w + 80)) - 40;
      const ry = ((i * 53 + t * 560) % (h + 60)) - 30;
      ctx.moveTo(Math.round(rx), Math.round(ry));
      ctx.lineTo(Math.round(rx - 9), Math.round(ry + 22));
    }
    ctx.stroke();
  }

  function drawUndergroundBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    projector: boolean,
    t: number
  ): void {
    const floorY = Math.round(h * 0.7);
    if (projector) {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#000000');
      bg.addColorStop(0.55, '#120d07');
      bg.addColorStop(1, '#050403');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    } else {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#0a0806');
      bg.addColorStop(0.55, '#19130c');
      bg.addColorStop(1, '#0b0907');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    }

    // Receding ribbed tunnel arches
    for (let i = 0; i < 6; i += 1) {
      const scale = 0.38 + i * 0.14;
      const archW = w * scale;
      const archH = h * (0.4 + i * 0.11);
      const cx = Math.round(w * 0.58);
      const cy = Math.round(floorY);
      ctx.strokeStyle = `rgba(245, 158, 11, ${0.08 + i * 0.03})`;
      ctx.lineWidth = Math.max(2, i * 1.1);
      ctx.beginPath();
      ctx.ellipse(cx, cy, archW * 0.5, archH * 0.65, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
    }

    // Flickering sodium-amber overhead tunnel lamps
    for (let i = 0; i < 3; i += 1) {
      const lx = Math.round(w * (0.24 + i * 0.28));
      const ly = Math.round(h * 0.18);
      const flicker = i === 1 ? (Math.sin(t * 17) > -0.7 ? 0.85 : 0.25) : 0.75;
      drawGlow(ctx, 'amber', lx, ly, Math.round(w * 0.12), flicker * 0.55);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.fillRect(lx - 14, ly - 3, 28, 5);
    }

    // Tunnel concrete floor + hazard curb stripes
    ctx.fillStyle = projector ? '#080705' : '#16120d';
    ctx.fillRect(0, floorY, w, h - floorY);
    for (let sx = 0; sx < w; sx += 44) {
      ctx.fillStyle = (sx / 44) % 2 === 0 ? 'rgba(245, 158, 11, 0.32)' : 'rgba(24, 24, 27, 0.6)';
      ctx.fillRect(sx, floorY, 24, 6);
    }
  }

  function drawAct3ExitDoor(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    state: ZombieVoteGameState,
    t: number
  ): void {
    const floorY = Math.round(h * 0.7);
    const doorW = Math.round(w * 0.13);
    const doorH = Math.round(h * 0.36);
    const doorX = Math.round(w * 0.84);
    const doorY = floorY - doorH + Math.round(h * 0.08);

    const breached =
      state.phase === 'ending' && state.ending === 'breakout-survival';
    if (breached) {
      const p = state.effects.endingProgress;
      // Blinding golden-white escape breach light
      drawGlow(ctx, 'amber', doorX + doorW * 0.5, doorY + doorH * 0.5, w * (0.22 + p * 0.25), 0.9);
      drawGlow(ctx, 'white', doorX + doorW * 0.5, doorY + doorH * 0.5, w * (0.14 + p * 0.15), 0.85);
      return;
    }

    // Armored steel exit door
    ctx.fillStyle = '#181c24';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 3;
    ctx.fillRect(doorX, doorY, doorW, doorH);
    ctx.strokeRect(doorX, doorY, doorW, doorH);

    // Steel cross-bars
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(doorX, doorY + doorH * 0.5);
    ctx.lineTo(doorX + doorW, doorY + doorH * 0.5);
    ctx.stroke();

    // Red/green exit strobe
    const strobe = 0.5 + 0.5 * Math.sin(t * 6);
    drawGlow(ctx, 'crimson', doorX + doorW * 0.5, doorY - 12, 30, 0.4 + strobe * 0.5);
  }

  function drawSurvivor(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    state: ZombieVoteGameState,
    t: number
  ): void {
    const sx = Math.round(state.survivor.x * w);
    const sy = Math.round(state.survivor.y * h);
    const unit = Math.max(16, Math.round(Math.min(w, h) * 0.045));
    const bob = Math.round(Math.sin(t * 7) * 3);

    // Tactical flashlight cone sweeping forward
    if (state.ending !== 'overrun') {
      const coneGrad = ctx.createLinearGradient(sx + unit * 0.6, sy - unit, sx + w * 0.44, sy - unit * 0.2);
      coneGrad.addColorStop(0, 'rgba(224, 242, 254, 0.24)');
      coneGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(sx + unit * 0.5, sy - unit * 1.15);
      ctx.lineTo(sx + w * 0.44, sy - unit * 2.5);
      ctx.lineTo(sx + w * 0.44, sy + unit * 0.9);
      ctx.closePath();
      ctx.fill();
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + unit * 0.95, unit * 0.8, unit * 0.25, 0, 0, Math.PI * 2);
    ctx.fill();

    // Articulated hero silhouette (legs, torso, arms, head, visor)
    const hitTint = state.survivor.hitFlashMs > 0;
    const bodyColor = hitTint ? '#fca5a5' : '#e2e8f0';
    const coatColor = hitTint ? '#ef4444' : '#38bdf8';

    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = Math.max(4, Math.round(unit * 0.24));
    ctx.lineCap = 'round';

    // Legs
    ctx.beginPath();
    ctx.moveTo(sx - unit * 0.16, sy + unit * 0.1);
    ctx.lineTo(sx - unit * 0.34, sy + unit * 0.9);
    ctx.moveTo(sx + unit * 0.16, sy + unit * 0.1);
    ctx.lineTo(sx + unit * 0.36, sy + unit * 0.9);
    ctx.stroke();

    // Torso jacket
    ctx.fillStyle = coatColor;
    ctx.beginPath();
    ctx.roundRect(
      sx - unit * 0.42,
      sy - unit * 1.05 + bob,
      unit * 0.84,
      unit * 1.18,
      unit * 0.25
    );
    ctx.fill();

    // Head + glowing visor
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(sx, sy - unit * 1.42 + bob, unit * 0.38, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(
      Math.round(sx + unit * 0.05),
      Math.round(sy - unit * 1.5 + bob),
      Math.round(unit * 0.32),
      Math.round(unit * 0.14)
    );

    // Extended defense arm
    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = Math.max(3, Math.round(unit * 0.2));
    ctx.beginPath();
    ctx.moveTo(sx + unit * 0.22, sy - unit * 0.78 + bob);
    ctx.lineTo(sx + unit * 1.08, sy - unit * 0.86 + bob);
    ctx.stroke();

    // Muzzle flash & tracer bolt when firing
    if (state.survivor.muzzleFlashMs > 0) {
      const mx = sx + unit * 1.15;
      const my = sy - unit * 0.86 + bob;
      drawGlow(ctx, 'cyan', mx, my, unit * 0.95, 0.9);
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(Math.round(state.survivor.targetX * w), Math.round(state.survivor.targetY * h - unit * 0.6));
      ctx.stroke();
    }

    // Active Shield Dome (`โล่ฟื้นเลือด`)
    if (state.survivor.shieldMs > 0) {
      const pulse = 0.85 + 0.15 * Math.sin(t * 10);
      const domeR = Math.round(unit * 2.15 * pulse);
      drawGlow(ctx, 'emerald', sx, sy - unit * 0.4, domeR * 1.15, 0.42);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.88)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sx, sy - unit * 0.45, domeR, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawZombie(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    z: ZombieEntity,
    t: number,
    projector: boolean
  ): void {
    const zx = Math.round(z.x * w);
    const footY = Math.round(z.y * h);
    const isBoss = z.kind === 'boss';
    const scale = isBoss ? 1.85 : z.kind === 'crawler' ? 0.96 : z.kind === 'leaper' ? 0.92 : 1;
    // Human-scale eye-level standing proportions relative to stage height
    const unit = Math.max(18, Math.round(Math.min(w, h) * 0.068 * scale * (projector ? 1.2 : 1)));
    const zy = Math.round(footY - unit * 0.92);
    const shamble = Math.sin(t * (z.kind === 'leaper' ? 12 : 6) + z.phaseOffset);
    const bob = Math.round(Math.abs(shamble) * (z.kind === 'leaper' ? -10 : -4));

    const alpha = z.dyingMs > 0 ? Math.max(0.1, z.dyingMs / 420) : 1;
    ctx.save();
    ctx.globalAlpha = alpha;

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.ellipse(zx, zy + unit * 0.92, unit * 0.85, unit * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();

    const bodyFill =
      z.hitFlashMs > 0
        ? '#fef08a'
        : isBoss
          ? '#3b0a18'
          : z.kind === 'leaper'
            ? '#13313d'
            : z.kind === 'crawler'
              ? '#362313'
              : '#1e2923';
    const rimStroke = isBoss
      ? '#f43f5e'
      : z.kind === 'leaper'
        ? '#38bdf8'
        : z.kind === 'crawler'
          ? '#f59e0b'
          : '#4ade80';

    // Legs
    ctx.strokeStyle = bodyFill;
    ctx.lineWidth = Math.max(4, Math.round(unit * 0.24));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(zx - unit * 0.14, zy + unit * 0.15);
    ctx.lineTo(zx - unit * 0.25 + shamble * 6, zy + unit * 0.9);
    ctx.moveTo(zx + unit * 0.18, zy + unit * 0.15);
    ctx.lineTo(zx + unit * 0.28 - shamble * 6, zy + unit * 0.9);
    ctx.stroke();

    // Hunched torso
    ctx.fillStyle = bodyFill;
    ctx.strokeStyle = rimStroke;
    ctx.lineWidth = isBoss ? 3 : 1.5;
    ctx.beginPath();
    ctx.roundRect(
      zx - unit * 0.48,
      zy - unit * 1.02 + bob,
      unit * 0.94,
      unit * 1.18,
      unit * 0.28
    );
    ctx.fill();
    ctx.stroke();

    // Reaching clawed arms toward survivor (left)
    ctx.strokeStyle = rimStroke;
    ctx.lineWidth = Math.max(3, Math.round(unit * 0.16));
    ctx.beginPath();
    ctx.moveTo(zx - unit * 0.35, zy - unit * 0.72 + bob);
    ctx.lineTo(zx - unit * 1.05, zy - unit * 0.62 + bob + shamble * 5);
    ctx.moveTo(zx - unit * 0.25, zy - unit * 0.55 + bob);
    ctx.lineTo(zx - unit * 0.92, zy - unit * 0.35 + bob - shamble * 4);
    ctx.stroke();

    // Head + glowing eyes
    ctx.fillStyle = bodyFill;
    ctx.beginPath();
    ctx.arc(zx - unit * 0.1, zy - unit * 1.38 + bob, unit * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const eyeX = zx - unit * 0.28;
    const eyeY = zy - unit * 1.42 + bob;
    drawGlow(ctx, 'crimson', eyeX, eyeY, unit * 0.45, 0.85);
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, Math.max(2.5, unit * 0.1), 0, Math.PI * 2);
    ctx.fill();

    // Boss glowing cracked core & overhead HP bar
    if (isBoss && z.dyingMs === 0) {
      drawGlow(ctx, 'crimson', zx, zy - unit * 0.45 + bob, unit * 0.9, 0.65);
      const barW = Math.round(unit * 2.1);
      const barH = 7;
      const bx = Math.round(zx - barW * 0.5);
      const by = Math.round(zy - unit * 2.15 + bob);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = '#f43f5e';
      ctx.fillRect(bx, by, Math.round(barW * Math.max(0, z.hp / z.maxHp)), barH);
    }

    ctx.restore();
  }

  function drawLaserSweep(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    progress: number
  ): void {
    const beamX = Math.round(w * (0.18 + progress * 0.88));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createLinearGradient(beamX - 48, 0, beamX + 20, 0);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
    grad.addColorStop(0.6, 'rgba(56, 189, 248, 0.75)');
    grad.addColorStop(0.85, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(beamX - 48, 0, 68, h);
    ctx.restore();
    drawGlow(ctx, 'cyan', beamX, h * 0.64, Math.round(Math.min(w, h) * 0.16), 0.95);
  }

  function drawEndingOverlayVisuals(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    state: ZombieVoteGameState,
    t: number
  ): void {
    const p = state.effects.endingProgress;

    if (state.ending === 'helicopter-rescue') {
      // Rising red flare + descending rescue helicopter with spinning rotor and spotlight
      const heliX = Math.round(w * (0.85 - p * 0.58));
      const heliY = Math.round(h * (0.1 + p * 0.14));

      // Rescue spotlight cone
      const cone = ctx.createLinearGradient(heliX, heliY + 18, heliX, h * 0.88);
      cone.addColorStop(0, 'rgba(248, 250, 252, 0.34)');
      cone.addColorStop(1, 'rgba(248, 250, 252, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(heliX - 18, heliY + 16);
      ctx.lineTo(heliX + 18, heliY + 16);
      ctx.lineTo(heliX + w * 0.16, h * 0.88);
      ctx.lineTo(heliX - w * 0.16, h * 0.88);
      ctx.closePath();
      ctx.fill();

      // Rescue rope
      if (p > 0.35) {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(heliX, heliY + 18);
        ctx.lineTo(Math.round(state.survivor.x * w), Math.round(state.survivor.y * h - 32));
        ctx.stroke();
      }

      // Helicopter body silhouette
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.roundRect(heliX - 42, heliY - 14, 72, 28, 12);
      ctx.fill();
      ctx.fillRect(heliX + 26, heliY - 6, 42, 8);
      ctx.fillRect(heliX + 62, heliY - 16, 6, 18);

      // Spinning main rotor blur
      const rotorSpan = 64 + Math.sin(t * 48) * 14;
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(heliX - rotorSpan, heliY - 20);
      ctx.lineTo(heliX + rotorSpan, heliY - 20);
      ctx.stroke();

      // Glowing red rescue flare near survivor
      drawGlow(ctx, 'crimson', w * 0.28, h * (0.62 - p * 0.2), 34, 0.85);
    } else if (state.ending === 'breakout-survival') {
      // Radial explosion sparks from breached steel door
      const cx = Math.round(w * 0.86);
      const cy = Math.round(h * 0.56);
      for (let i = 0; i < 18; i += 1) {
        const angle = (i / 18) * Math.PI * 2 + p * 0.5;
        const dist = (0.04 + p * 0.36) * Math.min(w, h) * (0.7 + (i % 3) * 0.2);
        const px = Math.round(cx + Math.cos(angle) * dist);
        const py = Math.round(cy + Math.sin(angle) * dist);
        drawGlow(ctx, 'amber', px, py, 16, Math.max(0.1, 1 - p * 0.7));
      }
    } else if (state.ending === 'overrun') {
      // Dramatic crimson collapse vignette
      const pulse = 0.55 + 0.2 * Math.sin(t * 4);
      const vig = ctx.createRadialGradient(
        w * 0.28,
        h * 0.62,
        Math.min(w, h) * 0.08,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.7
      );
      vig.addColorStop(0, 'rgba(127, 29, 29, 0.15)');
      vig.addColorStop(1, `rgba(153, 27, 27, ${0.42 + p * 0.35 * pulse})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }
  }

  function renderBackdropImpl(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: ZombieVoteGameState,
    displayMode: DisplayMode,
    timeSec: number
  ): void {
    if (width <= 0 || height <= 0) return;
    const projector = displayMode === 'projector';

    ctx.save();
    if (state.effects.screenShake > 0.01) {
      const mag = state.effects.screenShake * 10;
      const ox = Math.round(Math.sin(timeSec * 57) * mag);
      const oy = Math.round(Math.cos(timeSec * 63) * mag);
      ctx.translate(ox, oy);
    }

    if (state.act === 1 || state.route === null) {
      drawTheaterHallBackdrop(ctx, width, height, projector, timeSec);
    } else if (state.route === 'rooftop') {
      drawRooftopBackdrop(ctx, width, height, projector, timeSec);
    } else {
      drawUndergroundBackdrop(ctx, width, height, projector, timeSec);
    }

    if (state.act === 3) {
      drawAct3ExitDoor(ctx, width, height, state, timeSec);
    }
    ctx.restore();
  }

  function renderForegroundImpl(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: ZombieVoteGameState,
    displayMode: DisplayMode,
    timeSec: number,
    cameraView = false
  ): void {
    if (width <= 0 || height <= 0) return;
    const projector = displayMode === 'projector';

    ctx.save();

    if (state.effects.screenShake > 0.01) {
      const mag = state.effects.screenShake * 10;
      const ox = Math.round(Math.sin(timeSec * 57) * mag);
      const oy = Math.round(Math.cos(timeSec * 63) * mag);
      ctx.translate(ox, oy);
    }

    // Swarm sabotage crimson warning strobe
    if (state.effects.swarmAlertMs > 0) {
      const alertAlpha = 0.12 + 0.14 * Math.abs(Math.sin(timeSec * 8));
      ctx.fillStyle = `rgba(239, 68, 68, ${alertAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    }

    // Entities sorted back-to-front by floor Y
    if (!cameraView && !projector) {
      drawSurvivor(ctx, width, height, state, timeSec);
    } else if (state.survivor.shieldMs > 0) {
      const sx = Math.round(state.survivor.x * width);
      const sy = Math.round(state.survivor.y * height);
      const radius = Math.round(Math.min(width, height) * 0.14 * (1 + 0.04 * Math.sin(timeSec * 8)));
      drawGlow(ctx, 'emerald', sx, sy, radius * 1.4, 0.45);
      ctx.save();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    const sortedZombies = [...state.zombies].sort((a, b) => a.y - b.y);
    for (const z of sortedZombies) {
      drawZombie(ctx, width, height, z, timeSec, projector);
    }

    // Sweeping laser action effect
    if (state.effects.laserSweepProgress !== null) {
      drawLaserSweep(ctx, width, height, state.effects.laserSweepProgress);
    }

    // Ending cinematic visuals
    if (state.phase === 'ending') {
      drawEndingOverlayVisuals(ctx, width, height, state, timeSec);
    }

    ctx.restore();
  }

  return {
    renderBackdrop: renderBackdropImpl,
    renderForeground: renderForegroundImpl,

    render(ctx, width, height, state, displayMode, timeSec, cameraView = false) {
      if (width <= 0 || height <= 0) return;
      if (!cameraView) {
        renderBackdropImpl(ctx, width, height, state, displayMode, timeSec);
      }
      renderForegroundImpl(ctx, width, height, state, displayMode, timeSec, cameraView);
    },

    dispose() {
      for (const key of Object.keys(sprites) as GlowColorKey[]) {
        sprites[key] = null;
      }
    },
  };
}
