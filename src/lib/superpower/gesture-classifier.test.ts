import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GESTURE_DEBOUNCE_MS,
  classifyRawGesture,
  createGestureClassifier,
  type HandLandmark,
} from './gesture-classifier';

interface HandPoseSpec {
  centerX?: number;
  centerY?: number;
  scale?: number;
  rotationRad?: number;
  thumbExtended: boolean;
  indexExtended: boolean;
  middleExtended: boolean;
  ringExtended: boolean;
  pinkyExtended: boolean;
}

/**
 * Generates an anatomically plausible 21-point MediaPipe normalized hand landmark array
 * around (centerX, centerY) with optional scale and rotation.
 */
function buildSyntheticHand(spec: HandPoseSpec): HandLandmark[] {
  const cx = spec.centerX ?? 0.5;
  const cy = spec.centerY ?? 0.5;
  const s = spec.scale ?? 0.12;
  const rot = spec.rotationRad ?? 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);

  const pt = (lx: number, ly: number, lz = 0): HandLandmark => {
    const rx = lx * cos - ly * sin;
    const ry = lx * sin + ly * cos;
    return {
      x: cx + rx * s,
      y: cy + ry * s,
      z: lz * s,
    };
  };

  // Base palm frame in local hand space (+y is downward toward wrist, -y is upward toward fingertips)
  const wrist = pt(0, 0.85);

  // Thumb (left side in local frame)
  const thumbCmc = pt(-0.32, 0.62);
  const thumbMcp = pt(-0.56, 0.34);
  const thumbIp = spec.thumbExtended ? pt(-0.82, 0.08) : pt(-0.34, 0.16);
  const thumbTip = spec.thumbExtended ? pt(-1.05, -0.18) : pt(-0.1, 0.12);

  const buildFinger = (
    baseX: number,
    baseY: number,
    length: number,
    extended: boolean
  ): [HandLandmark, HandLandmark, HandLandmark, HandLandmark] => {
    const mcp = pt(baseX, baseY);
    if (extended) {
      return [
        mcp,
        pt(baseX * 1.08, baseY - length * 0.42),
        pt(baseX * 1.12, baseY - length * 0.74),
        pt(baseX * 1.15, baseY - length),
      ];
    }
    // Curled inward toward the palm center
    return [
      mcp,
      pt(baseX * 0.95, baseY - length * 0.24),
      pt(baseX * 0.75, baseY + 0.06),
      pt(baseX * 0.6, baseY + 0.32),
    ];
  };

  const index = buildFinger(-0.38, -0.02, 1.05, spec.indexExtended);
  const middle = buildFinger(-0.1, -0.1, 1.18, spec.middleExtended);
  const ring = buildFinger(0.18, -0.04, 1.08, spec.ringExtended);
  const pinky = buildFinger(0.42, 0.1, 0.86, spec.pinkyExtended);

  return [
    wrist,
    thumbCmc,
    thumbMcp,
    thumbIp,
    thumbTip,
    ...index,
    ...middle,
    ...ring,
    ...pinky,
  ];
}

function openPalmHand(overrides: Partial<HandPoseSpec> = {}): HandLandmark[] {
  return buildSyntheticHand({
    thumbExtended: true,
    indexExtended: true,
    middleExtended: true,
    ringExtended: true,
    pinkyExtended: true,
    ...overrides,
  });
}

function indexPointHand(overrides: Partial<HandPoseSpec> = {}): HandLandmark[] {
  return buildSyntheticHand({
    thumbExtended: false,
    indexExtended: true,
    middleExtended: false,
    ringExtended: false,
    pinkyExtended: false,
    ...overrides,
  });
}

function fistHand(overrides: Partial<HandPoseSpec> = {}): HandLandmark[] {
  return buildSyntheticHand({
    thumbExtended: false,
    indexExtended: false,
    middleExtended: false,
    ringExtended: false,
    pinkyExtended: false,
    ...overrides,
  });
}

describe('Superpower Gesture Classifier — Hardware Sensor Seam', () => {
  it('classifies open-palm, index-point, fist-charge, and none from 21-point hand landmarks independent of hand rotation', () => {
    const open = classifyRawGesture([openPalmHand({ centerX: 0.4, centerY: 0.6 })]);
    expect(open.gesture).toBe('open-palm');
    expect(open.primaryPalm).not.toBeNull();
    expect(open.primaryPalm!.x).toBeCloseTo(0.4, 1);
    expect(open.primaryPalm!.y).toBeCloseTo(0.62, 1);

    // Tilted 90 degrees sideways should still classify as open-palm
    const rotatedOpen = classifyRawGesture([
      openPalmHand({ centerX: 0.3, centerY: 0.5, rotationRad: Math.PI / 2 }),
    ]);
    expect(rotatedOpen.gesture).toBe('open-palm');

    const point = classifyRawGesture([indexPointHand({ centerX: 0.6, centerY: 0.5 })]);
    expect(point.gesture).toBe('index-point');
    expect(point.indexTip).not.toBeNull();
    // Index fingertip is clearly above palm center for an upright pointing hand
    expect(point.indexTip!.y).toBeLessThan(point.primaryPalm!.y - 0.08);

    const fist = classifyRawGesture([fistHand({ centerX: 0.5, centerY: 0.5 })]);
    expect(fist.gesture).toBe('fist-charge');

    // Empty hands or malformed landmarks -> none
    expect(classifyRawGesture([]).gesture).toBe('none');
    expect(classifyRawGesture([[{ x: 0.5, y: 0.5, z: 0 }]]).gesture).toBe('none');

    // Ambiguous peace sign (index + middle extended, ring + pinky curled) -> none
    const peace = classifyRawGesture([
      buildSyntheticHand({
        thumbExtended: false,
        indexExtended: true,
        middleExtended: true,
        ringExtended: false,
        pinkyExtended: false,
      }),
    ]);
    expect(peace.gesture).toBe('none');
  });

  it('classifies two open hands within range as two-hand-arc and reports palm distance, rejecting out-of-range or mismatched pairs', () => {
    const leftPalm = openPalmHand({ centerX: 0.3, centerY: 0.5 });
    const rightPalm = openPalmHand({ centerX: 0.7, centerY: 0.5 });

    const arc = classifyRawGesture([leftPalm, rightPalm]);
    expect(arc.gesture).toBe('two-hand-arc');
    expect(arc.handCount).toBe(2);
    expect(arc.primaryPalm).not.toBeNull();
    expect(arc.secondaryPalm).not.toBeNull();
    expect(arc.handDistance).toBeCloseTo(0.4, 1);

    // Two open hands too far apart (beyond max arc distance) do not form a lightning arc
    const tooFar = classifyRawGesture([
      openPalmHand({ centerX: 0.02, centerY: 0.5 }),
      openPalmHand({ centerX: 0.98, centerY: 0.5 }),
    ]);
    expect(tooFar.gesture).toBe('open-palm');

    // One open palm + one fist does NOT trigger two-hand-arc
    const mismatched = classifyRawGesture([
      openPalmHand({ centerX: 0.35, centerY: 0.5 }),
      fistHand({ centerX: 0.65, centerY: 0.5 }),
    ]);
    expect(mismatched.gesture).not.toBe('two-hand-arc');

    // If first hand is neutral ('none') and second hand is pointing, still detects index-point from the active hand
    const neutralHand = buildSyntheticHand({
      centerX: 0.25,
      centerY: 0.6,
      thumbExtended: false,
      indexExtended: true,
      middleExtended: true,
      ringExtended: false,
      pinkyExtended: false,
    });
    const activeSecond = classifyRawGesture([
      neutralHand,
      indexPointHand({ centerX: 0.72, centerY: 0.45 }),
    ]);
    expect(activeSecond.gesture).toBe('index-point');
    expect(activeSecond.primaryPalm!.x).toBeCloseTo(0.72, 1);
  });

  it('applies ~150 ms hysteresis debounce so transient poses never flicker the active Gesture', () => {
    expect(DEFAULT_GESTURE_DEBOUNCE_MS).toBe(150);
    const classifier = createGestureClassifier();

    const open = [openPalmHand()];
    const point = [indexPointHand()];
    const twoHands = [
      openPalmHand({ centerX: 0.3, centerY: 0.5 }),
      openPalmHand({ centerX: 0.7, centerY: 0.5 }),
    ];

    // Must hold >= 150 ms before activating open-palm
    expect(classifier.update(open, 1000).activeGesture).toBe('none');
    expect(classifier.update(open, 1149).activeGesture).toBe('none');
    const confirmedOpen = classifier.update(open, 1150);
    expect(confirmedOpen.activeGesture).toBe('open-palm');
    expect(confirmedOpen.gestureChanged).toBe(true);
    expect(confirmedOpen.events).toContainEqual({
      type: 'gesture-changed',
      from: 'none',
      to: 'open-palm',
      timestampMs: 1150,
    });

    // Brief 100 ms index-point glitch must NOT flicker away from open-palm
    expect(classifier.update(point, 1200).activeGesture).toBe('open-palm');
    expect(classifier.update(point, 1300).activeGesture).toBe('open-palm');
    const recovered = classifier.update(open, 1340);
    expect(recovered.activeGesture).toBe('open-palm');
    expect(recovered.gestureChanged).toBe(false);

    // Sustained 150 ms index-point transitions cleanly
    expect(classifier.update(point, 1400).activeGesture).toBe('open-palm');
    const confirmedPoint = classifier.update(point, 1550);
    expect(confirmedPoint.activeGesture).toBe('index-point');
    expect(confirmedPoint.gestureChanged).toBe(true);

    // Sustained two-hand-arc transitions cleanly
    expect(classifier.update(twoHands, 1600).activeGesture).toBe('index-point');
    const confirmedArc = classifier.update(twoHands, 1750);
    expect(confirmedArc.activeGesture).toBe('two-hand-arc');
    expect(confirmedArc.gestureChanged).toBe(true);

    // Brief 1-frame tracking loss (80 ms) does not drop active gesture; >= 150 ms clears to none
    expect(classifier.update([], 1800).activeGesture).toBe('two-hand-arc');
    expect(classifier.update([], 1880).activeGesture).toBe('two-hand-arc');
    expect(classifier.update(twoHands, 1900).activeGesture).toBe('two-hand-arc');
    expect(classifier.update([], 2000).activeGesture).toBe('two-hand-arc');
    expect(classifier.update([], 2150).activeGesture).toBe('none');

    // Reset clears active and pending gesture state
    classifier.update(open, 2200);
    classifier.update(open, 2360);
    classifier.reset();
    expect(classifier.getActiveGesture()).toBe('none');
  });

  it('accumulates charge during fist-charge and triggers fist-burst when releasing into open-palm (including across a brief half-open release gap)', () => {
    const classifier = createGestureClassifier();
    const fist = [fistHand({ centerX: 0.48, centerY: 0.52 })];
    const open = [openPalmHand({ centerX: 0.5, centerY: 0.5 })];
    const point = [indexPointHand({ centerX: 0.5, centerY: 0.5 })];

    // Confirm fist-charge at t=150
    classifier.update(fist, 0);
    const enteredFist = classifier.update(fist, 150);
    expect(enteredFist.activeGesture).toBe('fist-charge');
    expect(enteredFist.chargeLevel).toBeGreaterThan(0);

    // Holding fist increases chargeLevel up to 1
    const midCharge = classifier.update(fist, 500);
    const fullCharge = classifier.update(fist, 1100);
    expect(midCharge.chargeLevel).toBeGreaterThan(enteredFist.chargeLevel);
    expect(fullCharge.chargeLevel).toBe(1);

    // Brief 60 ms half-open transition frame (neutral) before open-palm must not cancel burst
    expect(classifier.update([], 1140).activeGesture).toBe('fist-charge');
    const preBurst = classifier.update(open, 1200);
    expect(preBurst.burstTriggered).toBe(false);

    // Sustained open-palm confirms transition and triggers fist-burst
    const burstFrame = classifier.update(open, 1350);
    expect(burstFrame.activeGesture).toBe('open-palm');
    expect(burstFrame.burstTriggered).toBe(true);
    expect(burstFrame.burstChargeLevel).toBe(1);
    expect(burstFrame.burstOrigin).not.toBeNull();
    expect(burstFrame.burstOrigin!.x).toBeCloseTo(0.5, 1);
    expect(burstFrame.events).toContainEqual(
      expect.objectContaining({
        type: 'fist-burst',
        chargeLevel: 1,
        timestampMs: 1350,
      })
    );

    // Subsequent open-palm frame does NOT re-fire burst
    const afterBurst = classifier.update(open, 1400);
    expect(afterBurst.burstTriggered).toBe(false);

    // Fist -> index-point does NOT trigger fist-burst
    classifier.update(fist, 2000);
    classifier.update(fist, 2150);
    classifier.update(fist, 2400);
    classifier.update(point, 2450);
    const toPoint = classifier.update(point, 2600);
    expect(toPoint.activeGesture).toBe('index-point');
    expect(toPoint.burstTriggered).toBe(false);

    // Fist -> long empty gap (700 ms) -> open-palm does NOT trigger fist-burst
    classifier.update(fist, 3000);
    classifier.update(fist, 3150);
    classifier.update(fist, 3400);
    classifier.update([], 3450);
    expect(classifier.update([], 3650).activeGesture).toBe('none');
    classifier.update(open, 4200);
    const lateOpen = classifier.update(open, 4360);
    expect(lateOpen.activeGesture).toBe('open-palm');
    expect(lateOpen.burstTriggered).toBe(false);
  });

  it('tracks 4–6 concurrent hands across multiple performers and forms multiple disjoint Lightning Arc pairs plus solo orbs', () => {
    // 2 performers (4 open palms): left performer (0.15, 0.30) and right performer (0.70, 0.85)
    const fourOpenPalms = [
      openPalmHand({ centerX: 0.15, centerY: 0.5 }),
      openPalmHand({ centerX: 0.32, centerY: 0.5 }),
      openPalmHand({ centerX: 0.68, centerY: 0.5 }),
      openPalmHand({ centerX: 0.85, centerY: 0.5 }),
    ];
    const fourResult = classifyRawGesture(fourOpenPalms);
    expect(fourResult.gesture).toBe('two-hand-arc');
    expect(fourResult.handCount).toBe(4);
    expect(fourResult.arcPairs).toHaveLength(2);
    expect(fourResult.activeHands.filter((h) => h.inArc)).toHaveLength(4);

    // 3 open palms + 1 pointing finger: 1 arc pair + 1 solo open palm + 1 index-point
    const mixedFour = [
      openPalmHand({ centerX: 0.2, centerY: 0.5 }),
      openPalmHand({ centerX: 0.36, centerY: 0.5 }),
      openPalmHand({ centerX: 0.8, centerY: 0.45 }),
      indexPointHand({ centerX: 0.6, centerY: 0.35 }),
    ];
    const mixedResult = classifyRawGesture(mixedFour);
    expect(mixedResult.gesture).toBe('two-hand-arc');
    expect(mixedResult.arcPairs).toHaveLength(1);
    expect(mixedResult.activeHands.filter((h) => h.pose === 'open-palm' && !h.inArc)).toHaveLength(1);
    expect(mixedResult.activeHands.filter((h) => h.pose === 'index-point')).toHaveLength(1);

    // Debounced classifier requires 150ms per hand before adding a second arc pair,
    // and supports independent per-hand fist-burst while another hand stays open.
    const classifier = createGestureClassifier();
    const pair1 = [
      openPalmHand({ centerX: 0.15, centerY: 0.5 }),
      openPalmHand({ centerX: 0.32, centerY: 0.5 }),
    ];
    classifier.update(pair1, 0);
    const firstArc = classifier.update(pair1, 160);
    expect(firstArc.arcPairs).toHaveLength(1);

    // Second performer appears for 1 frame (< 150ms) -> second arc pair must NOT flash yet
    const flashSecond = classifier.update(fourOpenPalms, 200);
    expect(flashSecond.arcPairs).toHaveLength(1);
    // After holding >= 150ms, both arc pairs are active
    const confirmedTwoArcs = classifier.update(fourOpenPalms, 360);
    expect(confirmedTwoArcs.arcPairs).toHaveLength(2);
  });
});
