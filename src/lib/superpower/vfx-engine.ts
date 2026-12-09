import type {
  GestureClassificationFrame,
  Point2D,
  SuperpowerGesture,
} from './gesture-classifier';

export interface StageRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ViewportTransform {
  readonly width: number;
  readonly height: number;
  readonly drawRect: StageRect;
  readonly mirror: boolean;
}

export type GlowPalette = 'cyan' | 'violet' | 'amber' | 'white';

export type VfxParticleKind =
  | 'orb-spark'
  | 'trail-spark'
  | 'charge-vortex'
  | 'burst-spark'
  | 'arc-spark';

export interface VfxParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  ageMs: number;
  maxAgeMs: number;
  palette: GlowPalette;
  kind: VfxParticleKind;
}

export interface TrailNode {
  x: number;
  y: number;
  ageMs: number;
  maxAgeMs: number;
  width: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  thickness: number;
  ageMs: number;
  maxAgeMs: number;
  palette: GlowPalette;
}

export interface LightningBolt {
  readonly points: readonly Point2D[];
  readonly thickness: number;
  readonly alpha: number;
  readonly palette: GlowPalette;
}

export interface EnergyOrbState {
  readonly intensity: number;
  readonly rotation: number;
  readonly pulsePhase: number;
  readonly baseRadius: number;
}

export interface FistChargeState {
  readonly intensity: number;
  readonly chargeLevel: number;
  readonly rotation: number;
}

export interface SuperpowerVfxState {
  readonly activeGesture: SuperpowerGesture;
  readonly primaryPalm: Point2D | null;
  readonly secondaryPalm: Point2D | null;
  readonly indexTip: Point2D | null;
  readonly orb: EnergyOrbState;
  readonly charge: FistChargeState;
  readonly trail: readonly TrailNode[];
  readonly extraTrails?: readonly (readonly TrailNode[])[];
  readonly shockwaves: readonly ShockwaveRing[];
  readonly lightningBolts: readonly LightningBolt[];
  readonly arcEndpoints?: readonly Point2D[];
  readonly extraOrbs?: readonly Point2D[];
  readonly extraIndexTips?: readonly Point2D[];
  readonly extraFistPalms?: readonly Point2D[];
  readonly particles: readonly VfxParticle[];
  readonly screenFlash: number;
  readonly burstHighlightMs: number;
}

export type VfxQualityTier = 'high' | 'medium' | 'low';

export interface PerformanceProfile {
  readonly tier: VfxQualityTier;
  readonly cameraWidth: number;
  readonly cameraHeight: number;
  readonly maxParticles: number;
  readonly minInferenceIntervalMs: number;
}

export interface AdaptivePerformanceGuardOptions {
  slowFrameThresholdMs?: number;
  consecutiveSlowFramesToStepDown?: number;
}

export interface AdaptivePerformanceUpdate {
  readonly profile: PerformanceProfile;
  readonly steppedDown: boolean;
}

export interface AdaptivePerformanceGuard {
  recordSample(durationMs: number): AdaptivePerformanceUpdate;
  getProfile(): PerformanceProfile;
  reset(): void;
}

export const PERFORMANCE_PROFILES: Record<VfxQualityTier, PerformanceProfile> = {
  high: {
    tier: 'high',
    cameraWidth: 640,
    cameraHeight: 480,
    maxParticles: 160,
    minInferenceIntervalMs: 33,
  },
  medium: {
    tier: 'medium',
    cameraWidth: 480,
    cameraHeight: 360,
    maxParticles: 90,
    minInferenceIntervalMs: 45,
  },
  low: {
    tier: 'low',
    cameraWidth: 320,
    cameraHeight: 240,
    maxParticles: 50,
    minInferenceIntervalMs: 60,
  },
};

const TIER_ORDER: readonly VfxQualityTier[] = ['high', 'medium', 'low'];

export function createAdaptivePerformanceGuard(
  options: AdaptivePerformanceGuardOptions = {}
): AdaptivePerformanceGuard {
  const slowThresholdMs = options.slowFrameThresholdMs ?? 42;
  const consecutiveLimit = Math.max(
    1,
    options.consecutiveSlowFramesToStepDown ?? 6
  );

  let tierIndex = 0;
  let consecutiveSlow = 0;

  return {
    recordSample(durationMs: number): AdaptivePerformanceUpdate {
      if (durationMs > slowThresholdMs) {
        consecutiveSlow += 1;
        if (
          consecutiveSlow >= consecutiveLimit &&
          tierIndex < TIER_ORDER.length - 1
        ) {
          tierIndex += 1;
          consecutiveSlow = 0;
          return {
            profile: PERFORMANCE_PROFILES[TIER_ORDER[tierIndex]],
            steppedDown: true,
          };
        }
      } else {
        consecutiveSlow = 0;
      }

      return {
        profile: PERFORMANCE_PROFILES[TIER_ORDER[tierIndex]],
        steppedDown: false,
      };
    },

    getProfile(): PerformanceProfile {
      return PERFORMANCE_PROFILES[TIER_ORDER[tierIndex]];
    },

    reset(): void {
      tierIndex = 0;
      consecutiveSlow = 0;
    },
  };
}

export interface SuperpowerVfxEngineOptions {
  random?: () => number;
  maxParticles?: number;
}

export interface SuperpowerVfxEngine {
  applyGestureFrame(
    frame: GestureClassificationFrame,
    viewport: ViewportTransform
  ): void;
  step(dtMs: number, viewportWidth: number, viewportHeight: number): void;
  setMaxParticles(limit: number): void;
  getState(): SuperpowerVfxState;
  reset(): void;
}

const DEFAULT_MAX_PARTICLES = 160;
const HAND_SMOOTHING_RATE = 18; // Exponential decay rate (1/s) for 60 FPS interpolation
const TRAIL_MAX_AGE_MS = 650;
const TRAIL_MIN_SEGMENT_PX = 4;

export function computeCoverDrawRect(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number
): StageRect {
  if (
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    targetWidth <= 0 ||
    targetHeight <= 0
  ) {
    return { x: 0, y: 0, width: Math.max(1, targetWidth), height: Math.max(1, targetHeight) };
  }

  const sourceAspect = sourceWidth / sourceHeight;
  const targetAspect = targetWidth / targetHeight;

  if (sourceAspect > targetAspect) {
    const drawHeight = targetHeight;
    const drawWidth = targetHeight * sourceAspect;
    return {
      x: Math.round((targetWidth - drawWidth) / 2),
      y: 0,
      width: Math.round(drawWidth),
      height: Math.round(drawHeight),
    };
  }

  const drawWidth = targetWidth;
  const drawHeight = targetWidth / sourceAspect;
  return {
    x: 0,
    y: Math.round((targetHeight - drawHeight) / 2),
    width: Math.round(drawWidth),
    height: Math.round(drawHeight),
  };
}

export function projectNormalizedPoint(
  point: Point2D,
  drawRect: StageRect,
  mirror: boolean
): Point2D {
  const nx = mirror ? 1 - point.x : point.x;
  return {
    x: drawRect.x + nx * drawRect.width,
    y: drawRect.y + point.y * drawRect.height,
  };
}

function approachAnchor(
  current: Point2D | null,
  target: Point2D | null,
  alpha: number
): Point2D | null {
  if (!target) return null;
  if (!current) return { x: target.x, y: target.y };
  return {
    x: current.x + (target.x - current.x) * alpha,
    y: current.y + (target.y - current.y) * alpha,
  };
}

export function createSuperpowerVfxEngine(
  options: SuperpowerVfxEngineOptions = {}
): SuperpowerVfxEngine {
  const random = options.random ?? Math.random;
  let maxParticles = Math.max(16, options.maxParticles ?? DEFAULT_MAX_PARTICLES);

  let activeGesture: SuperpowerGesture = 'none';
  let targetPrimaryPalm: Point2D | null = null;
  let targetSecondaryPalm: Point2D | null = null;
  let targetIndexTip: Point2D | null = null;

  let smoothPrimaryPalm: Point2D | null = null;
  let smoothSecondaryPalm: Point2D | null = null;
  let smoothIndexTip: Point2D | null = null;

  let orbIntensity = 0;
  let orbRotation = 0;
  let orbPulsePhase = 0;
  let orbSparkAccumMs = 0;

  let chargeIntensity = 0;
  let chargeLevel = 0;
  let chargeRotation = 0;
  let chargeSparkAccumMs = 0;

  let screenFlash = 0;
  let burstHighlightMs = 0;

  let trailSparkAccumMs = 0;
  let lightningRegenAccumMs = 0;
  let arcSparkAccumMs = 0;

  let particles: VfxParticle[] = [];
  let trail: TrailNode[] = [];
  let shockwaves: ShockwaveRing[] = [];
  let lightningBolts: LightningBolt[] = [];
  let targetArcPairs: { first: Point2D; second: Point2D }[] = [];
  let extraOrbs: Point2D[] = [];
  let extraIndexTips: { id: number; tip: Point2D }[] = [];
  let extraFistPalms: Point2D[] = [];
  const extraTrails = new Map<number, TrailNode[]>();

  const generateBoltPoints = (
    start: Point2D,
    end: Point2D,
    segments: number,
    jitterScale: number
  ): Point2D[] => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.max(1, Math.hypot(dx, dy));
    const perpX = -dy / length;
    const perpY = dx / length;
    const maxOffset = Math.min(72, Math.max(14, length * jitterScale));

    const points: Point2D[] = [{ x: start.x, y: start.y }];
    let prevDisp = 0;
    for (let i = 1; i < segments; i += 1) {
      const t = i / segments;
      // Envelope tapers displacement smoothly to zero at both palms
      const envelope = Math.sin(t * Math.PI);
      const disp =
        prevDisp * 0.35 + (random() * 2 - 1) * maxOffset * envelope;
      prevDisp = disp;
      points.push({
        x: start.x + dx * t + perpX * disp,
        y: start.y + dy * t + perpY * disp,
      });
    }
    points.push({ x: end.x, y: end.y });
    return points;
  };

  const regenerateLightningBoltsForPairs = (
    pairs: readonly { first: Point2D; second: Point2D }[]
  ) => {
    const nextBolts: LightningBolt[] = [];
    for (const pair of pairs) {
      const distance = Math.hypot(
        pair.second.x - pair.first.x,
        pair.second.y - pair.first.y
      );
      const segments = Math.max(8, Math.min(18, Math.round(distance / 36)));
      nextBolts.push(
        {
          points: generateBoltPoints(pair.first, pair.second, segments, 0.14),
          thickness: 3.4,
          alpha: 0.98,
          palette: 'white',
        },
        {
          points: generateBoltPoints(pair.first, pair.second, segments, 0.2),
          thickness: 2.2,
          alpha: 0.78,
          palette: 'cyan',
        },
        {
          points: generateBoltPoints(
            pair.first,
            pair.second,
            Math.max(6, segments - 2),
            0.24
          ),
          thickness: 1.5,
          alpha: 0.58,
          palette: 'violet',
        }
      );
    }
    lightningBolts = nextBolts;
  };

  const pushParticle = (particle: VfxParticle) => {
    if (particles.length >= maxParticles) {
      particles.shift();
    }
    particles.push(particle);
  };

  const spawnShockwaveBurst = (
    origin: Point2D,
    burstPower: number,
    viewportWidth: number,
    viewportHeight: number
  ) => {
    const diagonal = Math.hypot(viewportWidth, viewportHeight);
    const maxRadius = Math.max(480, diagonal * 0.92);
    const power = Math.max(0.25, Math.min(1, burstPower));

    shockwaves.push(
      {
        x: origin.x,
        y: origin.y,
        radius: 18,
        maxRadius,
        thickness: 14 + power * 10,
        ageMs: 0,
        maxAgeMs: 760,
        palette: 'amber',
      },
      {
        x: origin.x,
        y: origin.y,
        radius: 6,
        maxRadius: maxRadius * 0.78,
        thickness: 8 + power * 6,
        ageMs: 0,
        maxAgeMs: 620,
        palette: 'cyan',
      }
    );

    screenFlash = Math.min(0.85, 0.45 + power * 0.4);
    burstHighlightMs = 650;

    const sparkCount = Math.min(
      Math.max(18, Math.round(maxParticles * 0.35)),
      Math.round(24 + power * 36)
    );
    for (let i = 0; i < sparkCount; i += 1) {
      const angle =
        (i / sparkCount) * Math.PI * 2 + (random() - 0.5) * 0.18;
      const speed = (240 + random() * 480) * (0.7 + power * 0.5);
      pushParticle({
        x: origin.x + Math.cos(angle) * 10,
        y: origin.y + Math.sin(angle) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 12 + random() * 18,
        ageMs: 0,
        maxAgeMs: 480 + random() * 360,
        palette: i % 3 === 0 ? 'white' : i % 2 === 0 ? 'amber' : 'cyan',
        kind: 'burst-spark',
      });
    }
  };

  return {
    applyGestureFrame(frame, viewport): void {
      activeGesture = frame.activeGesture;
      chargeLevel = frame.chargeLevel;

      targetPrimaryPalm = frame.primaryPalm
        ? projectNormalizedPoint(frame.primaryPalm, viewport.drawRect, viewport.mirror)
        : null;
      targetSecondaryPalm = frame.secondaryPalm
        ? projectNormalizedPoint(frame.secondaryPalm, viewport.drawRect, viewport.mirror)
        : null;
      targetIndexTip = frame.indexTip
        ? projectNormalizedPoint(frame.indexTip, viewport.drawRect, viewport.mirror)
        : null;

      if (targetPrimaryPalm && !smoothPrimaryPalm) {
        smoothPrimaryPalm = { ...targetPrimaryPalm };
      }
      if (targetSecondaryPalm && !smoothSecondaryPalm) {
        smoothSecondaryPalm = { ...targetSecondaryPalm };
      }
      if (targetIndexTip && !smoothIndexTip) {
        smoothIndexTip = { ...targetIndexTip };
      }

      // Multi-hand projections for concurrent orbs, trails, fists, and cross-performer arcs
      const pairs = frame.arcPairs ?? [];
      targetArcPairs = pairs.map((pair) => ({
        first: projectNormalizedPoint(pair.firstPalm, viewport.drawRect, viewport.mirror),
        second: projectNormalizedPoint(pair.secondPalm, viewport.drawRect, viewport.mirror),
      }));

      const nextExtraOrbs: Point2D[] = [];
      const nextExtraIndexTips: { id: number; tip: Point2D }[] = [];
      const nextExtraFistPalms: Point2D[] = [];
      let skippedPrimaryOrb = false;
      let skippedPrimaryIndex = false;
      let skippedPrimaryFist = false;

      let handIdx = 0;
      for (const hand of frame.activeHands ?? []) {
        const slotId = hand.id ?? 1000 + handIdx++;
        if (hand.pose === 'open-palm' && !hand.inArc) {
          if (frame.activeGesture === 'open-palm' && !skippedPrimaryOrb) {
            skippedPrimaryOrb = true;
            continue;
          }
          nextExtraOrbs.push(
            projectNormalizedPoint(hand.palm, viewport.drawRect, viewport.mirror)
          );
        } else if (hand.pose === 'index-point') {
          if (frame.activeGesture === 'index-point' && !skippedPrimaryIndex) {
            skippedPrimaryIndex = true;
            continue;
          }
          nextExtraIndexTips.push({
            id: slotId,
            tip: projectNormalizedPoint(hand.indexTip, viewport.drawRect, viewport.mirror),
          });
        } else if (hand.pose === 'fist-charge') {
          if (frame.activeGesture === 'fist-charge' && !skippedPrimaryFist) {
            skippedPrimaryFist = true;
            continue;
          }
          nextExtraFistPalms.push(
            projectNormalizedPoint(hand.palm, viewport.drawRect, viewport.mirror)
          );
        }
      }
      extraOrbs = nextExtraOrbs;
      extraIndexTips = nextExtraIndexTips;
      extraFistPalms = nextExtraFistPalms;

      const burstEvents = frame.events.filter((e) => e.type === 'fist-burst');
      if (burstEvents.length > 0) {
        for (const ev of burstEvents) {
          const origin = projectNormalizedPoint(
            ev.origin,
            viewport.drawRect,
            viewport.mirror
          );
          spawnShockwaveBurst(
            origin,
            ev.chargeLevel,
            viewport.width,
            viewport.height
          );
        }
      } else if (frame.burstTriggered) {
        const origin = frame.burstOrigin
          ? projectNormalizedPoint(frame.burstOrigin, viewport.drawRect, viewport.mirror)
          : smoothPrimaryPalm ?? { x: viewport.width * 0.5, y: viewport.height * 0.5 };
        spawnShockwaveBurst(
          origin,
          frame.burstChargeLevel,
          viewport.width,
          viewport.height
        );
      }
    },

    step(dtMs, viewportWidth, viewportHeight): void {
      const clampedDtMs = Math.max(0, Math.min(dtMs, 100));
      const dtSec = clampedDtMs / 1000;
      const smoothAlpha = 1 - Math.exp(-dtSec * HAND_SMOOTHING_RATE);

      smoothPrimaryPalm = approachAnchor(
        smoothPrimaryPalm,
        targetPrimaryPalm,
        smoothAlpha
      );
      smoothSecondaryPalm = approachAnchor(
        smoothSecondaryPalm,
        targetSecondaryPalm,
        smoothAlpha
      );
      smoothIndexTip = approachAnchor(smoothIndexTip, targetIndexTip, smoothAlpha);

      const minDim = Math.max(1, Math.min(viewportWidth, viewportHeight));

      // 1. Energy Orb (open-palm)
      const orbTarget = activeGesture === 'open-palm' && smoothPrimaryPalm ? 1 : 0;
      const orbRamp = orbTarget > orbIntensity ? dtSec * 6.5 : dtSec * 4.5;
      if (orbTarget > orbIntensity) {
        orbIntensity = Math.min(1, orbIntensity + orbRamp);
      } else {
        orbIntensity = Math.max(0, orbIntensity - orbRamp);
      }
      orbRotation += dtSec * 2.2;
      orbPulsePhase += dtSec * 4.6;

      if (activeGesture === 'open-palm' && smoothPrimaryPalm) {
        orbSparkAccumMs += clampedDtMs;
        while (orbSparkAccumMs >= 32) {
          orbSparkAccumMs -= 32;
          const angle = random() * Math.PI * 2;
          const radius = minDim * (0.04 + random() * 0.06);
          const speed = 28 + random() * 45;
          pushParticle({
            x: smoothPrimaryPalm.x + Math.cos(angle) * radius,
            y: smoothPrimaryPalm.y + Math.sin(angle) * radius,
            vx: -Math.sin(angle) * speed + (random() - 0.5) * 18,
            vy: Math.cos(angle) * speed - 12 + (random() - 0.5) * 18,
            size: 10 + random() * 14,
            ageMs: 0,
            maxAgeMs: 420 + random() * 300,
            palette: random() > 0.3 ? 'cyan' : 'white',
            kind: 'orb-spark',
          });
        }
      }

      // 2. Neon Light Trail (index-point)
      if (activeGesture === 'index-point' && smoothIndexTip) {
        const lastNode = trail[trail.length - 1];
        const moveDist = lastNode
          ? Math.hypot(smoothIndexTip.x - lastNode.x, smoothIndexTip.y - lastNode.y)
          : Infinity;
        if (moveDist >= TRAIL_MIN_SEGMENT_PX || trail.length === 0) {
          trail.push({
            x: smoothIndexTip.x,
            y: smoothIndexTip.y,
            ageMs: 0,
            maxAgeMs: TRAIL_MAX_AGE_MS,
            width: Math.max(6, minDim * 0.018),
          });
        }

        trailSparkAccumMs += clampedDtMs;
        while (trailSparkAccumMs >= 22) {
          trailSparkAccumMs -= 22;
          const angle = random() * Math.PI * 2;
          const speed = 24 + random() * 85;
          pushParticle({
            x: smoothIndexTip.x + (random() - 0.5) * 6,
            y: smoothIndexTip.y + (random() - 0.5) * 6,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 10,
            size: 8 + random() * 12,
            ageMs: 0,
            maxAgeMs: 300 + random() * 280,
            palette: random() > 0.45 ? 'violet' : 'cyan',
            kind: 'trail-spark',
          });
        }
      }

      // 3. Fist Charge inward vortex (fist-charge)
      const chargeTarget =
        activeGesture === 'fist-charge' && smoothPrimaryPalm ? 1 : 0;
      const chargeRamp = chargeTarget > chargeIntensity ? dtSec * 6 : dtSec * 7;
      if (chargeTarget > chargeIntensity) {
        chargeIntensity = Math.min(1, chargeIntensity + chargeRamp);
      } else {
        chargeIntensity = Math.max(0, chargeIntensity - chargeRamp);
      }
      chargeRotation += dtSec * (3.2 + chargeLevel * 4.5);

      if (activeGesture === 'fist-charge' && smoothPrimaryPalm) {
        chargeSparkAccumMs += clampedDtMs;
        const spawnIntervalMs = Math.max(14, 34 - chargeLevel * 18);
        while (chargeSparkAccumMs >= spawnIntervalMs) {
          chargeSparkAccumMs -= spawnIntervalMs;
          const angle = random() * Math.PI * 2;
          const spawnRadius = minDim * (0.14 + random() * 0.14);
          const radialSpeed = 160 + chargeLevel * 180 + random() * 80;
          const tangentSpeed = 45 + chargeLevel * 55;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          pushParticle({
            x: smoothPrimaryPalm.x + cos * spawnRadius,
            y: smoothPrimaryPalm.y + sin * spawnRadius,
            vx: -cos * radialSpeed - sin * tangentSpeed,
            vy: -sin * radialSpeed + cos * tangentSpeed,
            size: 10 + random() * 14,
            ageMs: 0,
            maxAgeMs: 420 + random() * 200,
            palette: random() > 0.35 ? 'amber' : 'white',
            kind: 'charge-vortex',
          });
        }
      }

      // 4. Shockwave rings & screen flash decay
      if (screenFlash > 0) {
        screenFlash = Math.max(0, screenFlash - dtSec * 3.1);
      }
      if (burstHighlightMs > 0) {
        burstHighlightMs = Math.max(0, burstHighlightMs - clampedDtMs);
      }
      if (shockwaves.length > 0) {
        const nextShockwaves: ShockwaveRing[] = [];
        for (const ring of shockwaves) {
          ring.ageMs += clampedDtMs;
          if (ring.ageMs >= ring.maxAgeMs) continue;
          const progress = ring.ageMs / ring.maxAgeMs;
          const eased = 1 - Math.pow(1 - progress, 3);
          ring.radius = 12 + (ring.maxRadius - 12) * eased;
          nextShockwaves.push(ring);
        }
        shockwaves = nextShockwaves;
      }

      // 5. Two-Hand & Multi-Performer Lightning Arcs (two-hand-arc)
      const activePairs: { first: Point2D; second: Point2D }[] =
        activeGesture === 'two-hand-arc'
          ? targetArcPairs.length > 0
            ? targetArcPairs
            : smoothPrimaryPalm && smoothSecondaryPalm
              ? [{ first: smoothPrimaryPalm, second: smoothSecondaryPalm }]
              : []
          : [];

      if (activePairs.length > 0) {
        lightningRegenAccumMs += clampedDtMs;
        if (lightningBolts.length === 0 || lightningRegenAccumMs >= 44) {
          lightningRegenAccumMs = 0;
          regenerateLightningBoltsForPairs(activePairs);
        }

        arcSparkAccumMs += clampedDtMs;
        while (arcSparkAccumMs >= 26) {
          arcSparkAccumMs -= 26;
          for (const pair of activePairs) {
            const t = 0.15 + random() * 0.7;
            const sx = pair.first.x + (pair.second.x - pair.first.x) * t;
            const sy = pair.first.y + (pair.second.y - pair.first.y) * t;
            const angle = random() * Math.PI * 2;
            const speed = 50 + random() * 140;
            pushParticle({
              x: sx + (random() - 0.5) * 16,
              y: sy + (random() - 0.5) * 16,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              size: 8 + random() * 12,
              ageMs: 0,
              maxAgeMs: 220 + random() * 200,
              palette: random() > 0.35 ? 'cyan' : 'white',
              kind: 'arc-spark',
            });
          }
        }
      } else if (lightningBolts.length > 0) {
        lightningBolts = [];
        lightningRegenAccumMs = 0;
      }

      // Emit light sparks for additional concurrent multi-hand gestures
      if (extraOrbs.length > 0 && random() < dtSec * 14) {
        const palm = extraOrbs[Math.floor(random() * extraOrbs.length)];
        const angle = random() * Math.PI * 2;
        const radius = minDim * 0.05;
        pushParticle({
          x: palm.x + Math.cos(angle) * radius,
          y: palm.y + Math.sin(angle) * radius,
          vx: -Math.sin(angle) * 35,
          vy: Math.cos(angle) * 35 - 10,
          size: 10 + random() * 10,
          ageMs: 0,
          maxAgeMs: 360,
          palette: 'cyan',
          kind: 'orb-spark',
        });
      }
      if (extraIndexTips.length > 0) {
        for (const item of extraIndexTips) {
          const list = extraTrails.get(item.id) ?? [];
          const last = list[list.length - 1];
          const dist = last
            ? Math.hypot(item.tip.x - last.x, item.tip.y - last.y)
            : Infinity;
          if (dist >= TRAIL_MIN_SEGMENT_PX || list.length === 0) {
            list.push({
              x: item.tip.x,
              y: item.tip.y,
              ageMs: 0,
              maxAgeMs: TRAIL_MAX_AGE_MS,
              width: Math.max(5, minDim * 0.016),
            });
            extraTrails.set(item.id, list);
          }
        }
        if (random() < dtSec * 18) {
          const chosen = extraIndexTips[Math.floor(random() * extraIndexTips.length)].tip;
          const angle = random() * Math.PI * 2;
          pushParticle({
            x: chosen.x,
            y: chosen.y,
            vx: Math.cos(angle) * 45,
            vy: Math.sin(angle) * 45 - 8,
            size: 8 + random() * 10,
            ageMs: 0,
            maxAgeMs: 280,
            palette: 'violet',
            kind: 'trail-spark',
          });
        }
      }

      // Age & prune extra per-hand trails
      for (const [id, nodes] of extraTrails.entries()) {
        const nextNodes: TrailNode[] = [];
        for (const node of nodes) {
          node.ageMs += clampedDtMs;
          if (node.ageMs < node.maxAgeMs) {
            nextNodes.push(node);
          }
        }
        if (nextNodes.length > 0) {
          extraTrails.set(id, nextNodes);
        } else {
          extraTrails.delete(id);
        }
      }

      // Age & prune trail nodes
      if (trail.length > 0) {
        const nextTrail: TrailNode[] = [];
        for (const node of trail) {
          node.ageMs += clampedDtMs;
          if (node.ageMs < node.maxAgeMs) {
            nextTrail.push(node);
          }
        }
        trail = nextTrail;
      }

      // Integrate & prune particles
      if (particles.length > 0) {
        const drag = Math.pow(0.96, clampedDtMs / 16);
        const nextParticles: VfxParticle[] = [];
        for (const p of particles) {
          p.ageMs += clampedDtMs;
          if (p.ageMs >= p.maxAgeMs) continue;
          p.x += p.vx * dtSec;
          p.y += p.vy * dtSec;
          if (p.kind === 'charge-vortex' && smoothPrimaryPalm) {
            const dx = smoothPrimaryPalm.x - p.x;
            const dy = smoothPrimaryPalm.y - p.y;
            const distToCenter = Math.hypot(dx, dy);
            if (distToCenter < 12) {
              continue;
            }
            const pull = (260 + chargeLevel * 220) * dtSec;
            p.vx += (dx / distToCenter) * pull;
            p.vy += (dy / distToCenter) * pull;
          } else {
            p.vx *= drag;
            p.vy *= drag;
          }
          nextParticles.push(p);
        }
        particles = nextParticles;
      }
    },

    setMaxParticles(limit: number): void {
      maxParticles = Math.max(16, Math.round(limit));
      if (particles.length > maxParticles) {
        particles = particles.slice(particles.length - maxParticles);
      }
    },

    getState(): SuperpowerVfxState {
      return {
        activeGesture,
        primaryPalm: smoothPrimaryPalm,
        secondaryPalm: smoothSecondaryPalm,
        indexTip: smoothIndexTip,
        orb: {
          intensity: orbIntensity,
          rotation: orbRotation,
          pulsePhase: orbPulsePhase,
          baseRadius: 56,
        },
        charge: {
          intensity: chargeIntensity,
          chargeLevel,
          rotation: chargeRotation,
        },
        trail,
        extraTrails: Array.from(extraTrails.values()),
        shockwaves,
        lightningBolts,
        arcEndpoints:
          activeGesture === 'two-hand-arc'
            ? targetArcPairs.flatMap((pair) => [pair.first, pair.second])
            : [],
        extraOrbs,
        extraIndexTips: extraIndexTips.map((item) => item.tip),
        extraFistPalms,
        particles,
        screenFlash,
        burstHighlightMs,
      };
    },

    reset(): void {
      activeGesture = 'none';
      targetPrimaryPalm = null;
      targetSecondaryPalm = null;
      targetIndexTip = null;
      smoothPrimaryPalm = null;
      smoothSecondaryPalm = null;
      smoothIndexTip = null;
      orbIntensity = 0;
      orbRotation = 0;
      orbPulsePhase = 0;
      orbSparkAccumMs = 0;
      chargeIntensity = 0;
      chargeLevel = 0;
      chargeRotation = 0;
      chargeSparkAccumMs = 0;
      screenFlash = 0;
      burstHighlightMs = 0;
      trailSparkAccumMs = 0;
      lightningRegenAccumMs = 0;
      arcSparkAccumMs = 0;
      particles = [];
      trail = [];
      shockwaves = [];
      lightningBolts = [];
      targetArcPairs = [];
      extraOrbs = [];
      extraIndexTips = [];
      extraFistPalms = [];
      extraTrails.clear();
    },
  };
}
