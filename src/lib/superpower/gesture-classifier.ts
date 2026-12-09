export interface HandLandmark {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export type SuperpowerGesture =
  | 'none'
  | 'open-palm'
  | 'index-point'
  | 'fist-charge'
  | 'two-hand-arc';

export type SingleHandPose = 'open-palm' | 'index-point' | 'fist-charge' | 'none';

export interface ActiveHandObservation {
  readonly id?: number;
  readonly pose: SingleHandPose;
  readonly palm: Point2D;
  readonly indexTip: Point2D;
  readonly inArc: boolean;
  readonly chargeLevel?: number;
}

export interface HandArcPair {
  readonly firstPalm: Point2D;
  readonly secondPalm: Point2D;
  readonly distance: number;
}

export interface RawGestureClassification {
  readonly gesture: SuperpowerGesture;
  readonly primaryPalm: Point2D | null;
  readonly secondaryPalm: Point2D | null;
  readonly indexTip: Point2D | null;
  readonly handDistance: number | null;
  readonly handCount: number;
  readonly activeHands: readonly ActiveHandObservation[];
  readonly arcPairs: readonly HandArcPair[];
}

const REQUIRED_LANDMARK_COUNT = 21;

const LANDMARK = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_DIP: 15,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20,
} as const;

interface AnalyzedHand {
  readonly pose: SingleHandPose;
  readonly palm: Point2D;
  readonly indexTip: Point2D;
}

function dist2D(a: HandLandmark, b: HandLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isValidHand(landmarks: readonly HandLandmark[]): boolean {
  if (landmarks.length < REQUIRED_LANDMARK_COUNT) return false;
  for (let i = 0; i < REQUIRED_LANDMARK_COUNT; i += 1) {
    const pt = landmarks[i];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      return false;
    }
  }
  return true;
}

function computePalmCenter(landmarks: readonly HandLandmark[]): Point2D {
  const indices = [
    LANDMARK.WRIST,
    LANDMARK.INDEX_MCP,
    LANDMARK.MIDDLE_MCP,
    LANDMARK.RING_MCP,
    LANDMARK.PINKY_MCP,
  ];
  let sumX = 0;
  let sumY = 0;
  for (const idx of indices) {
    sumX += landmarks[idx].x;
    sumY += landmarks[idx].y;
  }
  return {
    x: sumX / indices.length,
    y: sumY / indices.length,
  };
}

function isFingerExtended(
  landmarks: readonly HandLandmark[],
  mcpIdx: number,
  pipIdx: number,
  tipIdx: number
): boolean {
  const wrist = landmarks[LANDMARK.WRIST];
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];
  const distTip = dist2D(wrist, tip);
  const distPip = dist2D(wrist, pip);
  const distMcp = dist2D(wrist, mcp);
  return distTip > distPip * 1.15 && distTip > distMcp * 1.35;
}

function isFingerCurled(
  landmarks: readonly HandLandmark[],
  mcpIdx: number,
  pipIdx: number,
  tipIdx: number
): boolean {
  const wrist = landmarks[LANDMARK.WRIST];
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];
  const distTip = dist2D(wrist, tip);
  const distPip = dist2D(wrist, pip);
  const distMcp = dist2D(wrist, mcp);
  return distTip <= distPip * 1.08 || distTip < distMcp * 1.2;
}

function isThumbExtended(
  landmarks: readonly HandLandmark[],
  palmSize: number
): boolean {
  const wrist = landmarks[LANDMARK.WRIST];
  const thumbMcp = landmarks[LANDMARK.THUMB_MCP];
  const thumbIp = landmarks[LANDMARK.THUMB_IP];
  const thumbTip = landmarks[LANDMARK.THUMB_TIP];
  const indexMcp = landmarks[LANDMARK.INDEX_MCP];
  const pinkyMcp = landmarks[LANDMARK.PINKY_MCP];

  const reachAcrossPalm = dist2D(thumbTip, pinkyMcp);
  const mcpAcrossPalm = dist2D(thumbMcp, pinkyMcp);
  const distFromIndexMcp = dist2D(thumbTip, indexMcp);
  const distWristTip = dist2D(wrist, thumbTip);
  const distWristIp = dist2D(wrist, thumbIp);

  return (
    reachAcrossPalm > mcpAcrossPalm * 1.12 &&
    distFromIndexMcp > palmSize * 0.35 &&
    distWristTip > distWristIp * 1.03
  );
}

function analyzeSingleHand(landmarks: readonly HandLandmark[]): AnalyzedHand {
  const wrist = landmarks[LANDMARK.WRIST];
  const middleMcp = landmarks[LANDMARK.MIDDLE_MCP];
  const palmSize = Math.max(dist2D(wrist, middleMcp), 1e-4);
  const palm = computePalmCenter(landmarks);
  const indexTipPt = landmarks[LANDMARK.INDEX_TIP];

  const thumbExt = isThumbExtended(landmarks, palmSize);
  const indexExt = isFingerExtended(
    landmarks,
    LANDMARK.INDEX_MCP,
    LANDMARK.INDEX_PIP,
    LANDMARK.INDEX_TIP
  );
  const middleExt = isFingerExtended(
    landmarks,
    LANDMARK.MIDDLE_MCP,
    LANDMARK.MIDDLE_PIP,
    LANDMARK.MIDDLE_TIP
  );
  const ringExt = isFingerExtended(
    landmarks,
    LANDMARK.RING_MCP,
    LANDMARK.RING_PIP,
    LANDMARK.RING_TIP
  );
  const pinkyExt = isFingerExtended(
    landmarks,
    LANDMARK.PINKY_MCP,
    LANDMARK.PINKY_PIP,
    LANDMARK.PINKY_TIP
  );

  const indexCurled = isFingerCurled(
    landmarks,
    LANDMARK.INDEX_MCP,
    LANDMARK.INDEX_PIP,
    LANDMARK.INDEX_TIP
  );
  const middleCurled = isFingerCurled(
    landmarks,
    LANDMARK.MIDDLE_MCP,
    LANDMARK.MIDDLE_PIP,
    LANDMARK.MIDDLE_TIP
  );
  const ringCurled = isFingerCurled(
    landmarks,
    LANDMARK.RING_MCP,
    LANDMARK.RING_PIP,
    LANDMARK.RING_TIP
  );
  const pinkyCurled = isFingerCurled(
    landmarks,
    LANDMARK.PINKY_MCP,
    LANDMARK.PINKY_PIP,
    LANDMARK.PINKY_TIP
  );

  let pose: SingleHandPose = 'none';
  if (thumbExt && indexExt && middleExt && ringExt && pinkyExt) {
    pose = 'open-palm';
  } else if (indexExt && middleCurled && ringCurled && pinkyCurled) {
    pose = 'index-point';
  } else if (indexCurled && middleCurled && ringCurled && pinkyCurled && !thumbExt) {
    pose = 'fist-charge';
  }

  return {
    pose,
    palm,
    indexTip: { x: indexTipPt.x, y: indexTipPt.y },
  };
}

export const DEFAULT_MIN_TWO_HAND_DISTANCE = 0.06;
export const DEFAULT_MAX_TWO_HAND_DISTANCE = 0.88;
export const DEFAULT_GESTURE_DEBOUNCE_MS = 150;
export const DEFAULT_FIST_FULL_CHARGE_MS = 850;
export const DEFAULT_FIST_RELEASE_GRACE_MS = 400;

export type SuperpowerGestureEvent =
  | {
      readonly type: 'gesture-changed';
      readonly from: SuperpowerGesture;
      readonly to: SuperpowerGesture;
      readonly timestampMs: number;
    }
  | {
      readonly type: 'fist-burst';
      readonly origin: Point2D;
      readonly chargeLevel: number;
      readonly timestampMs: number;
    };

export interface GestureClassificationFrame {
  readonly rawGesture: SuperpowerGesture;
  readonly activeGesture: SuperpowerGesture;
  readonly gestureChanged: boolean;
  readonly burstTriggered: boolean;
  readonly burstOrigin: Point2D | null;
  readonly burstChargeLevel: number;
  readonly chargeLevel: number;
  readonly primaryPalm: Point2D | null;
  readonly secondaryPalm: Point2D | null;
  readonly indexTip: Point2D | null;
  readonly handDistance: number | null;
  readonly handCount: number;
  readonly activeHands?: readonly ActiveHandObservation[];
  readonly arcPairs?: readonly HandArcPair[];
  readonly events: readonly SuperpowerGestureEvent[];
  readonly timestampMs: number;
}

export interface GestureClassifierOptions extends RawGestureClassifierOptions {
  debounceMs?: number;
  fistFullChargeMs?: number;
  fistReleaseGraceMs?: number;
}

export interface GestureClassifier {
  update(
    hands: readonly (readonly HandLandmark[])[],
    timestampMs: number
  ): GestureClassificationFrame;
  getActiveGesture(): SuperpowerGesture;
  reset(): void;
}

export interface RawGestureClassifierOptions {
  minTwoHandDistance?: number;
  maxTwoHandDistance?: number;
}

export function classifyRawGesture(
  hands: readonly (readonly HandLandmark[])[],
  options: RawGestureClassifierOptions = {}
): RawGestureClassification {
  const validHands = hands.filter(isValidHand);
  if (validHands.length === 0) {
    return {
      gesture: 'none',
      primaryPalm: null,
      secondaryPalm: null,
      indexTip: null,
      handDistance: null,
      handCount: 0,
      activeHands: [],
      arcPairs: [],
    };
  }

  const minTwoHandDistance =
    options.minTwoHandDistance ?? DEFAULT_MIN_TWO_HAND_DISTANCE;
  const maxTwoHandDistance =
    options.maxTwoHandDistance ?? DEFAULT_MAX_TWO_HAND_DISTANCE;

  const analyzed = validHands.map(analyzeSingleHand);

  // Greedily pair any open-palm hands within arc distance (supports 1 or multiple performers)
  const openPalmIndices: number[] = [];
  for (let i = 0; i < analyzed.length; i += 1) {
    if (analyzed[i].pose === 'open-palm') {
      openPalmIndices.push(i);
    }
  }

  const candidatePairs: { i: number; j: number; distance: number }[] = [];
  for (let a = 0; a < openPalmIndices.length; a += 1) {
    for (let b = a + 1; b < openPalmIndices.length; b += 1) {
      const i = openPalmIndices[a];
      const j = openPalmIndices[b];
      const distance = Math.hypot(
        analyzed[i].palm.x - analyzed[j].palm.x,
        analyzed[i].palm.y - analyzed[j].palm.y
      );
      if (distance >= minTwoHandDistance && distance <= maxTwoHandDistance) {
        candidatePairs.push({ i, j, distance });
      }
    }
  }
  candidatePairs.sort((a, b) => a.distance - b.distance);

  const pairedIndices = new Set<number>();
  const arcPairs: HandArcPair[] = [];
  for (const pair of candidatePairs) {
    if (pairedIndices.has(pair.i) || pairedIndices.has(pair.j)) continue;
    pairedIndices.add(pair.i);
    pairedIndices.add(pair.j);
    arcPairs.push({
      firstPalm: analyzed[pair.i].palm,
      secondPalm: analyzed[pair.j].palm,
      distance: pair.distance,
    });
  }

  const activeHands: ActiveHandObservation[] = analyzed.map((hand, idx) => ({
    pose: hand.pose,
    palm: hand.palm,
    indexTip: hand.indexTip,
    inArc: pairedIndices.has(idx),
  }));

  if (arcPairs.length > 0) {
    const primaryPair = arcPairs[0];
    return {
      gesture: 'two-hand-arc',
      primaryPalm: primaryPair.firstPalm,
      secondaryPalm: primaryPair.secondPalm,
      indexTip: analyzed[0].indexTip,
      handDistance: primaryPair.distance,
      handCount: analyzed.length,
      activeHands,
      arcPairs,
    };
  }

  if (analyzed.length >= 2) {
    const first = analyzed[0];
    const second = analyzed[1];
    const handDistance = Math.hypot(
      first.palm.x - second.palm.x,
      first.palm.y - second.palm.y
    );

    const active = analyzed.find((hand) => hand.pose !== 'none') ?? first;
    const other = active === first ? second : first;
    return {
      gesture: active.pose,
      primaryPalm: active.palm,
      secondaryPalm: other.palm,
      indexTip: active.indexTip,
      handDistance,
      handCount: analyzed.length,
      activeHands,
      arcPairs: [],
    };
  }

  const primary = analyzed[0];

  return {
    gesture: primary.pose,
    primaryPalm: primary.palm,
    secondaryPalm: null,
    indexTip: primary.indexTip,
    handDistance: null,
    handCount: 1,
    activeHands,
    arcPairs: [],
  };
}

export function createGestureClassifier(
  options: GestureClassifierOptions = {}
): GestureClassifier {
  const debounceMs = Math.max(0, options.debounceMs ?? DEFAULT_GESTURE_DEBOUNCE_MS);
  const fistFullChargeMs = Math.max(
    1,
    options.fistFullChargeMs ?? DEFAULT_FIST_FULL_CHARGE_MS
  );
  const fistReleaseGraceMs = Math.max(
    0,
    options.fistReleaseGraceMs ?? DEFAULT_FIST_RELEASE_GRACE_MS
  );
  const rawOptions: RawGestureClassifierOptions = {
    minTwoHandDistance: options.minTwoHandDistance,
    maxTwoHandDistance: options.maxTwoHandDistance,
  };

  let activeGesture: SuperpowerGesture = 'none';
  let pendingGesture: SuperpowerGesture | null = null;
  let pendingSinceMs = 0;
  let fistEnteredAtMs: number | null = null;
  let currentChargeLevel = 0;
  let lastFistPalm: Point2D = { x: 0.5, y: 0.5 };
  let recentChargedFist: {
    chargeLevel: number;
    origin: Point2D;
    releasedAtMs: number;
  } | null = null;

  interface TrackedHandSlot {
    id: number;
    palm: Point2D;
    indexTip: Point2D;
    activePose: SingleHandPose;
    pendingPose: SingleHandPose | null;
    pendingSinceMs: number;
    inArc: boolean;
    fistEnteredAtMs: number | null;
    chargeLevel: number;
    lastFistPalm: Point2D;
    recentChargedFist: {
      chargeLevel: number;
      origin: Point2D;
      releasedAtMs: number;
    } | null;
  }

  let nextHandSlotId = 1;
  let handSlots: TrackedHandSlot[] = [];
  const minArcDist = options.minTwoHandDistance ?? DEFAULT_MIN_TWO_HAND_DISTANCE;
  const maxArcDist = options.maxTwoHandDistance ?? DEFAULT_MAX_TWO_HAND_DISTANCE;

  const computeSlotCharge = (enteredAt: number | null, nowMs: number): number => {
    if (enteredAt === null) return 0;
    const heldMs = Math.max(0, nowMs - enteredAt);
    return Math.min(1, 0.2 + (heldMs / fistFullChargeMs) * 0.8);
  };

  const updateHandSlots = (
    rawHands: readonly ActiveHandObservation[],
    nowMs: number,
    events: SuperpowerGestureEvent[],
    primaryBurstOrigin: Point2D | null
  ): { hands: ActiveHandObservation[]; arcPairs: HandArcPair[] } => {
    const usedSlots = new Set<number>();
    const nextSlots: TrackedHandSlot[] = [];

    const maybePushHandBurst = (origin: Point2D, level: number) => {
      if (
        primaryBurstOrigin &&
        Math.hypot(origin.x - primaryBurstOrigin.x, origin.y - primaryBurstOrigin.y) < 0.08
      ) {
        return;
      }
      events.push({
        type: 'fist-burst',
        origin,
        chargeLevel: level,
        timestampMs: nowMs,
      });
    };

    for (const hand of rawHands) {
      let bestIdx = -1;
      let bestDist = 0.25;
      for (let i = 0; i < handSlots.length; i += 1) {
        if (usedSlots.has(i)) continue;
        const d = Math.hypot(
          handSlots[i].palm.x - hand.palm.x,
          handSlots[i].palm.y - hand.palm.y
        );
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) {
        usedSlots.add(bestIdx);
        const slot = handSlots[bestIdx];
        let nextActivePose = slot.activePose;
        let nextPendingPose = slot.pendingPose;
        let nextPendingSince = slot.pendingSinceMs;
        let slotFistEntered = slot.fistEnteredAtMs;
        let slotCharge =
          slot.activePose === 'fist-charge'
            ? computeSlotCharge(slot.fistEnteredAtMs, nowMs)
            : 0;
        let slotLastFistPalm =
          slot.activePose === 'fist-charge' ? hand.palm : slot.lastFistPalm;
        let slotRecentFist = slot.recentChargedFist;

        if (hand.pose === nextActivePose) {
          nextPendingPose = null;
        } else {
          if (nextPendingPose !== hand.pose) {
            nextPendingPose = hand.pose;
            nextPendingSince = nowMs;
          }
          if (nowMs - nextPendingSince >= debounceMs) {
            const prevPose = nextActivePose;
            nextActivePose = hand.pose;
            nextPendingPose = null;

            if (nextActivePose === 'fist-charge') {
              slotFistEntered = nowMs;
              slotCharge = computeSlotCharge(slotFistEntered, nowMs);
              slotLastFistPalm = hand.palm;
              slotRecentFist = null;
            } else if (prevPose === 'fist-charge') {
              const releasedCharge = Math.max(0.2, slotCharge);
              const origin = hand.palm ?? slotLastFistPalm;
              slotFistEntered = null;
              slotCharge = 0;
              if (nextActivePose === 'open-palm') {
                slotRecentFist = null;
                maybePushHandBurst(origin, releasedCharge);
              } else if (nextActivePose === 'none') {
                slotRecentFist = {
                  chargeLevel: releasedCharge,
                  origin,
                  releasedAtMs: nowMs,
                };
              } else {
                slotRecentFist = null;
              }
            } else if (
              nextActivePose === 'open-palm' &&
              prevPose === 'none' &&
              slotRecentFist &&
              nowMs - slotRecentFist.releasedAtMs <= fistReleaseGraceMs
            ) {
              maybePushHandBurst(hand.palm, slotRecentFist.chargeLevel);
              slotRecentFist = null;
            } else {
              slotRecentFist = null;
            }
          }
        }

        nextSlots.push({
          id: slot.id,
          palm: hand.palm,
          indexTip: hand.indexTip,
          activePose: nextActivePose,
          pendingPose: nextPendingPose,
          pendingSinceMs: nextPendingSince,
          inArc: false,
          fistEnteredAtMs: slotFistEntered,
          chargeLevel: nextActivePose === 'fist-charge' ? slotCharge : 0,
          lastFistPalm: slotLastFistPalm,
          recentChargedFist: slotRecentFist,
        });
      } else {
        const immediatePose = debounceMs === 0 ? hand.pose : 'none';
        const fistEntered = immediatePose === 'fist-charge' ? nowMs : null;
        nextSlots.push({
          id: nextHandSlotId++,
          palm: hand.palm,
          indexTip: hand.indexTip,
          activePose: immediatePose,
          pendingPose: debounceMs === 0 ? null : hand.pose,
          pendingSinceMs: nowMs,
          inArc: false,
          fistEnteredAtMs: fistEntered,
          chargeLevel: fistEntered !== null ? 0.2 : 0,
          lastFistPalm: hand.palm,
          recentChargedFist: null,
        });
      }
    }

    // Greedily pair ONLY debounced open-palm hands into Lightning Arcs
    const debouncedOpenIndices: number[] = [];
    for (let i = 0; i < nextSlots.length; i += 1) {
      if (nextSlots[i].activePose === 'open-palm') {
        debouncedOpenIndices.push(i);
      }
    }
    const candidates: { i: number; j: number; distance: number }[] = [];
    for (let a = 0; a < debouncedOpenIndices.length; a += 1) {
      for (let b = a + 1; b < debouncedOpenIndices.length; b += 1) {
        const i = debouncedOpenIndices[a];
        const j = debouncedOpenIndices[b];
        const distance = Math.hypot(
          nextSlots[i].palm.x - nextSlots[j].palm.x,
          nextSlots[i].palm.y - nextSlots[j].palm.y
        );
        if (distance >= minArcDist && distance <= maxArcDist) {
          candidates.push({ i, j, distance });
        }
      }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    const paired = new Set<number>();
    const debouncedArcPairs: HandArcPair[] = [];
    for (const pair of candidates) {
      if (paired.has(pair.i) || paired.has(pair.j)) continue;
      paired.add(pair.i);
      paired.add(pair.j);
      nextSlots[pair.i].inArc = true;
      nextSlots[pair.j].inArc = true;
      debouncedArcPairs.push({
        firstPalm: nextSlots[pair.i].palm,
        secondPalm: nextSlots[pair.j].palm,
        distance: pair.distance,
      });
    }

    handSlots = nextSlots;
    return {
      hands: handSlots.map((slot) => ({
        id: slot.id,
        pose: slot.activePose,
        palm: slot.palm,
        indexTip: slot.indexTip,
        inArc: slot.inArc,
        chargeLevel: slot.chargeLevel,
      })),
      arcPairs: debouncedArcPairs,
    };
  };

  const computeChargeLevel = (nowMs: number): number => {
    if (fistEnteredAtMs === null) return 0;
    const heldMs = Math.max(0, nowMs - fistEnteredAtMs);
    return Math.min(1, 0.2 + (heldMs / fistFullChargeMs) * 0.8);
  };

  return {
    update(hands, timestampMs): GestureClassificationFrame {
      const raw = classifyRawGesture(hands, rawOptions);
      const events: SuperpowerGestureEvent[] = [];
      let gestureChanged = false;
      let burstTriggered = false;
      let burstOrigin: Point2D | null = null;
      let burstChargeLevel = 0;

      if (activeGesture === 'fist-charge') {
        currentChargeLevel = computeChargeLevel(timestampMs);
        if (raw.primaryPalm) {
          lastFistPalm = raw.primaryPalm;
        }
      }

      if (raw.gesture === activeGesture) {
        pendingGesture = null;
      } else {
        if (pendingGesture !== raw.gesture) {
          pendingGesture = raw.gesture;
          pendingSinceMs = timestampMs;
        }
        if (timestampMs - pendingSinceMs >= debounceMs) {
          const previous = activeGesture;
          activeGesture = raw.gesture;
          pendingGesture = null;
          gestureChanged = true;
          events.push({
            type: 'gesture-changed',
            from: previous,
            to: activeGesture,
            timestampMs,
          });

          if (activeGesture === 'fist-charge') {
            fistEnteredAtMs = timestampMs;
            currentChargeLevel = computeChargeLevel(timestampMs);
            if (raw.primaryPalm) {
              lastFistPalm = raw.primaryPalm;
            }
            recentChargedFist = null;
          } else if (previous === 'fist-charge') {
            const releasedCharge = Math.max(0.2, currentChargeLevel);
            const origin = raw.primaryPalm ?? lastFistPalm;
            fistEnteredAtMs = null;
            currentChargeLevel = 0;

            if (activeGesture === 'open-palm') {
              burstTriggered = true;
              burstOrigin = origin;
              burstChargeLevel = releasedCharge;
              recentChargedFist = null;
              events.push({
                type: 'fist-burst',
                origin,
                chargeLevel: releasedCharge,
                timestampMs,
              });
            } else if (activeGesture === 'none') {
              recentChargedFist = {
                chargeLevel: releasedCharge,
                origin,
                releasedAtMs: timestampMs,
              };
            } else {
              recentChargedFist = null;
            }
          } else if (
            activeGesture === 'open-palm' &&
            previous === 'none' &&
            recentChargedFist &&
            timestampMs - recentChargedFist.releasedAtMs <= fistReleaseGraceMs
          ) {
            const origin = raw.primaryPalm ?? recentChargedFist.origin;
            burstTriggered = true;
            burstOrigin = origin;
            burstChargeLevel = recentChargedFist.chargeLevel;
            recentChargedFist = null;
            events.push({
              type: 'fist-burst',
              origin,
              chargeLevel: burstChargeLevel,
              timestampMs,
            });
          } else {
            recentChargedFist = null;
          }
        }
      }

      const chargeLevel =
        activeGesture === 'fist-charge' ? currentChargeLevel : 0;
      const { hands: debouncedHands, arcPairs: debouncedArcPairs } = updateHandSlots(
        raw.activeHands,
        timestampMs,
        events,
        burstOrigin
      );

      return {
        rawGesture: raw.gesture,
        activeGesture,
        gestureChanged,
        burstTriggered,
        burstOrigin,
        burstChargeLevel,
        chargeLevel,
        primaryPalm: raw.primaryPalm,
        secondaryPalm: raw.secondaryPalm,
        indexTip: raw.indexTip,
        handDistance: raw.handDistance,
        handCount: raw.handCount,
        activeHands: debouncedHands,
        arcPairs: debouncedArcPairs,
        events,
        timestampMs,
      };
    },

    getActiveGesture(): SuperpowerGesture {
      return activeGesture;
    },

    reset(): void {
      activeGesture = 'none';
      pendingGesture = null;
      pendingSinceMs = 0;
      fistEnteredAtMs = null;
      currentChargeLevel = 0;
      recentChargedFist = null;
      handSlots = [];
    },
  };
}
