import {
  normalizeRoomCode,
  type HostRoomChannel,
  type RoomConnectionStatus,
  type RoomTransport,
  type Unsubscribe,
} from './room-transport';
import type {
  Act2ChoiceId,
  Act3ChoiceId,
  ActNumber,
  ChoiceId,
  DecisionOptionSummary,
  DecisionWindowSnapshot,
  EndingId,
  GamePhase,
  ResolvedWindowSummary,
  RoomStateSnapshot,
  StoryRoute,
  WindowResolutionKind,
} from './types';

export interface ZombieVoteTimings {
  readonly act1WaveMs: number;
  readonly decisionWindowMs: number;
  readonly act2WaveMs: number;
  readonly act2ActionMs: number;
  readonly act3BossMs: number;
}

/**
 * Total active gameplay before ending = 10 + 6 + 12 + 6 + 7 + 12 + 6 = 59s (~60-75s with ending),
 * right inside the 60-90 second stage prototype showcase target.
 */
export const DEFAULT_TIMINGS: ZombieVoteTimings = {
  act1WaveMs: 10_000,
  decisionWindowMs: 6_000,
  act2WaveMs: 12_000,
  act2ActionMs: 7_000,
  act3BossMs: 12_000,
};

export const ACT_1_OPTIONS: readonly DecisionOptionSummary[] = [
  { id: 'rooftop', labelTh: 'ขึ้นดาดฟ้า', icon: 'rooftop', tone: 'route' },
  { id: 'underground', labelTh: 'ลงอุโมงค์', icon: 'underground', tone: 'route' },
] as const;

export const ACT_2_OPTIONS: readonly DecisionOptionSummary[] = [
  { id: 'laser', labelTh: 'เลเซอร์กวาด', icon: 'laser', tone: 'help' },
  { id: 'shield', labelTh: 'โล่ฟื้นเลือด', icon: 'shield', tone: 'help' },
  { id: 'swarm', labelTh: 'เรียกฝูงเพิ่ม', icon: 'swarm', tone: 'sabotage' },
] as const;

export const ACT_3_OPTIONS: readonly DecisionOptionSummary[] = [
  { id: 'flare', labelTh: 'จุดพลุเรียก ฮ.', icon: 'flare', tone: 'finale' },
  { id: 'breach', labelTh: 'ระเบิดประตูฝ่าออก', icon: 'breach', tone: 'finale' },
] as const;

export const ENDING_METADATA: Readonly<
  Record<EndingId, { readonly titleTh: string; readonly subtitleEn: string }>
> = {
  'helicopter-rescue': {
    titleTh: 'รอดขึ้นเฮลิคอปเตอร์',
    subtitleEn: 'HELICOPTER RESCUE',
  },
  'breakout-survival': {
    titleTh: 'ฝ่าดงซอมบี้รอด',
    subtitleEn: 'BREAKOUT SURVIVAL',
  },
  overrun: {
    titleTh: 'โดนรุม',
    subtitleEn: 'OVERRUN',
  },
};

export type ZombieKind = 'walker' | 'leaper' | 'crawler' | 'boss';

export interface ZombieEntity {
  readonly id: number;
  readonly kind: ZombieKind;
  /** Normalized stage coordinates: x in [0, 1], y in [0, 1] */
  x: number;
  y: number;
  speed: number;
  hp: number;
  maxHp: number;
  radius: number;
  phaseOffset: number;
  hitFlashMs: number;
  dyingMs: number;
  attackCooldownMs: number;
}

export interface SurvivorEntity {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  shieldMs: number;
  invulnMs: number;
  hitFlashMs: number;
  muzzleFlashMs: number;
  fireCooldownMs: number;
  targetX: number;
  targetY: number;
}

export type StageEventKind =
  | 'window-open'
  | 'vote-accepted'
  | 'countdown-tick'
  | 'route-switch'
  | 'laser'
  | 'shield'
  | 'swarm'
  | 'boss-enter'
  | 'ending-win'
  | 'ending-overrun'
  | 'replay';

export interface StageEffectsState {
  laserSweepProgress: number | null;
  shieldPulseMs: number;
  swarmAlertMs: number;
  endingProgress: number;
  screenShake: number;
  bannerTextTh: string | null;
  bannerTone: 'route' | 'help' | 'sabotage' | 'boss' | 'ending' | null;
  bannerMs: number;
}

export interface ZombieVoteGameState {
  readonly roomCode: string;
  readonly roundNumber: number;
  readonly phase: GamePhase;
  readonly act: ActNumber;
  readonly route: StoryRoute | null;
  readonly act2Action: Act2ChoiceId | null;
  readonly act3Choice: Act3ChoiceId | null;
  readonly ending: EndingId | null;
  readonly phaseElapsedMs: number;
  readonly totalElapsedMs: number;
  readonly survivor: SurvivorEntity;
  readonly zombies: readonly ZombieEntity[];
  readonly activeWindow: DecisionWindowSnapshot | null;
  readonly lastResolvedWindow: ResolvedWindowSummary | null;
  readonly connectedVoterCount: number;
  readonly effects: StageEffectsState;
}

export interface ZombieVoteHostControllerOptions {
  readonly roomCode: string;
  readonly transport: RoomTransport;
  readonly timings?: Partial<ZombieVoteTimings>;
  readonly now?: () => number;
}

export interface ZombieVoteHostController {
  readonly roomCode: string;
  readonly channel: HostRoomChannel;
  getStatus(): RoomConnectionStatus;
  getState(): ZombieVoteGameState;
  getSnapshot(): RoomStateSnapshot;
  start(): void;
  step(deltaMs: number): void;
  updatePlayer(position: {x: number; y: number}): void;
  hitZombie(id: number): void;
  simulateVote(choiceId: ChoiceId): boolean;
  replay(): void;
  subscribe(listener: () => void): Unsubscribe;
  onEvent(listener: (event: StageEventKind) => void): Unsubscribe;
  destroy(): Promise<void>;
}

export const STAGE_FLOOR_MIN_Y = 0.76;
export const STAGE_FLOOR_MAX_Y = 0.88;

const SURVIVOR_MAX_HP = 100;
const SURVIVOR_X = 0.22;
const SURVIVOR_Y = 0.82;
const FLARE_CRITICAL_HP_THRESHOLD = 30;

function clampFloorY(value: number): number {
  return Math.max(STAGE_FLOOR_MIN_Y, Math.min(STAGE_FLOOR_MAX_Y, value));
}

interface ActiveWindowInternal {
  readonly windowId: string;
  readonly windowIndex: number;
  readonly act: ActNumber;
  readonly titleTh: string;
  readonly options: readonly DecisionOptionSummary[];
  readonly durationMs: number;
  remainingMs: number;
  readonly counts: Record<string, number>;
  readonly voterChoices: Map<string, ChoiceId>;
  lastCountdownSecond: number;
}

export function createZombieVoteHostController(
  options: ZombieVoteHostControllerOptions
): ZombieVoteHostController {
  const roomCode = normalizeRoomCode(options.roomCode);
  const timings: ZombieVoteTimings = {
    ...DEFAULT_TIMINGS,
    ...options.timings,
  };
  const now = options.now ?? (() => Date.now());
  const channel = options.transport.openHostRoom(roomCode);

  const listeners = new Set<() => void>();
  const eventListeners = new Set<(event: StageEventKind) => void>();
  const connectedVoterIds = new Set<string>();

  let roundNumber = 1;
  let phase: GamePhase = 'ready';
  let act: ActNumber = 1;
  let route: StoryRoute | null = null;
  let act2Action: Act2ChoiceId | null = null;
  let act3Choice: Act3ChoiceId | null = null;
  let ending: EndingId | null = null;
  let phaseElapsedMs = 0;
  let totalElapsedMs = 0;
  let nextZombieId = 1;
  let spawnTimerMs = 0;
  let simulatedVoteCounter = 0;

  let survivor: SurvivorEntity = createFreshSurvivor();
  let zombies: ZombieEntity[] = [];
  let activeWindow: ActiveWindowInternal | null = null;
  let lastResolvedWindow: ResolvedWindowSummary | null = null;
  let effects: StageEffectsState = createFreshEffects();

  function createFreshSurvivor(): SurvivorEntity {
    return {
      x: SURVIVOR_X,
      y: SURVIVOR_Y,
      hp: SURVIVOR_MAX_HP,
      maxHp: SURVIVOR_MAX_HP,
      shieldMs: 0,
      invulnMs: 0,
      hitFlashMs: 0,
      muzzleFlashMs: 0,
      fireCooldownMs: 0,
      targetX: 0.72,
      targetY: SURVIVOR_Y,
    };
  }

  function createFreshEffects(): StageEffectsState {
    return {
      laserSweepProgress: null,
      shieldPulseMs: 0,
      swarmAlertMs: 0,
      endingProgress: 0,
      screenShake: 0,
      bannerTextTh: null,
      bannerTone: null,
      bannerMs: 0,
    };
  }

  function emitEvent(kind: StageEventKind): void {
    for (const listener of eventListeners) {
      listener(kind);
    }
  }

  function notify(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  function spawnZombie(kind: ZombieKind, indexHint: number, startX?: number): ZombieEntity {
    const id = nextZombieId++;
    const laneOffset = ((indexHint * 37) % 100) / 100;
    const y = STAGE_FLOOR_MIN_Y + laneOffset * (STAGE_FLOOR_MAX_Y - STAGE_FLOOR_MIN_Y);
    const baseSpeed =
      kind === 'leaper'
        ? 0.145
        : kind === 'crawler'
          ? 0.088
          : kind === 'boss'
            ? 0.055
            : 0.105;
    const maxHp =
      kind === 'boss'
        ? 280
        : kind === 'crawler'
          ? 92
          : kind === 'leaper'
            ? 52
            : 64;

    return {
      id,
      kind,
      x: startX ?? (kind === 'boss' ? 0.9 : indexHint % 2 === 0 ? 0.04 : 0.96),
      y: kind === 'boss' ? 0.83 : y,
      speed: baseSpeed,
      hp: maxHp,
      maxHp,
      radius: kind === 'boss' ? 0.075 : kind === 'crawler' ? 0.038 : 0.032,
      phaseOffset: id * 1.13,
      hitFlashMs: 0,
      dyingMs: 0,
      attackCooldownMs: 0,
    };
  }

  function seedWave(kind: ZombieKind, count: number, startXBase?: number): void {
    for (let i = 0; i < count; i += 1) {
      const startX =
        startXBase !== undefined ? startXBase + (i % 4) * 0.06 : undefined;
      zombies.push(spawnZombie(kind, zombies.length, startX));
    }
  }

  function openDecisionWindow(
    windowIndex: 1 | 2 | 3,
    targetAct: ActNumber,
    titleTh: string,
    opts: readonly DecisionOptionSummary[]
  ): void {
    const counts: Record<string, number> = {};
    for (const opt of opts) {
      counts[opt.id] = 0;
    }
    activeWindow = {
      windowId: `r${roundNumber}-w${windowIndex}`,
      windowIndex,
      act: targetAct,
      titleTh,
      options: opts,
      durationMs: timings.decisionWindowMs,
      remainingMs: timings.decisionWindowMs,
      counts,
      voterChoices: new Map(),
      lastCountdownSecond: Math.ceil(timings.decisionWindowMs / 1000),
    };
    emitEvent('window-open');
    channel.publishState(buildSnapshot(), { immediate: true });
  }

  function resolveActiveWindow(): {
    readonly winner: DecisionOptionSummary;
    readonly summary: ResolvedWindowSummary;
  } {
    const win = activeWindow!;
    let maxVotes = -1;
    let totalVotes = 0;
    for (const opt of win.options) {
      const c = win.counts[opt.id] ?? 0;
      totalVotes += c;
      if (c > maxVotes) {
        maxVotes = c;
      }
    }

    const tied = win.options.filter((opt) => (win.counts[opt.id] ?? 0) === maxVotes);
    let resolution: WindowResolutionKind;
    let winner: DecisionOptionSummary;

    if (totalVotes === 0) {
      resolution = 'zero-vote-auto';
      winner = win.options[(roundNumber - 1) % win.options.length];
    } else if (tied.length > 1) {
      resolution = 'tie-auto';
      winner = tied[(roundNumber - 1) % tied.length];
    } else {
      resolution = 'majority';
      winner = tied[0];
    }

    const summary: ResolvedWindowSummary = {
      windowId: win.windowId,
      winnerId: winner.id,
      winnerLabelTh: winner.labelTh,
      resolution,
      totalVotes,
    };

    activeWindow = null;
    lastResolvedWindow = summary;
    return { winner, summary };
  }

  function buildActiveWindowSnapshot(): DecisionWindowSnapshot | null {
    if (!activeWindow) return null;
    const countsCopy: Record<string, number> = { ...activeWindow.counts };
    let totalVotes = 0;
    for (const value of Object.values(countsCopy)) {
      totalVotes += value;
    }
    return {
      windowId: activeWindow.windowId,
      act: activeWindow.act,
      titleTh: activeWindow.titleTh,
      options: activeWindow.options,
      durationMs: activeWindow.durationMs,
      remainingMs: Math.max(0, Math.round(activeWindow.remainingMs)),
      counts: countsCopy,
      totalVotes,
    };
  }

  function buildSnapshot(): RoomStateSnapshot {
    const boss = zombies.find((z) => z.kind === 'boss' && z.dyingMs === 0) ?? null;
    return {
      roomCode,
      roundNumber,
      phase,
      act,
      route,
      act2Action,
      act3Choice,
      ending,
      survivorHp: Math.round(survivor.hp),
      maxHp: survivor.maxHp,
      bossHp: boss ? Math.max(0, Math.round(boss.hp)) : null,
      bossMaxHp: boss ? boss.maxHp : null,
      activeWindow: buildActiveWindowSnapshot(),
      lastResolvedWindow,
      connectedVoterCount: connectedVoterIds.size,
      updatedAtMs: now(),
    };
  }

  function buildGameState(): ZombieVoteGameState {
    return {
      roomCode,
      roundNumber,
      phase,
      act,
      route,
      act2Action,
      act3Choice,
      ending,
      phaseElapsedMs,
      totalElapsedMs,
      survivor: { ...survivor },
      zombies: zombies.map((z) => ({ ...z })),
      activeWindow: buildActiveWindowSnapshot(),
      lastResolvedWindow,
      connectedVoterCount: connectedVoterIds.size,
      effects: { ...effects },
    };
  }

  function recordVote(voterId: string, windowId: string, choiceId: ChoiceId): boolean {
    if (!activeWindow || activeWindow.windowId !== windowId) {
      return false;
    }
    if (activeWindow.voterChoices.has(voterId)) {
      return false;
    }
    if (!(choiceId in activeWindow.counts)) {
      return false;
    }

    activeWindow.voterChoices.set(voterId, choiceId);
    activeWindow.counts[choiceId] += 1;
    emitEvent('vote-accepted');
    channel.publishState(buildSnapshot());
    notify();
    return true;
  }

  function stepEntities(dtSec: number, dtMs: number): void {
    const isDecisionSlowMo =
      phase === 'decision-1' || phase === 'decision-2' || phase === 'decision-3';
    const motionScale = isDecisionSlowMo ? 0.2 : 1;

    survivor.hitFlashMs = Math.max(0, survivor.hitFlashMs - dtMs);
    survivor.muzzleFlashMs = Math.max(0, survivor.muzzleFlashMs - dtMs);
    survivor.shieldMs = Math.max(0, survivor.shieldMs - dtMs);
    survivor.invulnMs = Math.max(0, survivor.invulnMs - dtMs);
    survivor.fireCooldownMs = Math.max(0, survivor.fireCooldownMs - dtMs * motionScale);

    effects.bannerMs = Math.max(0, effects.bannerMs - dtMs);
    if (effects.bannerMs === 0) {
      effects.bannerTextTh = null;
      effects.bannerTone = null;
    }
    effects.screenShake = Math.max(0, effects.screenShake - dtSec * 3.5);
    effects.shieldPulseMs = Math.max(0, effects.shieldPulseMs - dtMs);
    effects.swarmAlertMs = Math.max(0, effects.swarmAlertMs - dtMs);

    for (const z of zombies) {
      z.hitFlashMs = Math.max(0, z.hitFlashMs - dtMs);
      if (z.dyingMs > 0) {
        z.dyingMs = Math.max(0, z.dyingMs - dtMs);
        continue;
      }
      z.attackCooldownMs = Math.max(0, z.attackCooldownMs - dtMs * motionScale);
      const targetFloorY = clampFloorY(survivor.y);
      const dx = survivor.x - z.x;
      const dy = targetFloorY - z.y;
      const distance = Math.hypot(dx, dy);
      const stopDistance = 0.08 + z.radius;
      if (distance > stopDistance) {
        const movement = Math.min(distance - stopDistance, z.speed * dtSec * motionScale);
        z.x += (dx / distance) * movement;
        z.y = clampFloorY(z.y + (dy / distance) * movement);
      } else if (
        z.attackCooldownMs <= 0 &&
        phase !== 'ending' &&
        !isDecisionSlowMo
      ) {
        const isSwarm = phase === 'act-2-action' && act2Action === 'swarm';
        z.attackCooldownMs = isSwarm ? 950 : z.kind === 'boss' ? 1_650 : 1_600;
        if (survivor.shieldMs <= 0 && survivor.invulnMs <= 0) {
          const dmg = isSwarm
            ? 8
            : z.kind === 'boss'
              ? 6
              : z.kind === 'crawler'
                ? 5
                : 4;
          survivor.hp = Math.max(0, survivor.hp - dmg);
          survivor.invulnMs = isSwarm ? 650 : 1_550;
          survivor.hitFlashMs = 220;
          effects.screenShake = Math.min(1, effects.screenShake + 0.35);
        }
      }
    }

    zombies = zombies.filter((z) => z.hp > 0 || z.dyingMs > 0);
  }

  function enterAct1(): void {
    phase = 'act-1-wave';
    act = 1;
    route = null;
    act2Action = null;
    act3Choice = null;
    ending = null;
    phaseElapsedMs = 0;
    spawnTimerMs = 0;
    survivor = createFreshSurvivor();
    zombies = [];
    activeWindow = null;
    lastResolvedWindow = null;
    effects = createFreshEffects();
    effects.bannerTextTh = 'องก์ 1 · โถงโรงละคร';
    effects.bannerTone = 'route';
    effects.bannerMs = 2_400;

    seedWave('walker', 4);
    channel.publishState(buildSnapshot(), { immediate: true });
    notify();
  }

  function enterAct2(chosenRoute: StoryRoute): void {
    route = chosenRoute;
    act = 2;
    phase = 'act-2-wave';
    phaseElapsedMs = 0;
    spawnTimerMs = 0;
    zombies = [];

    const kind: ZombieKind = chosenRoute === 'rooftop' ? 'leaper' : 'crawler';
    seedWave(kind, chosenRoute === 'rooftop' ? 5 : 4);

    effects.bannerTextTh =
      chosenRoute === 'rooftop' ? 'องก์ 2 · ดาดฟ้าพายุฝน' : 'องก์ 2 · อุโมงค์ใต้ดิน';
    effects.bannerTone = 'route';
    effects.bannerMs = 2_600;
    emitEvent('route-switch');
    channel.publishState(buildSnapshot(), { immediate: true });
  }

  function applyAct2Action(action: Act2ChoiceId): void {
    act2Action = action;
    phase = 'act-2-action';
    phaseElapsedMs = 0;
    spawnTimerMs = 0;

    if (action === 'laser') {
      effects.laserSweepProgress = 0;
      effects.screenShake = 0.7;
      effects.bannerTextTh = 'เลเซอร์กวาดล้างฝูง';
      effects.bannerTone = 'help';
      effects.bannerMs = 2_400;
      emitEvent('laser');
    } else if (action === 'shield') {
      survivor.hp = Math.min(SURVIVOR_MAX_HP, survivor.hp + 35);
      survivor.shieldMs = timings.act2ActionMs;
      effects.shieldPulseMs = timings.act2ActionMs;
      // Push nearby zombies back with shield shockwave
      for (const z of zombies) {
        if (z.dyingMs === 0) {
          const dx = z.x - survivor.x;
          const dy = z.y - clampFloorY(survivor.y);
          const distance = Math.hypot(dx, dy) || 1;
          z.x = Math.max(0, Math.min(1, z.x + (dx / distance) * 0.24));
          z.y = clampFloorY(z.y + (dy / distance) * 0.06);
        }
      }
      effects.bannerTextTh = 'โล่พลังงานฟื้นเลือด';
      effects.bannerTone = 'help';
      effects.bannerMs = 2_400;
      emitEvent('shield');
    } else {
      // Sabotage: extra zombie surge + sudden ambush damage
      effects.swarmAlertMs = timings.act2ActionMs;
      effects.screenShake = 0.9;
      const surgeKind: ZombieKind = route === 'rooftop' ? 'leaper' : 'crawler';
      seedWave(surgeKind, 6, 0.44);
      survivor.hp = Math.max(0, survivor.hp - 18);
      survivor.hitFlashMs = 350;
      effects.bannerTextTh = 'สัญญาณเตือน · ฝูงซอมบี้บุกหนัก';
      effects.bannerTone = 'sabotage';
      effects.bannerMs = 2_600;
      emitEvent('swarm');
      if (survivor.hp <= 0) {
        enterEnding('breach');
        return;
      }
    }

    channel.publishState(buildSnapshot(), { immediate: true });
  }

  function enterAct3Boss(): void {
    act = 3;
    phase = 'act-3-boss';
    phaseElapsedMs = 0;
    spawnTimerMs = 0;
    effects.laserSweepProgress = null;
    effects.swarmAlertMs = 0;
    zombies = [
      spawnZombie('boss', 0, 0.88),
      spawnZombie(route === 'rooftop' ? 'leaper' : 'crawler', 1, 0.96),
      spawnZombie('walker', 2, 1.02),
    ];
    effects.screenShake = 0.65;
    effects.bannerTextTh = 'องก์ 3 · บอสหน้าทางออก';
    effects.bannerTone = 'boss';
    effects.bannerMs = 2_800;
    emitEvent('boss-enter');
    channel.publishState(buildSnapshot(), { immediate: true });
  }

  function enterEnding(choice: Act3ChoiceId): void {
    act3Choice = choice;
    activeWindow = null;
    phase = 'ending';
    phaseElapsedMs = 0;
    effects.endingProgress = 0;

    if (
      survivor.hp <= 0 ||
      (choice === 'flare' && survivor.hp <= FLARE_CRITICAL_HP_THRESHOLD)
    ) {
      ending = 'overrun';
      survivor.hp = 0;
      effects.screenShake = 1;
      effects.bannerTextTh = ENDING_METADATA.overrun.titleTh;
      effects.bannerTone = 'sabotage';
      effects.bannerMs = 4_000;
      emitEvent('ending-overrun');
    } else if (choice === 'flare') {
      ending = 'helicopter-rescue';
      effects.bannerTextTh = ENDING_METADATA['helicopter-rescue'].titleTh;
      effects.bannerTone = 'ending';
      effects.bannerMs = 4_000;
      emitEvent('ending-win');
    } else {
      ending = 'breakout-survival';
      effects.screenShake = 0.9;
      for (const z of zombies) {
        if (z.dyingMs === 0) {
          z.hp = 0;
          z.dyingMs = 550;
          z.hitFlashMs = 550;
        }
      }
      effects.bannerTextTh = ENDING_METADATA['breakout-survival'].titleTh;
      effects.bannerTone = 'ending';
      effects.bannerMs = 4_000;
      emitEvent('ending-win');
    }

    channel.publishState(buildSnapshot(), { immediate: true });
  }

  const unsubVote = channel.onVote((vote) => {
    recordVote(vote.voterId, vote.windowId, vote.choiceId);
  });

  const unsubJoin = channel.onVoterJoin((event) => {
    connectedVoterIds.add(event.voterId);
    channel.publishState(buildSnapshot(), { immediate: true });
    notify();
  });

  return {
    roomCode,
    channel,

    getStatus: () => channel.getStatus(),
    getState: () => buildGameState(),
    getSnapshot: () => buildSnapshot(),

    start() {
      enterAct1();
    },

    step(rawDeltaMs: number) {
      if (phase === 'ready') return;
      const dtMs = Math.max(0, Math.min(rawDeltaMs, 500));
      if (dtMs === 0) return;

      const dtSec = dtMs / 1000;
      totalElapsedMs += dtMs;
      phaseElapsedMs += dtMs;

      stepEntities(dtSec, dtMs);
      if (survivor.hp <= 0 && phase !== 'ending') enterEnding('breach');

      if (phase === 'act-1-wave') {
        spawnTimerMs += dtMs;
        if (spawnTimerMs >= 2_600 && zombies.length < 7) {
          spawnTimerMs = 0;
          zombies.push(spawnZombie('walker', zombies.length));
        }
        if (phaseElapsedMs >= timings.act1WaveMs) {
          phase = 'decision-1';
          phaseElapsedMs = 0;
          openDecisionWindow(1, 1, 'เลือกเส้นทางหนี', ACT_1_OPTIONS);
        }
      } else if (phase === 'decision-1' && activeWindow) {
        activeWindow.remainingMs = Math.max(0, activeWindow.remainingMs - dtMs);
        const sec = Math.ceil(activeWindow.remainingMs / 1000);
        if (sec > 0 && sec <= 3 && sec < activeWindow.lastCountdownSecond) {
          activeWindow.lastCountdownSecond = sec;
          emitEvent('countdown-tick');
        }
        if (activeWindow.remainingMs <= 0) {
          const { winner } = resolveActiveWindow();
          enterAct2(winner.id as StoryRoute);
        } else {
          channel.publishState(buildSnapshot());
        }
      } else if (phase === 'act-2-wave') {
        spawnTimerMs += dtMs;
        const kind: ZombieKind = route === 'rooftop' ? 'leaper' : 'crawler';
        if (spawnTimerMs >= 2_200 && zombies.length < 8) {
          spawnTimerMs = 0;
          zombies.push(spawnZombie(kind, zombies.length));
        }
        if (phaseElapsedMs >= timings.act2WaveMs) {
          phase = 'decision-2';
          phaseElapsedMs = 0;
          openDecisionWindow(2, 2, 'ช่วยหรือป่วน', ACT_2_OPTIONS);
        } else {
          channel.publishState(buildSnapshot());
        }
      } else if (phase === 'decision-2' && activeWindow) {
        activeWindow.remainingMs = Math.max(0, activeWindow.remainingMs - dtMs);
        const sec = Math.ceil(activeWindow.remainingMs / 1000);
        if (sec > 0 && sec <= 3 && sec < activeWindow.lastCountdownSecond) {
          activeWindow.lastCountdownSecond = sec;
          emitEvent('countdown-tick');
        }
        if (activeWindow.remainingMs <= 0) {
          const { winner } = resolveActiveWindow();
          applyAct2Action(winner.id as Act2ChoiceId);
        } else {
          channel.publishState(buildSnapshot());
        }
      } else if (phase === 'act-2-action') {
        if (act2Action === 'laser' && effects.laserSweepProgress !== null) {
          effects.laserSweepProgress = Math.min(
            1,
            effects.laserSweepProgress + dtMs / 1_400
          );
          const sweepX = 0.18 + effects.laserSweepProgress * 0.9;
          for (const z of zombies) {
            if (z.dyingMs === 0 && z.x <= sweepX) {
              z.hp = 0;
              z.dyingMs = 360;
              z.hitFlashMs = 360;
            }
          }
          if (effects.laserSweepProgress >= 1) {
            effects.laserSweepProgress = null;
          }
        } else if (act2Action === 'swarm') {
          spawnTimerMs += dtMs;
          if (spawnTimerMs >= 1_400 && zombies.length < 12) {
            spawnTimerMs = 0;
            const kind: ZombieKind = route === 'rooftop' ? 'leaper' : 'crawler';
            zombies.push(spawnZombie(kind, zombies.length, 0.58));
          }
        }
        if (phaseElapsedMs >= timings.act2ActionMs) {
          enterAct3Boss();
        } else {
          channel.publishState(buildSnapshot());
        }
      } else if (phase === 'act-3-boss') {
        spawnTimerMs += dtMs;
        if (spawnTimerMs >= 3_200 && zombies.length < 5) {
          spawnTimerMs = 0;
          const minionKind: ZombieKind = route === 'rooftop' ? 'leaper' : 'crawler';
          zombies.push(spawnZombie(minionKind, zombies.length, 0.95));
        }
        if (phaseElapsedMs >= timings.act3BossMs) {
          phase = 'decision-3';
          phaseElapsedMs = 0;
          openDecisionWindow(3, 3, 'ทางออกสุดท้าย', ACT_3_OPTIONS);
        } else {
          channel.publishState(buildSnapshot());
        }
      } else if (phase === 'decision-3' && activeWindow) {
        activeWindow.remainingMs = Math.max(0, activeWindow.remainingMs - dtMs);
        const sec = Math.ceil(activeWindow.remainingMs / 1000);
        if (sec > 0 && sec <= 3 && sec < activeWindow.lastCountdownSecond) {
          activeWindow.lastCountdownSecond = sec;
          emitEvent('countdown-tick');
        }
        if (activeWindow.remainingMs <= 0) {
          const { winner } = resolveActiveWindow();
          enterEnding(winner.id as Act3ChoiceId);
        } else {
          channel.publishState(buildSnapshot());
        }
      } else if (phase === 'ending') {
        effects.endingProgress = Math.min(1, effects.endingProgress + dtMs / 3_500);
        if (ending === 'breakout-survival') {
          survivor.x = Math.min(0.84, survivor.x + dtSec * 0.22);
        } else if (ending === 'helicopter-rescue' && effects.endingProgress > 0.45) {
          survivor.y = Math.max(0.24, survivor.y - dtSec * 0.18);
        }
      }

      notify();
    },

    updatePlayer(position) {
      if (Number.isFinite(position.x) && Number.isFinite(position.y)) {
        survivor.x = Math.max(0, Math.min(1, position.x));
        survivor.y = Math.max(0, Math.min(1, position.y));
      }
    },

    hitZombie(id) {
      if (phase === 'ready' || phase === 'ending') return;
      const zombie = zombies.find(z => z.id === id && z.dyingMs === 0);
      if (!zombie) return;
      zombie.hp = Math.max(0, zombie.hp - (zombie.kind === 'boss' ? 28 : 32));
      zombie.hitFlashMs = 140;
      if (zombie.hp === 0) zombie.dyingMs = 420;
      notify();
    },

    simulateVote(choiceId: ChoiceId): boolean {
      if (!activeWindow) return false;
      simulatedVoteCounter += 1;
      return recordVote(`sim-${roundNumber}-${simulatedVoteCounter}`, activeWindow.windowId, choiceId);
    },

    replay() {
      roundNumber += 1;
      emitEvent('replay');
      enterAct1();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    onEvent(listener) {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },

    async destroy() {
      unsubVote();
      unsubJoin();
      listeners.clear();
      eventListeners.clear();
      await channel.disconnect();
    },
  };
}
