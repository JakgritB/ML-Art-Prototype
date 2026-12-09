export interface MotionPoint {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly visibility?: number;
}
export interface MotionTarget { readonly id: number; readonly x: number; readonly y: number; readonly radius: number }
export interface MotionCombatResult { readonly player: {x: number; y: number} | null; readonly hits: readonly number[] }

interface LimbSample { x: number; y: number; z: number; at: number }

const POSE_LEFT_SHOULDER = 11;
const POSE_RIGHT_SHOULDER = 12;
const POSE_LEFT_WRIST = 15;
const POSE_RIGHT_WRIST = 16;
const POSE_LEFT_HIP = 23;
const POSE_RIGHT_HIP = 24;
const POSE_LEFT_ANKLE = 27;
const POSE_RIGHT_ANKLE = 28;

const LIMBS = [
  { tip: POSE_LEFT_WRIST, anchor: POSE_LEFT_SHOULDER, kind: 'punch' },
  { tip: POSE_RIGHT_WRIST, anchor: POSE_RIGHT_SHOULDER, kind: 'punch' },
  { tip: POSE_LEFT_ANKLE, anchor: POSE_LEFT_HIP, kind: 'kick' },
  { tip: POSE_RIGHT_ANKLE, anchor: POSE_RIGHT_HIP, kind: 'kick' },
] as const;

const AIM_ASSIST_RADIUS = 0.12;
const HIT_COOLDOWN_MS = 400;
const STRIKE_MIN_SPEED = 0.5;
const SWING_MIN_SPEED = 0.55;
const SWING_MIN_EXTENSION = 0.14;
const SWING_MAX_RETRACT = 0.08;

const visible = (p: MotionPoint | undefined): p is MotionPoint =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility ?? 1) >= 0.5;

/** Detects outward strikes, towards-camera jabs, and sweeping punches/kicks while rejecting stationary limbs, withdrawals, and whole-body translation. */
export function createMotionCombat() {
  let player: {x: number; y: number} | null = null;
  const previous = new Map<number, LimbSample>();
  const lastHit = new Map<number, number>();
  return {
    update(points: readonly MotionPoint[], targets: readonly MotionTarget[], at: number): MotionCombatResult {
      const hips = [points[POSE_LEFT_HIP], points[POSE_RIGHT_HIP]].filter(visible);
      if (hips.length) player = {x: hips.reduce((n, p) => n + p.x, 0) / hips.length, y: hips.reduce((n, p) => n + p.y, 0) / hips.length};
      const hits: number[] = [];
      for (const limb of LIMBS) {
        const point = points[limb.tip];
        const anchor = points[limb.anchor];
        if (!visible(point) || !visible(anchor)) { previous.delete(limb.tip); continue; }
        const sample: LimbSample = { x: point.x - anchor.x, y: point.y - anchor.y, z: (point.z ?? 0) - (anchor.z ?? 0), at };
        const prior = previous.get(limb.tip);
        previous.set(limb.tip, sample);
        if (!prior) continue;
        const delta = at - prior.at;
        if (delta <= 0 || delta > 400) continue;
        const dt = delta / 1000;
        const currentDist = Math.hypot(sample.x, sample.y);
        const priorDist = Math.hypot(prior.x, prior.y);
        const outward = currentDist - priorDist;
        const towardsCamera = prior.z - sample.z;
        const planarSwing = Math.hypot(sample.x - prior.x, sample.y - prior.y);
        const isOutwardOrDepthStrike = Math.max(outward, towardsCamera) / dt >= STRIKE_MIN_SPEED;
        const isSweepStrike =
          planarSwing / dt >= SWING_MIN_SPEED &&
          (limb.kind === 'kick' || currentDist >= SWING_MIN_EXTENSION) &&
          outward >= -SWING_MAX_RETRACT &&
          sample.z - prior.z <= 0.06;
        if (!isOutwardOrDepthStrike && !isSweepStrike) continue;

        let nearestTarget: MotionTarget | null = null;
        let nearestDist = Infinity;
        for (const t of targets) {
          if (at - (lastHit.get(t.id) ?? -Infinity) < HIT_COOLDOWN_MS) continue;
          const dist = Math.hypot(t.x - point.x, t.y - point.y);
          if (dist <= t.radius + AIM_ASSIST_RADIUS && dist < nearestDist) {
            nearestDist = dist;
            nearestTarget = t;
          }
        }
        if (nearestTarget) {
          hits.push(nearestTarget.id);
          lastHit.set(nearestTarget.id, at);
        }
      }
      return { player, hits };
    },
    resetTracking() { previous.clear(); },
    reset() { player = null; previous.clear(); lastHit.clear(); },
  };
}
