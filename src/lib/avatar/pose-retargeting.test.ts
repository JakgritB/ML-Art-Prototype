import { describe, expect, it } from 'vitest';
import { assertNoEmojis } from '@/lib/emoji';
import {
  AVATAR_SCALE_MAX,
  AVATAR_SCALE_MIN,
  AVATAR_STYLES,
  AVATAR_X_OFFSET_MAX,
  AVATAR_X_OFFSET_MIN,
  AVATAR_Y_OFFSET_MAX,
  AVATAR_Y_OFFSET_MIN,
  clampAvatarScale,
  clampAvatarXOffset,
  clampAvatarYOffset,
  computeStageProjectionRect,
  createAvatarPoseEngine,
  createIdleAvatarSkeleton,
  getAvatarStylePreset,
  POSE_LANDMARK_INDEX,
  type PoseLandmarkInput,
} from './pose-retargeting';

function createSyntheticPose(
  overrides: Partial<Record<number, Partial<PoseLandmarkInput>>> = {}
): PoseLandmarkInput[] {
  const base: PoseLandmarkInput[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));

  const defaults: Record<number, PoseLandmarkInput> = {
    [POSE_LANDMARK_INDEX.nose]: { x: 0.5, y: 0.2, z: -0.08, visibility: 0.98 },
    [POSE_LANDMARK_INDEX.leftEar]: { x: 0.54, y: 0.2, z: 0.0, visibility: 0.95 },
    [POSE_LANDMARK_INDEX.rightEar]: { x: 0.46, y: 0.2, z: 0.0, visibility: 0.95 },
    [POSE_LANDMARK_INDEX.leftShoulder]: { x: 0.6, y: 0.34, z: 0.0, visibility: 0.98 },
    [POSE_LANDMARK_INDEX.rightShoulder]: { x: 0.4, y: 0.34, z: 0.0, visibility: 0.98 },
    [POSE_LANDMARK_INDEX.leftElbow]: { x: 0.67, y: 0.47, z: -0.02, visibility: 0.96 },
    [POSE_LANDMARK_INDEX.rightElbow]: { x: 0.33, y: 0.47, z: -0.02, visibility: 0.96 },
    [POSE_LANDMARK_INDEX.leftWrist]: { x: 0.72, y: 0.6, z: -0.04, visibility: 0.95 },
    [POSE_LANDMARK_INDEX.rightWrist]: { x: 0.28, y: 0.6, z: -0.04, visibility: 0.95 },
    [POSE_LANDMARK_INDEX.leftHip]: { x: 0.56, y: 0.58, z: 0.0, visibility: 0.97 },
    [POSE_LANDMARK_INDEX.rightHip]: { x: 0.44, y: 0.58, z: 0.0, visibility: 0.97 },
    [POSE_LANDMARK_INDEX.leftKnee]: { x: 0.57, y: 0.75, z: -0.01, visibility: 0.95 },
    [POSE_LANDMARK_INDEX.rightKnee]: { x: 0.43, y: 0.75, z: -0.01, visibility: 0.95 },
    [POSE_LANDMARK_INDEX.leftAnkle]: { x: 0.58, y: 0.92, z: 0.01, visibility: 0.94 },
    [POSE_LANDMARK_INDEX.rightAnkle]: { x: 0.42, y: 0.92, z: 0.01, visibility: 0.94 },
  };

  for (const [idxStr, pt] of Object.entries(defaults)) {
    base[Number(idxStr)] = { ...pt };
  }
  for (const [idxStr, patch] of Object.entries(overrides)) {
    const idx = Number(idxStr);
    base[idx] = { ...base[idx], ...patch };
  }

  return base;
}

describe('Avatar Pose Retargeting Engine — Hardware Sensor Seam', () => {
  it('maps 33 normalized Pose landmarks into an articulated 2D skeleton with torso trapezoid, head tilt, and limb angles', () => {
    const engine = createAvatarPoseEngine();
    // Tilt head clockwise (leftEar drops down, rightEar rises) and raise right arm horizontally to screen-left
    const landmarks = createSyntheticPose({
      [POSE_LANDMARK_INDEX.leftEar]: { x: 0.54, y: 0.22 },
      [POSE_LANDMARK_INDEX.rightEar]: { x: 0.46, y: 0.18 },
      [POSE_LANDMARK_INDEX.rightElbow]: { x: 0.28, y: 0.34 },
      [POSE_LANDMARK_INDEX.rightWrist]: { x: 0.16, y: 0.34 },
    });

    const frame = engine.update(landmarks, 1000, {
      mirror: false,
      xOffset: 0,
      scale: 1,
    });

    expect(frame.hasPose).toBe(true);
    expect(frame.tracking).toBe(true);
    expect(frame.poseConfidence).toBeGreaterThan(0.9);

    // Core anatomical anchors
    expect(frame.neck.x).toBeCloseTo(0.5, 4);
    expect(frame.neck.y).toBeCloseTo(0.34, 4);
    expect(frame.pelvis.x).toBeCloseTo(0.5, 4);
    expect(frame.pelvis.y).toBeCloseTo(0.58, 4);
    expect(frame.shoulderWidth).toBeCloseTo(0.2, 4);
    expect(frame.torsoLength).toBeCloseTo(0.24, 4);
    expect(frame.torsoAngleRad).toBeCloseTo(0, 4);

    // Torso trapezoid vertices: [leftShoulder, rightShoulder, rightHip, leftHip]
    expect(frame.torsoQuad).toHaveLength(4);
    expect(frame.torsoQuad[0].x).toBeCloseTo(0.6, 4);
    expect(frame.torsoQuad[1].x).toBeCloseTo(0.4, 4);
    expect(frame.torsoQuad[2].y).toBeCloseTo(0.58, 4);
    expect(frame.torsoQuad[3].y).toBeCloseTo(0.58, 4);

    // Head tilt: atan2(0.22 - 0.18, 0.54 - 0.46) = atan2(0.04, 0.08) ≈ +0.4636 rad
    expect(frame.headTiltRad).toBeCloseTo(Math.atan2(0.04, 0.08), 3);

    // Right arm pointing straight left (-x): angle ≈ π (or -π)
    expect(Math.abs(frame.limbAngles.rightUpperArm)).toBeCloseTo(Math.PI, 3);
    expect(Math.abs(frame.limbAngles.rightForearm)).toBeCloseTo(Math.PI, 3);

    // Legs pointing nearly straight down (+y): angle ≈ +π/2
    expect(frame.limbAngles.leftThigh).toBeGreaterThan(1.3);
    expect(frame.limbAngles.leftThigh).toBeLessThan(1.7);
    expect(frame.joints.leftAnkle.y).toBeCloseTo(0.92, 4);
    expect(frame.joints.rightAnkle.y).toBeCloseTo(0.92, 4);
  });

  it('temporally smooths sudden joint movements across frames and resets cleanly', () => {
    const engine = createAvatarPoseEngine({ smoothingResponsiveness: 12 });

    // Frame 1 snaps immediately to initial pose
    const f1 = engine.update(createSyntheticPose(), 1000, { mirror: false });
    expect(f1.joints.leftWrist.x).toBeCloseTo(0.72, 4);
    expect(f1.joints.leftWrist.y).toBeCloseTo(0.6, 4);

    // Frame 2 (16ms later): left wrist moves sharply upward to (0.82, 0.30)
    const moved = createSyntheticPose({
      [POSE_LANDMARK_INDEX.leftWrist]: { x: 0.82, y: 0.3 },
    });
    const f2 = engine.update(moved, 1016, { mirror: false });

    // Must move partway (strictly smoothed, not snapped immediately)
    expect(f2.joints.leftWrist.y).toBeLessThan(0.6);
    expect(f2.joints.leftWrist.y).toBeGreaterThan(0.35);

    // Over 20 frames (320ms), wrist converges monotonically close to target 0.30
    let prevY = f2.joints.leftWrist.y;
    let last = f2;
    for (let i = 2; i <= 21; i += 1) {
      last = engine.update(moved, 1000 + i * 16, { mirror: false });
      expect(last.joints.leftWrist.y).toBeLessThanOrEqual(prevY);
      prevY = last.joints.leftWrist.y;
    }
    expect(last.joints.leftWrist.y).toBeLessThan(0.32);

    // Resetting clears history so the next valid pose snaps freshly
    engine.reset();
    const afterReset = engine.update(createSyntheticPose(), 2000, {
      mirror: false,
    });
    expect(afterReset.joints.leftWrist.y).toBeCloseTo(0.6, 4);
  });

  it('holds and decays occluded or low-visibility joints without snapping or exploding limbs', () => {
    const engine = createAvatarPoseEngine({
      minVisibility: 0.45,
      holdDurationMs: 300,
      decayDurationMs: 600,
    });

    // Establish confident pose
    const initial = engine.update(createSyntheticPose(), 1000, { mirror: false });
    expect(initial.joints.leftWrist.x).toBeCloseTo(0.72, 4);
    expect(initial.joints.leftWrist.y).toBeCloseTo(0.6, 4);
    expect(initial.joints.leftWrist.occluded).toBe(false);

    // Frame 2 (100ms later): leftWrist drops below minVisibility with wild garbage coords,
    // and rightWrist turns NaN
    const occluded = createSyntheticPose({
      [POSE_LANDMARK_INDEX.leftWrist]: { x: 0.99, y: 0.02, visibility: 0.1 },
      [POSE_LANDMARK_INDEX.rightWrist]: { x: Number.NaN, y: Number.NaN, visibility: 0.9 },
    });
    const held = engine.update(occluded, 1100, { mirror: false });

    // Both wrists must hold their last confident positions during hold window
    expect(held.joints.leftWrist.occluded).toBe(true);
    expect(held.joints.leftWrist.x).toBeCloseTo(0.72, 3);
    expect(held.joints.leftWrist.y).toBeCloseTo(0.6, 3);
    expect(held.joints.rightWrist.occluded).toBe(true);
    expect(Number.isFinite(held.joints.rightWrist.x)).toBe(true);
    expect(held.joints.rightWrist.x).toBeCloseTo(0.28, 3);

    // After holdDurationMs + partial decayDurationMs (e.g. 600ms total occlusion), confidence decays smoothly
    const decayed = engine.update(occluded, 1600, { mirror: false });
    expect(decayed.joints.leftWrist.occluded).toBe(true);
    expect(decayed.joints.leftWrist.confidence).toBeLessThan(held.joints.leftWrist.confidence);
    expect(decayed.joints.leftWrist.confidence).toBeGreaterThanOrEqual(0.1);

    // Extreme single-frame glitch (10x torso length) must be clamped so limb never explodes
    const glitch = createSyntheticPose({
      [POSE_LANDMARK_INDEX.leftWrist]: { x: 3.5, y: 3.5, visibility: 0.95 },
    });
    const clamped = engine.update(glitch, 1616, { mirror: false });
    const forearmLen = Math.hypot(
      clamped.joints.leftWrist.x - clamped.joints.leftElbow.x,
      clamped.joints.leftWrist.y - clamped.joints.leftElbow.y
    );
    expect(forearmLen).toBeLessThanOrEqual(clamped.torsoLength * 1.35 + 1e-3);
  });

  it('synthesizes anatomical lower-body fallbacks on upper-body-only first frames and decays cleanly on total pose loss', () => {
    const engine = createAvatarPoseEngine({
      minVisibility: 0.45,
      holdDurationMs: 250,
      decayDurationMs: 500,
    });

    // Only upper body visible on frame 1 (hips/knees/ankles out of frame with low visibility at 0,0)
    const upperOnly = createSyntheticPose({
      [POSE_LANDMARK_INDEX.leftHip]: { x: 0, y: 0, visibility: 0.05 },
      [POSE_LANDMARK_INDEX.rightHip]: { x: 0, y: 0, visibility: 0.05 },
      [POSE_LANDMARK_INDEX.leftKnee]: { x: 0, y: 0, visibility: 0.05 },
      [POSE_LANDMARK_INDEX.rightKnee]: { x: 0, y: 0, visibility: 0.05 },
      [POSE_LANDMARK_INDEX.leftAnkle]: { x: 0, y: 0, visibility: 0.05 },
      [POSE_LANDMARK_INDEX.rightAnkle]: { x: 0, y: 0, visibility: 0.05 },
    });

    const f1 = engine.update(upperOnly, 1000, { mirror: false });
    expect(f1.hasPose).toBe(true);
    // Synthesized lower body must sit cleanly below shoulders, never collapsing to (0,0)
    expect(f1.pelvis.y).toBeGreaterThan(f1.neck.y + 0.1);
    expect(f1.joints.leftKnee.y).toBeGreaterThan(f1.pelvis.y);
    expect(f1.joints.leftAnkle.y).toBeGreaterThan(f1.joints.leftKnee.y);
    expect(f1.joints.leftAnkle.x).toBeGreaterThan(0.35);

    // Total pose loss: holds gracefully during hold window, then decays hasPose -> false
    const lostShort = engine.update(null, 1150, { mirror: false });
    expect(lostShort.tracking).toBe(false);
    expect(lostShort.hasPose).toBe(true);
    expect(lostShort.poseConfidence).toBeGreaterThan(0.3);

    const lostLong = engine.update([], 2000, { mirror: false });
    expect(lostLong.tracking).toBe(false);
    expect(lostLong.hasPose).toBe(false);
    expect(lostLong.poseConfidence).toBe(0);
  });

  it('applies mirroring, clamped X-offset (-0.60..+0.60), Y-offset (-0.50..+0.50), and Scale (0.5..3.0) cleanly', () => {
    const engine = createAvatarPoseEngine();
    // Performer stands slightly off-center (x = 0.4) with clockwise raw ear tilt
    const landmarks = createSyntheticPose({
      [POSE_LANDMARK_INDEX.nose]: { x: 0.4, y: 0.2 },
      [POSE_LANDMARK_INDEX.leftEar]: { x: 0.44, y: 0.22 },
      [POSE_LANDMARK_INDEX.rightEar]: { x: 0.36, y: 0.18 },
      [POSE_LANDMARK_INDEX.leftShoulder]: { x: 0.5, y: 0.34 },
      [POSE_LANDMARK_INDEX.rightShoulder]: { x: 0.3, y: 0.34 },
      [POSE_LANDMARK_INDEX.leftHip]: { x: 0.46, y: 0.58 },
      [POSE_LANDMARK_INDEX.rightHip]: { x: 0.34, y: 0.58 },
      [POSE_LANDMARK_INDEX.leftElbow]: { x: 0.56, y: 0.47 },
      [POSE_LANDMARK_INDEX.rightElbow]: { x: 0.24, y: 0.47 },
      [POSE_LANDMARK_INDEX.leftWrist]: { x: 0.62, y: 0.6 },
      [POSE_LANDMARK_INDEX.rightWrist]: { x: 0.18, y: 0.6 },
    });

    const base = engine.update(landmarks, 1000, {
      mirror: false,
      xOffset: 0,
      scale: 1,
    });
    expect(base.torsoCenter.x).toBeCloseTo(0.4, 4);
    expect(base.shoulderWidth).toBeCloseTo(0.2, 4);
    expect(base.torsoLength).toBeCloseTo(0.24, 4);

    // Mirroring reflects x around 0.5 immediately without smearing smoothed state
    const mirrored = engine.update(landmarks, 1016, {
      mirror: true,
      xOffset: 0,
      scale: 1,
    });
    expect(mirrored.mirrored).toBe(true);
    expect(mirrored.torsoCenter.x).toBeCloseTo(0.6, 4);
    expect(mirrored.joints.leftShoulder.x).toBeCloseTo(0.5, 4);
    expect(mirrored.joints.rightShoulder.x).toBeCloseTo(0.7, 4);
    // Mirrored head tilt flips sign cleanly
    expect(mirrored.headTiltRad).toBeCloseTo(-base.headTiltRad, 3);

    // Projector X-offset (+0.30) shifts entire skeleton horizontally by +0.30,
    // and Scale (1.4) scales all body dimensions by 1.4x around the body center
    const sideBySide = engine.update(landmarks, 1032, {
      mirror: false,
      xOffset: 0.3,
      scale: 1.4,
    });
    expect(sideBySide.xOffset).toBeCloseTo(0.3, 4);
    expect(sideBySide.scale).toBeCloseTo(1.4, 4);
    expect(sideBySide.torsoCenter.x).toBeCloseTo(0.4 + 0.3, 4);
    expect(sideBySide.torsoCenter.y).toBeCloseTo(base.torsoCenter.y, 4);
    expect(sideBySide.shoulderWidth).toBeCloseTo(0.2 * 1.4, 4);
    expect(sideBySide.torsoLength).toBeCloseTo(0.24 * 1.4, 4);

    // Out-of-bounds values clamp strictly to [-0.60..+0.60], [-0.50..+0.50], and [0.5..3.0]
    expect(clampAvatarXOffset(-1.2)).toBe(AVATAR_X_OFFSET_MIN);
    expect(clampAvatarXOffset(0.95)).toBe(AVATAR_X_OFFSET_MAX);
    expect(clampAvatarXOffset(Number.NaN)).toBe(0);
    expect(clampAvatarYOffset(-1.2)).toBe(AVATAR_Y_OFFSET_MIN);
    expect(clampAvatarYOffset(1.2)).toBe(AVATAR_Y_OFFSET_MAX);
    expect(clampAvatarYOffset(Number.NaN)).toBe(0);
    expect(clampAvatarScale(0.1)).toBe(AVATAR_SCALE_MIN);
    expect(clampAvatarScale(4.5)).toBe(AVATAR_SCALE_MAX);
    expect(clampAvatarScale(Number.NaN)).toBe(1);

    const clampedFrame = engine.update(landmarks, 1048, {
      mirror: false,
      xOffset: 2.0,
      yOffset: -2.0,
      scale: 0.1,
    });
    expect(clampedFrame.xOffset).toBe(0.6);
    expect(clampedFrame.yOffset).toBe(-0.5);
    expect(clampedFrame.scale).toBe(0.5);
    expect(clampedFrame.shoulderWidth).toBeCloseTo(0.2 * 0.5, 4);

    // snapshot() re-projects current smoothed state immediately when sliders change between video frames
    const reprojected = engine.snapshot(1056, {
      mirror: true,
      xOffset: -0.2,
      yOffset: 0.25,
      scale: 2.4,
    });
    expect(reprojected.hasPose).toBe(true);
    expect(reprojected.mirrored).toBe(true);
    expect(reprojected.xOffset).toBeCloseTo(-0.2, 4);
    expect(reprojected.yOffset).toBeCloseTo(0.25, 4);
    expect(reprojected.scale).toBeCloseTo(2.4, 4);
    expect(reprojected.torsoCenter.x).toBeCloseTo(0.6 - 0.2, 4);
    expect(reprojected.torsoCenter.y).toBeCloseTo(base.torsoCenter.y + 0.25, 4);
    expect(reprojected.shoulderWidth).toBeCloseTo(0.2 * 2.4, 4);
  });

  it('defines the three canonical Avatar styles (Cyber, Puppet, Mascot) with zero emojis, stage aspect projection, and idle stance', () => {
    expect(AVATAR_STYLES.map((s) => s.id)).toEqual(['cyber', 'puppet', 'mascot']);
    expect(AVATAR_STYLES.map((s) => s.labelTh)).toEqual([
      'ไซเบอร์',
      'หุ่นเงา',
      'มาสคอต',
    ]);

    for (const style of AVATAR_STYLES) {
      assertNoEmojis(`${style.labelTh} ${style.labelEn}`, `style ${style.id}`);
      expect(getAvatarStylePreset(style.id)).toBe(style);
    }

    // Aspect-preserving stage rect: 640x480 (4:3) inside 1920x1080 (16:9) pillarboxes horizontally
    const rect = computeStageProjectionRect(1920, 1080, 640, 480);
    expect(rect.height).toBeCloseTo(1080, 2);
    expect(rect.width).toBeCloseTo(1440, 2);
    expect(rect.x).toBeCloseTo(240, 2);
    expect(rect.y).toBeCloseTo(0, 2);

    // Idle stance produces a clean, centered breathing skeleton honoring xOffset and scale
    const idle = createIdleAvatarSkeleton(1.5, { xOffset: -0.2, scale: 1.2 });
    expect(idle.hasPose).toBe(true);
    expect(idle.tracking).toBe(false);
    expect(idle.torsoCenter.x).toBeCloseTo(0.3, 2);
    expect(idle.scale).toBeCloseTo(1.2, 4);
  });
});
