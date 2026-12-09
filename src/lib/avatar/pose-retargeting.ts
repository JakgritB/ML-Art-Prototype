export const POSE_LANDMARK_INDEX = {
  nose: 0,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

export type AvatarJointId = keyof typeof POSE_LANDMARK_INDEX;

export const AVATAR_JOINT_IDS: readonly AvatarJointId[] = Object.keys(
  POSE_LANDMARK_INDEX
) as AvatarJointId[];

export type AvatarStyleId = 'cyber' | 'puppet' | 'mascot';

export interface AvatarStylePreset {
  readonly id: AvatarStyleId;
  readonly labelTh: string;
  readonly labelEn: string;
  readonly primaryHex: string;
  readonly secondaryHex: string;
  readonly accentHex: string;
  readonly glowHex: string;
  readonly fillHex: string;
  readonly headScale: number;
  readonly limbWidthScale: number;
}

export const AVATAR_STYLES: readonly AvatarStylePreset[] = [
  {
    id: 'cyber',
    labelTh: 'ไซเบอร์',
    labelEn: 'Cyber',
    primaryHex: '#22d3ee',
    secondaryHex: '#34d399',
    accentHex: '#e879f9',
    glowHex: '#22d3ee',
    fillHex: '#07141f',
    headScale: 1.0,
    limbWidthScale: 1.0,
  },
  {
    id: 'puppet',
    labelTh: 'หุ่นเงา',
    labelEn: 'Puppet',
    primaryHex: '#fbbf24',
    secondaryHex: '#fde68a',
    accentHex: '#f97316',
    glowHex: '#f59e0b',
    fillHex: '#0c0907',
    headScale: 1.04,
    limbWidthScale: 0.92,
  },
  {
    id: 'mascot',
    labelTh: 'มาสคอต',
    labelEn: 'Mascot',
    primaryHex: '#34d399',
    secondaryHex: '#fef08a',
    accentHex: '#fb7185',
    glowHex: '#34d399',
    fillHex: '#064e3b',
    headScale: 1.32,
    limbWidthScale: 1.38,
  },
] as const;

export function getAvatarStylePreset(id: AvatarStyleId): AvatarStylePreset {
  const found = AVATAR_STYLES.find((style) => style.id === id);
  return found ?? AVATAR_STYLES[0];
}

export const AVATAR_X_OFFSET_MIN = -0.6;
export const AVATAR_X_OFFSET_MAX = 0.6;
export const AVATAR_DEFAULT_X_OFFSET = 0;

export const AVATAR_Y_OFFSET_MIN = -0.5;
export const AVATAR_Y_OFFSET_MAX = 0.5;
export const AVATAR_DEFAULT_Y_OFFSET = 0;

export const AVATAR_SCALE_MIN = 0.5;
export const AVATAR_SCALE_MAX = 3.0;
export const AVATAR_DEFAULT_SCALE = 1.0;

export function clampAvatarXOffset(xOffset: number): number {
  if (!Number.isFinite(xOffset)) return AVATAR_DEFAULT_X_OFFSET;
  return Math.max(AVATAR_X_OFFSET_MIN, Math.min(AVATAR_X_OFFSET_MAX, xOffset));
}

export function clampAvatarYOffset(yOffset: number): number {
  if (!Number.isFinite(yOffset)) return AVATAR_DEFAULT_Y_OFFSET;
  return Math.max(AVATAR_Y_OFFSET_MIN, Math.min(AVATAR_Y_OFFSET_MAX, yOffset));
}

export function clampAvatarScale(scale: number): number {
  if (!Number.isFinite(scale)) return AVATAR_DEFAULT_SCALE;
  return Math.max(AVATAR_SCALE_MIN, Math.min(AVATAR_SCALE_MAX, scale));
}

export interface StageProjectionRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function computeStageProjectionRect(
  canvasWidth: number,
  canvasHeight: number,
  sourceWidth = 4,
  sourceHeight = 3
): StageProjectionRect {
  if (canvasWidth <= 0 || canvasHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const safeSrcW = sourceWidth > 0 ? sourceWidth : 4;
  const safeSrcH = sourceHeight > 0 ? sourceHeight : 3;
  const canvasAspect = canvasWidth / canvasHeight;
  const srcAspect = safeSrcW / safeSrcH;

  if (canvasAspect >= srcAspect) {
    const height = canvasHeight;
    const width = height * srcAspect;
    return {
      x: (canvasWidth - width) * 0.5,
      y: 0,
      width,
      height,
    };
  }

  const width = canvasWidth;
  const height = width / srcAspect;
  return {
    x: 0,
    y: (canvasHeight - height) * 0.5,
    width,
    height,
  };
}

export interface PoseLandmarkInput {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly visibility?: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface AvatarJoint {
  readonly id: AvatarJointId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly confidence: number;
  readonly occluded: boolean;
}

export interface AvatarLimbAngles {
  readonly leftUpperArm: number;
  readonly leftForearm: number;
  readonly rightUpperArm: number;
  readonly rightForearm: number;
  readonly leftThigh: number;
  readonly leftShin: number;
  readonly rightThigh: number;
  readonly rightShin: number;
}

export interface AvatarViewTransform {
  readonly mirror?: boolean;
  readonly xOffset?: number;
  readonly yOffset?: number;
  readonly scale?: number;
}

export interface AvatarSkeletonFrame {
  readonly hasPose: boolean;
  readonly tracking: boolean;
  readonly poseConfidence: number;
  readonly timestampMs: number;
  readonly mirrored: boolean;
  readonly xOffset: number;
  readonly yOffset: number;
  readonly scale: number;
  readonly joints: Record<AvatarJointId, AvatarJoint>;
  readonly neck: Point2D;
  readonly pelvis: Point2D;
  readonly torsoCenter: Point2D;
  readonly headCenter: Point2D;
  readonly headRadius: number;
  readonly headTiltRad: number;
  readonly torsoAngleRad: number;
  readonly shoulderWidth: number;
  readonly torsoLength: number;
  readonly torsoQuad: readonly [Point2D, Point2D, Point2D, Point2D];
  readonly limbAngles: AvatarLimbAngles;
}

export interface AvatarPoseEngineOptions {
  readonly minVisibility?: number;
  readonly smoothingResponsiveness?: number;
  readonly velocityBoost?: number;
  readonly holdDurationMs?: number;
  readonly decayDurationMs?: number;
  readonly maxArmLengthRatio?: number;
  readonly maxLegLengthRatio?: number;
}

export interface AvatarPoseEngine {
  update(
    landmarks: readonly PoseLandmarkInput[] | null | undefined,
    timestampMs: number,
    transform?: AvatarViewTransform
  ): AvatarSkeletonFrame;
  snapshot(timestampMs: number, transform?: AvatarViewTransform): AvatarSkeletonFrame;
  reset(): void;
}

interface InternalJointState {
  x: number;
  y: number;
  z: number;
  confidence: number;
  lastConfidentVis: number;
  occluded: boolean;
  occludedSinceMs: number | null;
  hasBeenSeen: boolean;
}

const CORE_JOINT_IDS: readonly AvatarJointId[] = [
  'nose',
  'leftShoulder',
  'rightShoulder',
  'leftHip',
  'rightHip',
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function distance2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function angleBetween(a: Point2D, b: Point2D): number {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function midpoint(a: Point2D, b: Point2D): Point2D {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
  };
}

function isValidLandmark(
  lm: PoseLandmarkInput | undefined,
  minVisibility: number
): lm is PoseLandmarkInput {
  if (!lm) return false;
  if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false;
  const vis = lm.visibility ?? 1;
  if (!Number.isFinite(vis)) return false;
  return vis >= minVisibility;
}

function clampBoneTarget(
  parent: Point2D,
  target: Point2D,
  maxLength: number
): Point2D {
  const dx = target.x - parent.x;
  const dy = target.y - parent.y;
  const len = Math.hypot(dx, dy);
  if (len <= maxLength || len < 1e-6) {
    return target;
  }
  const scale = maxLength / len;
  return {
    x: parent.x + dx * scale,
    y: parent.y + dy * scale,
  };
}

function createEmptyJointMap(): Record<AvatarJointId, InternalJointState> {
  const map = {} as Record<AvatarJointId, InternalJointState>;
  for (const id of AVATAR_JOINT_IDS) {
    map[id] = {
      x: 0.5,
      y: 0.5,
      z: 0,
      confidence: 0,
      lastConfidentVis: 0.5,
      occluded: true,
      occludedSinceMs: null,
      hasBeenSeen: false,
    };
  }
  return map;
}

function synthesizeMissingJoints(
  state: Record<AvatarJointId, InternalJointState>,
  validIds: ReadonlySet<AvatarJointId>,
  timestampMs: number
): void {
  const hasLS = validIds.has('leftShoulder') || state.leftShoulder.hasBeenSeen;
  const hasRS =
    validIds.has('rightShoulder') || state.rightShoulder.hasBeenSeen;
  const hasLH = validIds.has('leftHip') || state.leftHip.hasBeenSeen;
  const hasRH = validIds.has('rightHip') || state.rightHip.hasBeenSeen;

  const shoulderWidth =
    hasLS && hasRS
      ? clamp(distance2D(state.leftShoulder, state.rightShoulder), 0.1, 0.45)
      : 0.2;

  const neck: Point2D =
    hasLS && hasRS
      ? midpoint(state.leftShoulder, state.rightShoulder)
      : hasLS
        ? { x: state.leftShoulder.x - shoulderWidth * 0.5, y: state.leftShoulder.y }
        : hasRS
          ? { x: state.rightShoulder.x + shoulderWidth * 0.5, y: state.rightShoulder.y }
          : validIds.has('nose') || state.nose.hasBeenSeen
            ? { x: state.nose.x, y: state.nose.y + 0.14 }
            : { x: 0.5, y: 0.34 };

  const torsoLength =
    hasLH && hasRH
      ? clamp(
          distance2D(neck, midpoint(state.leftHip, state.rightHip)),
          0.14,
          0.45
        )
      : clamp(shoulderWidth * 1.22, 0.18, 0.34);

  const setFallback = (id: AvatarJointId, x: number, y: number) => {
    if (validIds.has(id) || state[id].hasBeenSeen) return;
    state[id] = {
      x,
      y,
      z: 0,
      confidence: 0.25,
      lastConfidentVis: 0.25,
      occluded: true,
      occludedSinceMs: timestampMs,
      hasBeenSeen: false,
    };
  };

  setFallback('leftShoulder', neck.x + shoulderWidth * 0.5, neck.y);
  setFallback('rightShoulder', neck.x - shoulderWidth * 0.5, neck.y);
  setFallback('nose', neck.x, neck.y - torsoLength * 0.55);
  setFallback('leftEar', state.nose.x + shoulderWidth * 0.22, state.nose.y);
  setFallback('rightEar', state.nose.x - shoulderWidth * 0.22, state.nose.y);

  setFallback('leftHip', neck.x + shoulderWidth * 0.32, neck.y + torsoLength);
  setFallback('rightHip', neck.x - shoulderWidth * 0.32, neck.y + torsoLength);

  setFallback(
    'leftElbow',
    state.leftShoulder.x + shoulderWidth * 0.28,
    state.leftShoulder.y + torsoLength * 0.54
  );
  setFallback(
    'rightElbow',
    state.rightShoulder.x - shoulderWidth * 0.28,
    state.rightShoulder.y + torsoLength * 0.54
  );
  setFallback(
    'leftWrist',
    state.leftElbow.x + shoulderWidth * 0.15,
    state.leftElbow.y + torsoLength * 0.5
  );
  setFallback(
    'rightWrist',
    state.rightElbow.x - shoulderWidth * 0.15,
    state.rightElbow.y + torsoLength * 0.5
  );

  setFallback(
    'leftKnee',
    state.leftHip.x + shoulderWidth * 0.05,
    state.leftHip.y + torsoLength * 0.72
  );
  setFallback(
    'rightKnee',
    state.rightHip.x - shoulderWidth * 0.05,
    state.rightHip.y + torsoLength * 0.72
  );
  setFallback(
    'leftAnkle',
    state.leftKnee.x + shoulderWidth * 0.04,
    state.leftKnee.y + torsoLength * 0.72
  );
  setFallback(
    'rightAnkle',
    state.rightKnee.x - shoulderWidth * 0.04,
    state.rightKnee.y + torsoLength * 0.72
  );
}

function buildSkeletonFrame(
  canonical: Record<AvatarJointId, InternalJointState>,
  meta: {
    hasPose: boolean;
    tracking: boolean;
    poseConfidence: number;
    timestampMs: number;
    mirrored: boolean;
    xOffset: number;
    yOffset?: number;
    scale: number;
  }
): AvatarSkeletonFrame {
  const xOffset = clampAvatarXOffset(meta.xOffset);
  const yOffset = clampAvatarYOffset(meta.yOffset ?? 0);
  const scale = clampAvatarScale(meta.scale);

  // Compute mirrored body center anchor first so scaling grows around the avatar in place
  const mirrorX = (x: number) => (meta.mirrored ? 1 - x : x);
  const rawNeck: Point2D = {
    x: (mirrorX(canonical.leftShoulder.x) + mirrorX(canonical.rightShoulder.x)) * 0.5,
    y: (canonical.leftShoulder.y + canonical.rightShoulder.y) * 0.5,
  };
  const rawPelvis: Point2D = {
    x: (mirrorX(canonical.leftHip.x) + mirrorX(canonical.rightHip.x)) * 0.5,
    y: (canonical.leftHip.y + canonical.rightHip.y) * 0.5,
  };
  const anchor = midpoint(rawNeck, rawPelvis);

  const joints = {} as Record<AvatarJointId, AvatarJoint>;
  for (const id of AVATAR_JOINT_IDS) {
    const j = canonical[id];
    const mx = mirrorX(j.x);
    const my = j.y;
    joints[id] = {
      id,
      x: anchor.x + (mx - anchor.x) * scale + xOffset,
      y: anchor.y + (my - anchor.y) * scale + yOffset,
      z: j.z,
      confidence: j.confidence,
      occluded: j.occluded,
    };
  }

  const neck = midpoint(joints.leftShoulder, joints.rightShoulder);
  const pelvis = midpoint(joints.leftHip, joints.rightHip);
  const torsoCenter = midpoint(neck, pelvis);
  const shoulderWidth = distance2D(joints.leftShoulder, joints.rightShoulder);
  const torsoLength = distance2D(neck, pelvis);

  // Spine angle relative to vertical up (0 = upright, positive = leaning right)
  const torsoAngleRad =
    torsoLength > 1e-4
      ? Math.atan2(neck.x - pelvis.x, -(neck.y - pelvis.y))
      : 0;

  // Head center derived from ears & nose
  const earsMid = midpoint(joints.leftEar, joints.rightEar);
  const headCenter: Point2D = {
    x: earsMid.x * 0.65 + joints.nose.x * 0.35,
    y: earsMid.y * 0.65 + joints.nose.y * 0.35,
  };

  // Screen-left to screen-right ear vector for head tilt
  const screenLeftEar = meta.mirrored ? joints.leftEar : joints.rightEar;
  const screenRightEar = meta.mirrored ? joints.rightEar : joints.leftEar;
  const earDx = screenRightEar.x - screenLeftEar.x;
  const earDy = screenRightEar.y - screenLeftEar.y;
  const headTiltRad =
    !joints.leftEar.occluded && !joints.rightEar.occluded && earDx > 1e-3
      ? clamp(Math.atan2(earDy, earDx), -Math.PI / 2.5, Math.PI / 2.5)
      : clamp(
          Math.atan2(joints.nose.x - neck.x, -(joints.nose.y - neck.y)),
          -Math.PI / 3,
          Math.PI / 3
        );

  const headRadius = clamp(
    Math.max(shoulderWidth * 0.34, torsoLength * 0.24),
    0.02,
    0.26
  );

  return {
    hasPose: meta.hasPose,
    tracking: meta.tracking,
    poseConfidence: meta.poseConfidence,
    timestampMs: meta.timestampMs,
    mirrored: meta.mirrored,
    xOffset,
    yOffset,
    scale,
    joints,
    neck,
    pelvis,
    torsoCenter,
    headCenter,
    headRadius,
    headTiltRad,
    torsoAngleRad,
    shoulderWidth,
    torsoLength,
    torsoQuad: [
      { x: joints.leftShoulder.x, y: joints.leftShoulder.y },
      { x: joints.rightShoulder.x, y: joints.rightShoulder.y },
      { x: joints.rightHip.x, y: joints.rightHip.y },
      { x: joints.leftHip.x, y: joints.leftHip.y },
    ],
    limbAngles: {
      leftUpperArm: angleBetween(joints.leftShoulder, joints.leftElbow),
      leftForearm: angleBetween(joints.leftElbow, joints.leftWrist),
      rightUpperArm: angleBetween(joints.rightShoulder, joints.rightElbow),
      rightForearm: angleBetween(joints.rightElbow, joints.rightWrist),
      leftThigh: angleBetween(joints.leftHip, joints.leftKnee),
      leftShin: angleBetween(joints.leftKnee, joints.leftAnkle),
      rightThigh: angleBetween(joints.rightHip, joints.rightKnee),
      rightShin: angleBetween(joints.rightKnee, joints.rightAnkle),
    },
  };
}

export function createIdleAvatarSkeleton(
  timeSec: number,
  transform: AvatarViewTransform = {}
): AvatarSkeletonFrame {
  const breath = Math.sin(timeSec * 2.1);
  const sway = Math.sin(timeSec * 1.15);
  const wave = Math.sin(timeSec * 1.8);

  const mk = (x: number, y: number, z = 0): InternalJointState => ({
    x,
    y,
    z,
    confidence: 0.9,
    lastConfidentVis: 0.9,
    occluded: false,
    occludedSinceMs: null,
    hasBeenSeen: true,
  });

  const upperCx = 0.5 + sway * 0.005;
  const shoulderY = 0.34 - breath * 0.005;
  const headY = 0.21 - breath * 0.007;
  const tilt = sway * 0.007;

  const canonical: Record<AvatarJointId, InternalJointState> = {
    nose: mk(upperCx, headY, -0.05),
    leftEar: mk(upperCx + 0.042, headY + tilt, 0),
    rightEar: mk(upperCx - 0.042, headY - tilt, 0),
    leftShoulder: mk(upperCx + 0.095, shoulderY, 0),
    rightShoulder: mk(upperCx - 0.095, shoulderY, 0),
    leftElbow: mk(upperCx + 0.165, shoulderY + 0.12 + wave * 0.012, -0.02),
    rightElbow: mk(upperCx - 0.165, shoulderY + 0.12 - wave * 0.012, -0.02),
    leftWrist: mk(upperCx + 0.215, shoulderY + 0.21 + wave * 0.026, -0.04),
    rightWrist: mk(upperCx - 0.215, shoulderY + 0.21 - wave * 0.026, -0.04),
    leftHip: mk(0.5 + 0.058, 0.58, 0),
    rightHip: mk(0.5 - 0.058, 0.58, 0),
    leftKnee: mk(0.5 + 0.068, 0.74, -0.01),
    rightKnee: mk(0.5 - 0.068, 0.74, -0.01),
    leftAnkle: mk(0.5 + 0.075, 0.9, 0),
    rightAnkle: mk(0.5 - 0.075, 0.9, 0),
  };

  return buildSkeletonFrame(canonical, {
    hasPose: true,
    tracking: false,
    poseConfidence: 0.75,
    timestampMs: Math.round(timeSec * 1000),
    mirrored: transform.mirror ?? false,
    xOffset: transform.xOffset ?? 0,
    yOffset: transform.yOffset ?? 0,
    scale: transform.scale ?? 1,
  });
}

// Hierarchical order so parent joints update before child bone-length clamping
const JOINT_UPDATE_ORDER: readonly AvatarJointId[] = [
  'leftShoulder',
  'rightShoulder',
  'leftHip',
  'rightHip',
  'nose',
  'leftEar',
  'rightEar',
  'leftElbow',
  'rightElbow',
  'leftWrist',
  'rightWrist',
  'leftKnee',
  'rightKnee',
  'leftAnkle',
  'rightAnkle',
];

const LIMB_PARENT_CONSTRAINTS: Partial<
  Record<AvatarJointId, { readonly parent: AvatarJointId; readonly kind: 'arm' | 'leg' }>
> = {
  leftElbow: { parent: 'leftShoulder', kind: 'arm' },
  rightElbow: { parent: 'rightShoulder', kind: 'arm' },
  leftWrist: { parent: 'leftElbow', kind: 'arm' },
  rightWrist: { parent: 'rightElbow', kind: 'arm' },
  leftKnee: { parent: 'leftHip', kind: 'leg' },
  rightKnee: { parent: 'rightHip', kind: 'leg' },
  leftAnkle: { parent: 'leftKnee', kind: 'leg' },
  rightAnkle: { parent: 'rightKnee', kind: 'leg' },
};

export function createAvatarPoseEngine(
  options: AvatarPoseEngineOptions = {}
): AvatarPoseEngine {
  const minVisibility = options.minVisibility ?? 0.45;
  const smoothingResponsiveness = options.smoothingResponsiveness ?? 14;
  const velocityBoost = options.velocityBoost ?? 0.015;
  const holdDurationMs = options.holdDurationMs ?? 350;
  const decayDurationMs = options.decayDurationMs ?? 700;
  const maxArmLengthRatio = options.maxArmLengthRatio ?? 1.25;
  const maxLegLengthRatio = options.maxLegLengthRatio ?? 1.55;

  let state = createEmptyJointMap();
  let initialized = false;
  let lastTimestampMs: number | null = null;
  let poseLostSinceMs: number | null = null;
  let lastPoseConfidence = 0;

  return {
    update(landmarks, timestampMs, transform = {}): AvatarSkeletonFrame {
      const mirrored = transform.mirror ?? false;
      const xOffset = clampAvatarXOffset(transform.xOffset ?? 0);
      const yOffset = clampAvatarYOffset(transform.yOffset ?? 0);
      const scale = clampAvatarScale(transform.scale ?? 1);

      const validIds = new Set<AvatarJointId>();
      if (landmarks && landmarks.length > 0) {
        for (const id of AVATAR_JOINT_IDS) {
          const lm = landmarks[POSE_LANDMARK_INDEX[id]];
          if (isValidLandmark(lm, minVisibility)) {
            validIds.add(id);
          }
        }
      }

      const validCoreCount = CORE_JOINT_IDS.reduce(
        (count, id) => count + (validIds.has(id) ? 1 : 0),
        0
      );

      // Total pose loss: hold briefly, then smoothly decay poseConfidence to 0
      if (validIds.size === 0 || validCoreCount < 2) {
        if (!initialized) {
          return buildSkeletonFrame(state, {
            hasPose: false,
            tracking: false,
            poseConfidence: 0,
            timestampMs,
            mirrored,
            xOffset,
            yOffset,
            scale,
          });
        }

        if (poseLostSinceMs === null) {
          poseLostSinceMs = timestampMs;
        }
        const lostElapsed = Math.max(0, timestampMs - poseLostSinceMs);
        let decayedConfidence = lastPoseConfidence;
        if (lostElapsed > holdDurationMs) {
          const decayProgress =
            decayDurationMs > 0
              ? clamp((lostElapsed - holdDurationMs) / decayDurationMs, 0, 1)
              : 1;
          decayedConfidence = lastPoseConfidence * (1 - decayProgress);
        }
        if (decayedConfidence <= 0.02) {
          decayedConfidence = 0;
        }

        return buildSkeletonFrame(state, {
          hasPose: decayedConfidence > 0,
          tracking: false,
          poseConfidence: decayedConfidence,
          timestampMs,
          mirrored,
          xOffset,
          yOffset,
          scale,
        });
      }

      poseLostSinceMs = null;

      const dtSec =
        lastTimestampMs === null
          ? 1 / 60
          : clamp((timestampMs - lastTimestampMs) / 1000, 1 / 240, 0.25);
      lastTimestampMs = timestampMs;
      const baseAlpha = 1 - Math.exp(-dtSec * smoothingResponsiveness);

      const applyJoint = (id: AvatarJointId, referenceTorsoLen: number) => {
        const lm = landmarks![POSE_LANDMARK_INDEX[id]];
        if (validIds.has(id) && lm) {
          const vis = clamp(lm.visibility ?? 1, 0, 1);
          const rawZ = Number.isFinite(lm.z) ? (lm.z as number) : 0;
          let targetX = lm.x;
          let targetY = lm.y;

          const constraint = LIMB_PARENT_CONSTRAINTS[id];
          if (constraint && referenceTorsoLen > 0.04) {
            const maxLen =
              referenceTorsoLen *
              (constraint.kind === 'arm'
                ? maxArmLengthRatio
                : maxLegLengthRatio);
            const clampedPt = clampBoneTarget(
              state[constraint.parent],
              { x: targetX, y: targetY },
              maxLen
            );
            targetX = clampedPt.x;
            targetY = clampedPt.y;
          }

          if (!initialized || !state[id].hasBeenSeen) {
            state[id] = {
              x: targetX,
              y: targetY,
              z: rawZ,
              confidence: vis,
              lastConfidentVis: vis,
              occluded: false,
              occludedSinceMs: null,
              hasBeenSeen: true,
            };
          } else {
            const prev = state[id];
            const delta = Math.hypot(targetX - prev.x, targetY - prev.y);
            const speed = delta / dtSec;
            const alpha = clamp(
              baseAlpha + speed * velocityBoost,
              baseAlpha,
              0.78
            );
            state[id] = {
              x: lerp(prev.x, targetX, alpha),
              y: lerp(prev.y, targetY, alpha),
              z: lerp(prev.z, rawZ, alpha),
              confidence: lerp(prev.confidence, vis, alpha),
              lastConfidentVis: vis,
              occluded: false,
              occludedSinceMs: null,
              hasBeenSeen: true,
            };
          }
          return;
        }

        // Occluded / low-visibility joint: hold last confident position, then decay confidence smoothly
        const prev = state[id];
        if (!prev.hasBeenSeen) {
          return;
        }

        const occludedSince = prev.occludedSinceMs ?? timestampMs;
        const elapsed = Math.max(0, timestampMs - occludedSince);
        let nextConfidence = prev.lastConfidentVis;
        if (elapsed > holdDurationMs) {
          const decayProgress =
            decayDurationMs > 0
              ? clamp((elapsed - holdDurationMs) / decayDurationMs, 0, 1)
              : 1;
          nextConfidence = lerp(prev.lastConfidentVis, 0.15, decayProgress);
        }

        state[id] = {
          ...prev,
          confidence: nextConfidence,
          occluded: true,
          occludedSinceMs: occludedSince,
        };
      };

      // Update torso & head joints first
      for (const id of JOINT_UPDATE_ORDER.slice(0, 7)) {
        applyJoint(id, 0);
      }

      // Synthesize any never-seen torso/hip anchors before evaluating torsoLength
      synthesizeMissingJoints(state, validIds, timestampMs);

      const currentTorsoLen = clamp(
        distance2D(
          midpoint(state.leftShoulder, state.rightShoulder),
          midpoint(state.leftHip, state.rightHip)
        ),
        0.1,
        0.55
      );

      // Update limb joints with anatomical bone-length clamping
      for (const id of JOINT_UPDATE_ORDER.slice(7)) {
        applyJoint(id, currentTorsoLen);
      }

      // Synthesize any still-unseen limb joints relative to updated shoulders/hips
      synthesizeMissingJoints(state, validIds, timestampMs);

      initialized = true;

      let confSum = 0;
      for (const id of AVATAR_JOINT_IDS) {
        confSum += state[id].confidence;
      }
      const poseConfidence = confSum / AVATAR_JOINT_IDS.length;
      lastPoseConfidence = poseConfidence;

      return buildSkeletonFrame(state, {
        hasPose: true,
        tracking: true,
        poseConfidence,
        timestampMs,
        mirrored,
        xOffset,
        yOffset,
        scale,
      });
    },
    snapshot(timestampMs, transform = {}): AvatarSkeletonFrame {
      const lost = poseLostSinceMs !== null;
      let confidence = lastPoseConfidence;
      if (initialized && lost) {
        const lostElapsed = Math.max(0, timestampMs - (poseLostSinceMs as number));
        if (lostElapsed > holdDurationMs) {
          const progress =
            decayDurationMs > 0
              ? clamp((lostElapsed - holdDurationMs) / decayDurationMs, 0, 1)
              : 1;
          confidence = lastPoseConfidence * (1 - progress);
        }
        if (confidence <= 0.02) confidence = 0;
      }
      return buildSkeletonFrame(state, {
        hasPose: initialized && confidence > 0,
        tracking: initialized && !lost,
        poseConfidence: initialized ? confidence : 0,
        timestampMs,
        mirrored: transform.mirror ?? false,
        xOffset: clampAvatarXOffset(transform.xOffset ?? 0),
        yOffset: clampAvatarYOffset(transform.yOffset ?? 0),
        scale: clampAvatarScale(transform.scale ?? 1),
      });
    },
    reset() {
      state = createEmptyJointMap();
      initialized = false;
      lastTimestampMs = null;
      poseLostSinceMs = null;
      lastPoseConfidence = 0;
    },
  };
}
