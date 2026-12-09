import { describe, expect, it } from 'vitest';
import { assertNoEmojis } from '@/lib/emoji';
import {
  ACT_1_OPTIONS,
  ACT_2_OPTIONS,
  ACT_3_OPTIONS,
  createZombieVoteHostController,
  DEFAULT_TIMINGS,
  ENDING_METADATA,
  STAGE_FLOOR_MAX_Y,
  STAGE_FLOOR_MIN_Y,
  type ZombieVoteHostController,
} from './engine';
import {
  createInMemoryRoomTransport,
  type RoomStateSnapshot,
  type VoterRoomChannel,
} from './room-transport';

function advance(controller: ZombieVoteHostController, totalMs: number, stepMs = 200): void {
  let remaining = totalMs;
  while (remaining > 0) {
    const dt = Math.min(stepMs, remaining);
    controller.step(dt);
    remaining -= dt;
  }
}

describe('Zombie Vote Engine — Room Transport Seam', () => {
  it('only damages zombies on a tracked hit and allows the survivor to lose', async () => {
    const host = createZombieVoteHostController({ roomCode: 'TEST', transport: createInMemoryRoomTransport({ useBroadcastChannel: false }), timings: { act1WaveMs: 120000 } });
    host.start();
    expect(host.getState().zombies.some(z => z.x < 0.2)).toBe(true);
    expect(host.getState().zombies.some(z => z.x > 0.8)).toBe(true);
    const zombie = host.getState().zombies[0];
    const before = zombie.hp;
    host.updatePlayer({ x: 0.5, y: 0.5 });
    advance(host, 1000);
    expect(host.getState().zombies.find(z => z.id === zombie.id)?.hp).toBe(before);
    host.hitZombie(zombie.id);
    expect(host.getState().zombies.find(z => z.id === zombie.id)?.hp).toBeLessThan(before);
    advance(host, 100000);
    expect(host.getState().ending).toBe('overrun');
    expect(host.getState().survivor.hp).toBe(0);
    await host.destroy();
  });
  it('progresses Act 1 Theater Hall into a 6s Decision Window 1, deduplicates votes per Voter, and branches to Rooftop', async () => {
    let nowMs = 1_000;
    const transport = createInMemoryRoomTransport({
      useBroadcastChannel: false,
      now: () => nowMs,
    });
    const host = createZombieVoteHostController({
      roomCode: 'Z7KQ',
      transport,
      now: () => nowMs,
    });

    const voterA = transport.joinVoterRoom('Z7KQ', 'voter-a');
    const voterB = transport.joinVoterRoom('Z7KQ', 'voter-b');
    const voterC = transport.joinVoterRoom('Z7KQ', 'voter-c');
    let latestForA: RoomStateSnapshot | null = null;
    voterA.onState((snap) => {
      latestForA = snap;
    });

    voterA.announceJoin();
    voterB.announceJoin();
    voterC.announceJoin();

    host.start();
    expect(host.getState().phase).toBe('act-1-wave');
    expect(host.getState().act).toBe(1);
    expect(host.getState().zombies.length).toBeGreaterThan(0);

    // Advance through Act 1 Theater Hall wave into Decision Window 1
    nowMs += DEFAULT_TIMINGS.act1WaveMs;
    advance(host, DEFAULT_TIMINGS.act1WaveMs);

    const win1 = host.getSnapshot().activeWindow;
    expect(host.getState().phase).toBe('decision-1');
    expect(win1).not.toBeNull();
    expect(win1?.durationMs).toBe(6_000);
    expect(win1?.options.map((o) => ({ id: o.id, labelTh: o.labelTh }))).toEqual([
      { id: 'rooftop', labelTh: 'ขึ้นดาดฟ้า' },
      { id: 'underground', labelTh: 'ลงอุโมงค์' },
    ]);

    // Voter A votes rooftop, then tries to vote twice (same and opposite choice) -> ignored!
    const windowId = win1!.windowId;
    voterA.castVote(windowId, 'rooftop');
    voterA.castVote(windowId, 'rooftop');
    voterA.castVote(windowId, 'underground');
    voterB.castVote(windowId, 'rooftop');
    voterC.castVote(windowId, 'underground');

    const tally = host.getSnapshot().activeWindow!;
    expect(tally.counts).toEqual({ rooftop: 2, underground: 1 });
    expect(tally.totalVotes).toBe(3);

    // Advance past 250 ms throttle so Voter A sees live tally sync
    nowMs += 300;
    advance(host, 300);
    expect(latestForA!.activeWindow?.counts).toEqual({ rooftop: 2, underground: 1 });

    // Expire Decision Window 1 -> enters Act 2 Rooftop with agile leaper threat
    nowMs += 6_000;
    advance(host, 6_000);

    expect(host.getState().phase).toBe('act-2-wave');
    expect(host.getState().act).toBe(2);
    expect(host.getState().route).toBe('rooftop');
    expect(host.getSnapshot().lastResolvedWindow).toMatchObject({
      winnerId: 'rooftop',
      winnerLabelTh: 'ขึ้นดาดฟ้า',
      resolution: 'majority',
      totalVotes: 3,
    });
    expect(host.getState().zombies.some((z) => z.kind === 'leaper')).toBe(true);

    await voterA.disconnect();
    await voterB.disconnect();
    await voterC.disconnect();
    await host.destroy();
  });

  it('branches Act 1 to Underground when ลงอุโมงค์ wins, transforming Act 2 route and heavy crawler threat', async () => {
    let nowMs = 2_000;
    const transport = createInMemoryRoomTransport({
      useBroadcastChannel: false,
      now: () => nowMs,
    });
    const host = createZombieVoteHostController({
      roomCode: 'TUNL',
      transport,
      now: () => nowMs,
    });

    const voter: VoterRoomChannel = transport.joinVoterRoom('TUNL', 'voter-1');
    voter.announceJoin();
    host.start();

    nowMs += DEFAULT_TIMINGS.act1WaveMs;
    advance(host, DEFAULT_TIMINGS.act1WaveMs);

    const windowId = host.getSnapshot().activeWindow!.windowId;
    voter.castVote(windowId, 'underground');

    nowMs += DEFAULT_TIMINGS.decisionWindowMs;
    advance(host, DEFAULT_TIMINGS.decisionWindowMs);

    expect(host.getState().phase).toBe('act-2-wave');
    expect(host.getState().route).toBe('underground');
    expect(host.getState().zombies.some((z) => z.kind === 'crawler')).toBe(true);

    await voter.disconnect();
    await host.destroy();
  });

  it('triggers Act 2 Decision Window 2 with laser sweep, shield heal, and sabotage swarm outcomes', async () => {
    async function runAct2Choice(choiceId: 'laser' | 'shield' | 'swarm') {
      let nowMs = 5_000;
      const transport = createInMemoryRoomTransport({
        useBroadcastChannel: false,
        now: () => nowMs,
      });
      const host = createZombieVoteHostController({
        roomCode: 'ACT2',
        transport,
        now: () => nowMs,
      });
      const voter = transport.joinVoterRoom('ACT2', 'voter-act2');
      voter.announceJoin();
      host.start();

      // Act 1 -> Decision 1 -> Rooftop
      nowMs += DEFAULT_TIMINGS.act1WaveMs;
      advance(host, DEFAULT_TIMINGS.act1WaveMs);
      voter.castVote(host.getSnapshot().activeWindow!.windowId, 'rooftop');
      nowMs += DEFAULT_TIMINGS.decisionWindowMs;
      advance(host, DEFAULT_TIMINGS.decisionWindowMs);

      // Act 2 Wave -> Decision 2
      nowMs += DEFAULT_TIMINGS.act2WaveMs;
      advance(host, DEFAULT_TIMINGS.act2WaveMs);

      const win2 = host.getSnapshot().activeWindow!;
      expect(host.getState().phase).toBe('decision-2');
      expect(win2.options.map((o) => ({ id: o.id, labelTh: o.labelTh }))).toEqual([
        { id: 'laser', labelTh: 'เลเซอร์กวาด' },
        { id: 'shield', labelTh: 'โล่ฟื้นเลือด' },
        { id: 'swarm', labelTh: 'เรียกฝูงเพิ่ม' },
      ]);

      const hpBefore = host.getState().survivor.hp;
      const zombiesBefore = host.getState().zombies.filter((z) => z.dyingMs === 0).length;

      voter.castVote(win2.windowId, choiceId);
      nowMs += DEFAULT_TIMINGS.decisionWindowMs;
      advance(host, DEFAULT_TIMINGS.decisionWindowMs);

      const stateAfterImmediate = host.getState();
      // Step mid-action beat to observe sustained action effects
      nowMs += 2_000;
      advance(host, 2_000);
      const stateMidAction = host.getState();

      await voter.disconnect();
      await host.destroy();
      return { hpBefore, zombiesBefore, stateAfterImmediate, stateMidAction };
    }

    // 1) Laser sweeps across the stage and wipes active zombies
    const laserRun = await runAct2Choice('laser');
    expect(laserRun.stateAfterImmediate.phase).toBe('act-2-action');
    expect(laserRun.stateAfterImmediate.act2Action).toBe('laser');
    expect(laserRun.stateAfterImmediate.effects.laserSweepProgress).not.toBeNull();
    const liveAfterLaser = laserRun.stateMidAction.zombies.filter((z) => z.dyingMs === 0).length;
    expect(liveAfterLaser).toBe(0);

    // 2) Shield heals survivor HP and activates shield aura
    const shieldRun = await runAct2Choice('shield');
    expect(shieldRun.stateAfterImmediate.act2Action).toBe('shield');
    expect(shieldRun.stateAfterImmediate.survivor.hp).toBeGreaterThan(shieldRun.hpBefore);
    expect(shieldRun.stateAfterImmediate.survivor.shieldMs).toBeGreaterThan(0);

    // 3) Swarm sabotages survivor with extra zombies and heavy HP drop
    const swarmRun = await runAct2Choice('swarm');
    expect(swarmRun.stateAfterImmediate.act2Action).toBe('swarm');
    expect(swarmRun.stateAfterImmediate.effects.swarmAlertMs).toBeGreaterThan(0);
    const liveAfterSwarm = swarmRun.stateAfterImmediate.zombies.filter((z) => z.dyingMs === 0).length;
    expect(liveAfterSwarm).toBeGreaterThan(swarmRun.zombiesBefore);
    expect(swarmRun.stateMidAction.survivor.hp).toBeLessThan(swarmRun.hpBefore - 15);
  });

  it('runs Act 3 Boss encounter and resolves Decision Window 3 with HP into all 3 distinct endings', async () => {
    async function playFullRun(params: {
      act1: 'rooftop' | 'underground';
      act2: 'laser' | 'shield' | 'swarm';
      act3: 'flare' | 'breach';
    }) {
      let nowMs = 10_000;
      const transport = createInMemoryRoomTransport({
        useBroadcastChannel: false,
        now: () => nowMs,
      });
      const host = createZombieVoteHostController({
        roomCode: 'END3',
        transport,
        now: () => nowMs,
      });
      const voter = transport.joinVoterRoom('END3', 'voter-finale');
      voter.announceJoin();
      host.start();
      const fight = (duration: number) => {
        for (let elapsed = 0; elapsed < duration; elapsed += 200) {
          for (const zombie of host.getState().zombies) {
            if (zombie.kind !== 'boss') for (let i = 0; i < 4; i++) host.hitZombie(zombie.id);
          }
          host.step(Math.min(200, duration - elapsed));
        }
      };

      // Act 1 -> Decision 1
      nowMs += DEFAULT_TIMINGS.act1WaveMs;
      fight(DEFAULT_TIMINGS.act1WaveMs);
      voter.castVote(host.getSnapshot().activeWindow!.windowId, params.act1);
      nowMs += DEFAULT_TIMINGS.decisionWindowMs;
      advance(host, DEFAULT_TIMINGS.decisionWindowMs);

      // Act 2 -> Decision 2
      nowMs += DEFAULT_TIMINGS.act2WaveMs;
      fight(DEFAULT_TIMINGS.act2WaveMs);
      voter.castVote(host.getSnapshot().activeWindow!.windowId, params.act2);
      nowMs += DEFAULT_TIMINGS.decisionWindowMs;
      advance(host, DEFAULT_TIMINGS.decisionWindowMs);

      // Act 2 Action -> Act 3 Boss
      nowMs += DEFAULT_TIMINGS.act2ActionMs;
      if (params.act2 === 'swarm') advance(host, DEFAULT_TIMINGS.act2ActionMs);
      else fight(DEFAULT_TIMINGS.act2ActionMs);

      const bossPhaseState = host.getState();
      const bossSnapshot = host.getSnapshot();

      // Act 3 Boss -> Decision 3
      nowMs += DEFAULT_TIMINGS.act3BossMs;
      if (params.act2 === 'swarm') advance(host, DEFAULT_TIMINGS.act3BossMs);
      else fight(DEFAULT_TIMINGS.act3BossMs);

      if (host.getState().phase === 'ending') {
        const finalState = host.getState();
        await voter.disconnect();
        await host.destroy();
        return { bossPhaseState, bossSnapshot, finalState };
      }

      const win3 = host.getSnapshot().activeWindow!;
      expect(host.getState().phase).toBe('decision-3');
      expect(win3.options.map((o) => ({ id: o.id, labelTh: o.labelTh }))).toEqual([
        { id: 'flare', labelTh: 'จุดพลุเรียก ฮ.' },
        { id: 'breach', labelTh: 'ระเบิดประตูฝ่าออก' },
      ]);

      voter.castVote(win3.windowId, params.act3);
      nowMs += DEFAULT_TIMINGS.decisionWindowMs;
      advance(host, DEFAULT_TIMINGS.decisionWindowMs);

      const finalState = host.getState();
      await voter.disconnect();
      await host.destroy();
      return { bossPhaseState, bossSnapshot, finalState };
    }

    // Ending 1: Helicopter Rescue (healthy + flare)
    const heli = await playFullRun({ act1: 'rooftop', act2: 'shield', act3: 'flare' });
    expect(heli.bossPhaseState.phase).toBe('act-3-boss');
    expect(heli.bossPhaseState.act).toBe(3);
    expect(heli.bossSnapshot.bossHp).toBeGreaterThan(0);
    expect(heli.finalState.phase).toBe('ending');
    expect(heli.finalState.ending).toBe('helicopter-rescue');

    // Ending 2: Breakout Survival (healthy + breach)
    const breakout = await playFullRun({
      act1: 'underground',
      act2: 'laser',
      act3: 'breach',
    });
    expect(breakout.finalState.phase).toBe('ending');
    expect(breakout.finalState.ending).toBe('breakout-survival');

    // Ending 3: Overrun (sabotaged swarm + boss pressure leaves critical HP)
    const overrun = await playFullRun({
      act1: 'rooftop',
      act2: 'swarm',
      act3: 'flare',
    });
    expect(overrun.finalState.phase).toBe('ending');
    expect(overrun.finalState.ending).toBe('overrun');
    expect(overrun.finalState.survivor.hp).toBe(0);
  });

  it('deterministically auto-resolves tied and zero-vote Decision Windows without stalling and supports late joiners', async () => {
    let nowMs = 20_000;
    const transport = createInMemoryRoomTransport({
      useBroadcastChannel: false,
      now: () => nowMs,
    });
    const host = createZombieVoteHostController({
      roomCode: 'TIE1',
      transport,
      now: () => nowMs,
    });
    const voter1 = transport.joinVoterRoom('TIE1', 'v-1');
    const voter2 = transport.joinVoterRoom('TIE1', 'v-2');
    voter1.announceJoin();
    voter2.announceJoin();
    host.start();
    const advanceSafely = (duration: number) => {
      for (let elapsed = 0; elapsed < duration; elapsed += 200) {
        for (const zombie of host.getState().zombies) for (let i = 0; i < 10; i++) host.hitZombie(zombie.id);
        host.step(Math.min(200, duration - elapsed));
      }
    };

    // Window 1: 1-to-1 tie -> deterministic tie-auto resolution
    nowMs += DEFAULT_TIMINGS.act1WaveMs;
    advanceSafely(DEFAULT_TIMINGS.act1WaveMs);
    const w1Id = host.getSnapshot().activeWindow!.windowId;
    voter1.castVote(w1Id, 'rooftop');
    voter2.castVote(w1Id, 'underground');

    nowMs += DEFAULT_TIMINGS.decisionWindowMs;
    advance(host, DEFAULT_TIMINGS.decisionWindowMs);

    expect(host.getSnapshot().lastResolvedWindow).toMatchObject({
      windowId: w1Id,
      winnerId: 'rooftop',
      resolution: 'tie-auto',
      totalVotes: 2,
    });
    expect(host.getState().phase).toBe('act-2-wave');

    // Window 2: zero votes -> deterministic zero-vote-auto resolution (never stalls)
    nowMs += DEFAULT_TIMINGS.act2WaveMs;
    advanceSafely(DEFAULT_TIMINGS.act2WaveMs);
    expect(host.getState().phase).toBe('decision-2');

    // Late joiner arrives mid-Decision Window 2 and receives active window immediately
    const lateVoter = transport.joinVoterRoom('TIE1', 'v-late');
    let lateSnap: RoomStateSnapshot | null = null;
    lateVoter.onState((snap) => {
      lateSnap = snap;
    });
    lateVoter.announceJoin();
    expect(lateSnap).not.toBeNull();
    expect(lateSnap!.phase).toBe('decision-2');
    expect(lateSnap!.activeWindow?.titleTh).toBe('ช่วยหรือป่วน');

    // Let Window 2 expire with 0 votes
    nowMs += DEFAULT_TIMINGS.decisionWindowMs;
    advance(host, DEFAULT_TIMINGS.decisionWindowMs);

    expect(host.getSnapshot().lastResolvedWindow).toMatchObject({
      resolution: 'zero-vote-auto',
      totalVotes: 0,
      winnerId: 'laser',
    });
    expect(host.getState().phase).toBe('act-2-action');

    // Advance straight through Act 2 action + Act 3 boss + zero-vote Decision 3 -> reaches ending cleanly
    nowMs += DEFAULT_TIMINGS.act2ActionMs + DEFAULT_TIMINGS.act3BossMs + DEFAULT_TIMINGS.decisionWindowMs;
    advanceSafely(
      DEFAULT_TIMINGS.act2ActionMs + DEFAULT_TIMINGS.act3BossMs + DEFAULT_TIMINGS.decisionWindowMs
    );
    expect(host.getState().phase).toBe('ending');
    expect(host.getState().ending).toBe('helicopter-rescue');

    await voter1.disconnect();
    await voter2.disconnect();
    await lateVoter.disconnect();
    await host.destroy();
  });

  it('preserves the exact same Room code on replay, supports simulated votes, and resets voting windows for existing Voters', async () => {
    let nowMs = 30_000;
    const transport = createInMemoryRoomTransport({
      useBroadcastChannel: false,
      now: () => nowMs,
    });
    const host = createZombieVoteHostController({
      roomCode: 'KEEP',
      transport,
      now: () => nowMs,
    });
    const voter = transport.joinVoterRoom('KEEP', 'voter-persistent');
    let lastVoterSnap: RoomStateSnapshot | null = null;
    voter.onState((snap) => {
      lastVoterSnap = snap;
    });
    voter.announceJoin();
    host.start();

    // Round 1 Window 1: use simulated vote + real voter
    nowMs += DEFAULT_TIMINGS.act1WaveMs;
    advance(host, DEFAULT_TIMINGS.act1WaveMs);
    const round1Win1 = host.getSnapshot().activeWindow!.windowId;
    expect(host.simulateVote('underground')).toBe(true);
    expect(host.simulateVote('underground')).toBe(true);
    voter.castVote(round1Win1, 'rooftop');
    expect(host.getSnapshot().activeWindow?.counts).toEqual({
      rooftop: 1,
      underground: 2,
    });

    // Finish round 1 quickly through replay
    host.replay();

    expect(host.roomCode).toBe('KEEP');
    expect(host.getState().roomCode).toBe('KEEP');
    expect(host.getState().roundNumber).toBe(2);
    expect(host.getState().phase).toBe('act-1-wave');
    expect(host.getState().survivor.hp).toBe(100);
    expect(lastVoterSnap!.roomCode).toBe('KEEP');
    expect(lastVoterSnap!.roundNumber).toBe(2);

    // Same Voter can vote again in Round 2 Decision Window 1 without re-scanning
    nowMs += DEFAULT_TIMINGS.act1WaveMs;
    advance(host, DEFAULT_TIMINGS.act1WaveMs);
    const round2Win1 = host.getSnapshot().activeWindow!.windowId;
    expect(round2Win1).not.toBe(round1Win1);

    voter.castVote(round2Win1, 'underground');
    expect(host.getSnapshot().activeWindow?.counts).toEqual({
      rooftop: 0,
      underground: 1,
    });

    await voter.disconnect();
    await host.destroy();
  });

  it('treats swarm sabotage as lethal at low HP (never heals) and only triggers overrun when HP reaches zero', async () => {
    let nowMs = 30_000;
    const transport = createInMemoryRoomTransport({
      useBroadcastChannel: false,
      now: () => nowMs,
    });
    const host = createZombieVoteHostController({
      roomCode: 'HP01',
      transport,
      now: () => nowMs,
    });
    const voter = transport.joinVoterRoom('HP01', 'v-low');
    voter.announceJoin();
    host.start();

    // Let zombies chip HP down without fighting until survivor HP is low (< 18) before Decision 2
    nowMs += DEFAULT_TIMINGS.act1WaveMs;
    advance(host, DEFAULT_TIMINGS.act1WaveMs);
    voter.castVote(host.getSnapshot().activeWindow!.windowId, 'rooftop');
    nowMs += DEFAULT_TIMINGS.decisionWindowMs;
    advance(host, DEFAULT_TIMINGS.decisionWindowMs);

    // Wait through Act 2 until either HP hits 0 or Decision 2 opens with low HP
    nowMs += DEFAULT_TIMINGS.act2WaveMs;
    advance(host, DEFAULT_TIMINGS.act2WaveMs);
    if (host.getState().phase === 'decision-2') {
      const hpBeforeSwarm = host.getState().survivor.hp;
      voter.castVote(host.getSnapshot().activeWindow!.windowId, 'swarm');
      nowMs += DEFAULT_TIMINGS.decisionWindowMs;
      advance(host, DEFAULT_TIMINGS.decisionWindowMs);
      expect(host.getState().survivor.hp).toBeLessThanOrEqual(hpBeforeSwarm);
      if (hpBeforeSwarm <= 18) {
        expect(host.getState().survivor.hp).toBe(0);
        expect(host.getState().phase).toBe('ending');
        expect(host.getState().ending).toBe('overrun');
      }
    } else {
      expect(host.getState().phase).toBe('ending');
      expect(host.getState().ending).toBe('overrun');
      expect(host.getState().survivor.hp).toBe(0);
    }

    await voter.disconnect();
    await host.destroy();
  });

  it('keeps all spawned and moving zombies grounded within the eye-level 2D stage floor band', async () => {
    const transport = createInMemoryRoomTransport({ useBroadcastChannel: false });
    const host = createZombieVoteHostController({
      roomCode: 'FLR1',
      transport,
    });
    host.start();
    // Even if the player's pose hip is high up in the frame, zombies stay on the eye-level stage floor
    host.updatePlayer({ x: 0.5, y: 0.25 });
    advance(host, 2_000);
    const zombies = host.getState().zombies;
    expect(zombies.length).toBeGreaterThan(0);
    for (const z of zombies) {
      expect(z.y).toBeGreaterThanOrEqual(STAGE_FLOOR_MIN_Y);
      expect(z.y).toBeLessThanOrEqual(STAGE_FLOOR_MAX_Y);
    }
    await host.destroy();
  });

  it('uses zero emojis in all Decision Window option labels and ending titles', () => {
    const allLabels = [
      ...ACT_1_OPTIONS.map((o) => o.labelTh),
      ...ACT_2_OPTIONS.map((o) => o.labelTh),
      ...ACT_3_OPTIONS.map((o) => o.labelTh),
      ...Object.values(ENDING_METADATA).flatMap((m) => [m.titleTh, m.subtitleEn]),
    ];
    for (const label of allLabels) {
      assertNoEmojis(label, 'Zombie Vote engine metadata');
    }
  });
});
