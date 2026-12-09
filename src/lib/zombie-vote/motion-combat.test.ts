import { describe, expect, it } from 'vitest';
import { createMotionCombat } from './motion-combat';

function pose(wristX: number) {
  return Array.from({length: 33}, (_, i) => ({x: i === 15 ? wristX : 0.5, y: 0.5, visibility: 1}));
}

describe('motion combat', () => {
  it('detects a fast punch near the zombie, but not a stationary hand or a distant gesture', () => {
    const combat = createMotionCombat();
    const zombie = [{id: 1, x: 0.7, y: 0.5, radius: 0.04}];
    expect(combat.update(pose(0.5), zombie, 0).hits).toEqual([]);
    expect(combat.update(pose(0.5), zombie, 200).hits).toEqual([]);
    expect(combat.update(pose(0.68), zombie, 300).hits).toEqual([1]);
    expect(combat.update(pose(0.68), zombie, 500).hits).toEqual([]);
    expect(combat.update(pose(0.2), zombie, 900).hits).toEqual([]);
  });
  it('retains the last known player position when tracking is lost', () => {
    const combat = createMotionCombat();
    const first = combat.update(pose(0.5), [], 0).player;
    expect(combat.update([], [], 100).player).toEqual(first);
  });
  it('does not turn low-confidence landmarks or tracking gaps into hits', () => {
    const combat = createMotionCombat();
    const zombie = [{id: 4, x: 0.7, y: 0.5, radius: 0.04}];
    combat.update(pose(0.5), zombie, 0);
    const obscured = pose(0.68).map((point, index) => index === 15 ? { ...point, visibility: 0.1 } : point);
    expect(combat.update(obscured, zombie, 100).hits).toEqual([]);
    expect(combat.update(pose(0.68), zombie, 200).hits).toEqual([]);
    expect(combat.update(pose(0.5), zombie, 1200).hits).toEqual([]);
  });
  it('accepts a punch towards the camera and rejects withdrawing the hand', () => {
    const combat = createMotionCombat();
    const target = [{id: 5, x: 0.6, y: 0.5, radius: 0.04}];
    const withDepth = (z: number) => pose(0.6).map((point, index) => ({ ...point, z: index === 15 ? z : 0 }));
    combat.update(withDepth(0), target, 0);
    expect(combat.update(withDepth(-0.12), target, 100).hits).toEqual([5]);
    expect(combat.update(withDepth(0), target, 800).hits).toEqual([]);
  });
  it('does not treat the whole body moving together as a punch', () => {
    const combat = createMotionCombat();
    const target = [{id: 6, x: 0.7, y: 0.5, radius: 0.04}];
    combat.update(pose(0.5), target, 0);
    const moved = pose(0.5).map(point => ({ ...point, x: point.x + 0.2 }));
    expect(combat.update(moved, target, 100).hits).toEqual([]);
  });
  it('does not treat a changed camera view as a strike', () => {
    const combat = createMotionCombat();
    const target = [{id: 7, x: 0.7, y: 0.5, radius: 0.04}];
    combat.update(pose(0.5), target, 0);
    combat.resetTracking();
    expect(combat.update(pose(0.7), target, 100).hits).toEqual([]);
  });

  it('detects a fast kick (ankle swing) even when radial hip-to-ankle distance shrinks', () => {
    const combat = createMotionCombat();
    const kickPose = (ankleX: number, ankleY: number) =>
      Array.from({ length: 33 }, (_, i) => {
        if (i === 23 || i === 24) return { x: 0.5, y: 0.52, visibility: 1 };
        if (i === 27) return { x: ankleX, y: ankleY, visibility: 1 };
        return { x: 0.5, y: 0.4, visibility: 1 };
      });
    const target = [{ id: 8, x: 0.76, y: 0.68, radius: 0.04 }];
    // Standing ankle straight down (dist 0.38) -> kicks sideways/up (dist 0.305)
    expect(combat.update(kickPose(0.5, 0.9), target, 0).hits).toEqual([]);
    expect(combat.update(kickPose(0.76, 0.68), target, 120).hits).toEqual([8]);
  });

  it('detects a horizontal side-swing punch and rejects pulling the hand back inward', () => {
    const combat = createMotionCombat();
    const armPose = (wx: number, wy: number) =>
      Array.from({ length: 33 }, (_, i) => {
        if (i === 11) return { x: 0.5, y: 0.5, visibility: 1 };
        if (i === 15) return { x: wx, y: wy, visibility: 1 };
        return { x: 0.5, y: 0.5, visibility: 1 };
      });
    const target = [{ id: 9, x: 0.7, y: 0.58, radius: 0.04 }];
    // Arm extended down-ish (0.5, 0.72) swings sideways across to (0.7, 0.58)
    expect(combat.update(armPose(0.5, 0.72), target, 0).hits).toEqual([]);
    expect(combat.update(armPose(0.7, 0.58), target, 100).hits).toEqual([9]);
    // Pulling hand straight back inward to shoulder (0.52, 0.51) must not strike
    const closeTarget = [{ id: 10, x: 0.52, y: 0.51, radius: 0.04 }];
    expect(combat.update(armPose(0.52, 0.51), closeTarget, 200).hits).toEqual([]);
  });

  it('picks the nearest eligible zombie within aim-assist range instead of array order', () => {
    const combat = createMotionCombat();
    const targets = [
      { id: 101, x: 0.79, y: 0.5, radius: 0.04 }, // dist 0.11 (within 0.16)
      { id: 102, x: 0.7, y: 0.5, radius: 0.04 },  // dist 0.02 (nearest!)
    ];
    combat.update(pose(0.5), targets, 0);
    expect(combat.update(pose(0.68), targets, 100).hits).toEqual([102]);
  });
});
