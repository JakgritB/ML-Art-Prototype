import type { VoiceAnalysisFrame } from './signal-analyzer';

export interface VoiceViewport {
  readonly width: number;
  readonly height: number;
}

export interface FireflyParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  maxAge: number;
  phase: number;
  hue: number;
  alpha: number;
}

export interface AuroraVisualState {
  phase: number;
  hue: number;
  elevation: number;
  intensity: number;
  amplitude: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  speed: number;
  hue: number;
  intensity: number;
  alpha: number;
  lineWidth: number;
}

export interface ShoutBurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  maxAge: number;
  hue: number;
  alpha: number;
}

export interface ClapSparkParticle {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  maxAge: number;
  hue: number;
  alpha: number;
}

export interface VoiceVisualState {
  readonly timeSec: number;
  readonly aurora: Readonly<AuroraVisualState>;
  readonly fireflies: readonly FireflyParticle[];
  readonly shockwaves: readonly ShockwaveRing[];
  readonly burstParticles: readonly ShoutBurstParticle[];
  readonly clapSparks: readonly ClapSparkParticle[];
  readonly clapFlash: number;
  readonly calibrationProgress: number;
  readonly isCalibrating: boolean;
}

export interface VoiceVisualEngineOptions {
  readonly rng?: () => number;
  readonly maxFireflies?: number;
  readonly maxBurstParticles?: number;
  readonly maxClapSparks?: number;
  readonly maxShockwaves?: number;
}

export interface VoiceVisualEngine {
  step(
    frame: VoiceAnalysisFrame,
    dtMs: number,
    viewport: VoiceViewport
  ): VoiceVisualState;
  reset(): void;
}

const DEFAULT_MAX_FIREFLIES = 100;
const DEFAULT_MAX_BURST_PARTICLES = 120;
const DEFAULT_MAX_CLAP_SPARKS = 140;
const DEFAULT_MAX_SHOCKWAVES = 6;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function lerpHue(fromHue: number, toHue: number, t: number): number {
  let diff = ((toHue - fromHue + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return (fromHue + diff * t + 360) % 360;
}

export function createVoiceVisualEngine(
  options: VoiceVisualEngineOptions = {}
): VoiceVisualEngine {
  const rng = options.rng ?? Math.random;
  const maxFireflies = options.maxFireflies ?? DEFAULT_MAX_FIREFLIES;
  const maxBurstParticles =
    options.maxBurstParticles ?? DEFAULT_MAX_BURST_PARTICLES;
  const maxClapSparks = options.maxClapSparks ?? DEFAULT_MAX_CLAP_SPARKS;
  const maxShockwaves = options.maxShockwaves ?? DEFAULT_MAX_SHOCKWAVES;

  let timeSec = 0;
  let fireflySpawnAcc = 0;
  let clapFlash = 0;

  const aurora: AuroraVisualState = {
    phase: 0,
    hue: 265,
    elevation: 0.35,
    intensity: 0.12,
    amplitude: 0.15,
  };

  const fireflies: FireflyParticle[] = [];
  const shockwaves: ShockwaveRing[] = [];
  const burstParticles: ShoutBurstParticle[] = [];
  const clapSparks: ClapSparkParticle[] = [];

  const spawnFirefly = (
    viewport: VoiceViewport,
    hue: number,
    intensity: number
  ) => {
    if (fireflies.length >= maxFireflies) return;
    const width = Math.max(1, viewport.width);
    const height = Math.max(1, viewport.height);
    const tintShift = (rng() - 0.5) * 48;
    fireflies.push({
      x: width * (0.08 + rng() * 0.84),
      y: height * (0.25 + rng() * 0.65),
      vx: (rng() - 0.5) * 28,
      vy: -(12 + rng() * 34),
      size: 6 + rng() * 14 * (0.7 + intensity * 0.6),
      age: 0,
      maxAge: 2.2 + rng() * 2.6,
      phase: rng() * Math.PI * 2,
      hue: (hue + 20 + tintShift + 360) % 360,
      alpha: 0,
    });
  };

  const spawnShoutBurst = (
    viewport: VoiceViewport,
    hue: number,
    intensity: number
  ) => {
    const cx = viewport.width * 0.5;
    const cy = viewport.height * (0.56 - aurora.elevation * 0.12);
    const diag = Math.hypot(viewport.width, viewport.height);

    if (shockwaves.length >= maxShockwaves) {
      shockwaves.shift();
    }
    shockwaves.push({
      x: cx,
      y: cy,
      radius: Math.max(24, Math.min(viewport.width, viewport.height) * 0.05),
      maxRadius: diag * 0.68,
      speed: diag * (0.68 + intensity * 0.42),
      hue,
      intensity,
      alpha: 1,
      lineWidth: 3 + intensity * 5,
    });

    const burstCount = Math.round(28 + intensity * 26);
    const baseSpeed = Math.min(viewport.width, viewport.height) * 0.55;
    for (let i = 0; i < burstCount; i += 1) {
      if (burstParticles.length >= maxBurstParticles) {
        burstParticles.shift();
      }
      const angle = (Math.PI * 2 * i) / burstCount + (rng() - 0.5) * 0.25;
      const speed = baseSpeed * (0.45 + rng() * 0.95) * (0.75 + intensity * 0.5);
      burstParticles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 10 + rng() * 18,
        age: 0,
        maxAge: 0.75 + rng() * 0.65,
        hue: (hue + (rng() - 0.5) * 40 + 360) % 360,
        alpha: 1,
      });
    }
  };

  const spawnClapSparks = (viewport: VoiceViewport, intensity: number) => {
    const cx = viewport.width * 0.5;
    const cy = viewport.height * 0.5;
    const sparkCount = Math.round(32 + intensity * 28);
    const scale = Math.min(viewport.width, viewport.height);

    clapFlash = Math.min(1, Math.max(clapFlash, 0.7 + intensity * 0.3));

    for (let i = 0; i < sparkCount; i += 1) {
      if (clapSparks.length >= maxClapSparks) {
        clapSparks.shift();
      }
      const angle = rng() * Math.PI * 2;
      const speed = scale * (0.55 + rng() * 1.15) * (0.75 + intensity * 0.45);
      const sparkHue = rng() > 0.3 ? 42 + rng() * 18 : 190 + rng() * 20;
      clapSparks.push({
        x: cx,
        y: cy,
        prevX: cx,
        prevY: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 5 + rng() * 9,
        age: 0,
        maxAge: 0.28 + rng() * 0.34,
        hue: sparkHue,
        alpha: 1,
      });
    }
  };

  return {
    reset() {
      timeSec = 0;
      fireflySpawnAcc = 0;
      clapFlash = 0;
      aurora.phase = 0;
      aurora.hue = 265;
      aurora.elevation = 0.35;
      aurora.intensity = 0.12;
      aurora.amplitude = 0.15;
      fireflies.length = 0;
      shockwaves.length = 0;
      burstParticles.length = 0;
      clapSparks.length = 0;
    },

    step(
      frame: VoiceAnalysisFrame,
      dtMs: number,
      viewport: VoiceViewport
    ): VoiceVisualState {
      const dt = clamp(dtMs / 1000, 0.001, 0.08);
      timeSec += dt;

      // 1. Aurora waves (smoothly follows fundamental pitch hue & elevation + loudness intensity)
      const smoothFactor = 1 - Math.exp(-dt * 8);
      aurora.phase += dt * (0.85 + frame.smoothedLevel * 2.4);
      aurora.hue = lerpHue(aurora.hue, frame.auroraHue, smoothFactor);
      aurora.elevation +=
        (frame.auroraElevation - aurora.elevation) * smoothFactor;
      const targetIntensity = Math.max(0.08, frame.auroraIntensity);
      aurora.intensity += (targetIntensity - aurora.intensity) * smoothFactor;
      aurora.amplitude +=
        (0.14 + frame.smoothedLevel * 0.86 - aurora.amplitude) * smoothFactor;

      // 2. Whisper fireflies (delicate glowing motes drifting upward with organic sine sway)
      const desiredRate =
        frame.whisperIntensity > 0.05
          ? 24 + frame.whisperIntensity * 60
          : fireflies.length < 6
            ? 2.2
            : 0;
      fireflySpawnAcc += desiredRate * dt;
      while (fireflySpawnAcc >= 1) {
        fireflySpawnAcc -= 1;
        spawnFirefly(viewport, aurora.hue, frame.whisperIntensity);
      }

      for (let i = fireflies.length - 1; i >= 0; i -= 1) {
        const p = fireflies[i];
        p.age += dt;
        if (p.age >= p.maxAge) {
          fireflies.splice(i, 1);
          continue;
        }
        const lifeT = p.age / p.maxAge;
        p.x += (p.vx + Math.sin(timeSec * 2.4 + p.phase) * 26) * dt;
        p.y += p.vy * dt;
        const envelope = Math.sin(lifeT * Math.PI);
        const twinkle = 0.65 + 0.35 * Math.sin(timeSec * 7.5 + p.phase * 3);
        const boost = 0.35 + frame.whisperIntensity * 0.65;
        p.alpha = clamp(envelope * twinkle * boost, 0, 1);
      }

      // 3. Shout shockwaves & outward radial burst
      if (frame.shoutTriggered) {
        spawnShoutBurst(viewport, aurora.hue, frame.shoutIntensity);
      }

      for (let i = shockwaves.length - 1; i >= 0; i -= 1) {
        const wave = shockwaves[i];
        wave.radius += wave.speed * dt;
        const progress = wave.radius / wave.maxRadius;
        if (progress >= 1) {
          shockwaves.splice(i, 1);
          continue;
        }
        wave.alpha = clamp((1 - progress) * (1 - progress), 0, 1);
      }

      const burstDrag = Math.exp(-dt * 2.6);
      for (let i = burstParticles.length - 1; i >= 0; i -= 1) {
        const bp = burstParticles[i];
        bp.age += dt;
        if (bp.age >= bp.maxAge) {
          burstParticles.splice(i, 1);
          continue;
        }
        bp.vx *= burstDrag;
        bp.vy *= burstDrag;
        bp.x += bp.vx * dt;
        bp.y += bp.vy * dt;
        const lifeT = bp.age / bp.maxAge;
        bp.alpha = clamp(1 - lifeT * lifeT, 0, 1);
      }

      // 4. Clap crisp center spark explosion
      if (frame.clapTriggered) {
        spawnClapSparks(viewport, frame.clapIntensity);
      }

      clapFlash *= Math.exp(-dt * 12);
      if (clapFlash < 0.005) clapFlash = 0;

      const sparkDrag = Math.exp(-dt * 5.2);
      for (let i = clapSparks.length - 1; i >= 0; i -= 1) {
        const sp = clapSparks[i];
        sp.age += dt;
        if (sp.age >= sp.maxAge) {
          clapSparks.splice(i, 1);
          continue;
        }
        sp.prevX = sp.x;
        sp.prevY = sp.y;
        sp.vx *= sparkDrag;
        sp.vy *= sparkDrag;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        const lifeT = sp.age / sp.maxAge;
        sp.alpha = clamp(1 - lifeT, 0, 1);
      }

      return {
        timeSec,
        aurora: { ...aurora },
        fireflies,
        shockwaves,
        burstParticles,
        clapSparks,
        clapFlash,
        calibrationProgress: frame.calibrationProgress,
        isCalibrating: frame.isCalibrating,
      };
    },
  };
}
