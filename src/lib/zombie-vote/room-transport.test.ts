import { describe, expect, it, vi } from 'vitest';
import {
  createInMemoryRoomTransport,
  generateRoomCode,
  normalizeRoomCode,
  type RoomStateSnapshot,
} from './room-transport';

function makeSnapshot(
  roomCode: string,
  overrides: Partial<RoomStateSnapshot> = {}
): RoomStateSnapshot {
  return {
    roomCode,
    roundNumber: 1,
    phase: 'act-1-wave',
    act: 1,
    route: null,
    act2Action: null,
    act3Choice: null,
    ending: null,
    survivorHp: 100,
    maxHp: 100,
    bossHp: null,
    bossMaxHp: null,
    activeWindow: null,
    lastResolvedWindow: null,
    connectedVoterCount: 0,
    updatedAtMs: 1_000,
    ...overrides,
  };
}

describe('RoomTransport seam — In-Memory / Demo Adapter', () => {
  it('generates readable 4-char room codes without ambiguous characters and normalizes input', () => {
    const code = generateRoomCode(() => 0);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(normalizeRoomCode(' ab-3z ')).toBe('AB3Z');
  });

  it('routes Voter joins and votes to the Host Screen and delivers Host snapshots back to Voters in the same Room', async () => {
    let nowMs = 1_000;
    const transport = createInMemoryRoomTransport({
      useBroadcastChannel: false,
      now: () => nowMs,
    });

    const host = transport.openHostRoom('Z7KQ');
    const voter = transport.joinVoterRoom('z7kq', 'voter-1');
    const otherRoomVoter = transport.joinVoterRoom('XXXX', 'voter-other');

    const joinedVoters: string[] = [];
    const receivedVotes: Array<{ voterId: string; windowId: string; choiceId: string }> = [];
    const voterSnapshots: RoomStateSnapshot[] = [];
    const otherSnapshots: RoomStateSnapshot[] = [];

    host.onVoterJoin((event) => {
      joinedVoters.push(event.voterId);
      host.publishState(
        makeSnapshot('Z7KQ', { connectedVoterCount: joinedVoters.length, updatedAtMs: nowMs }),
        { immediate: true }
      );
    });
    host.onVote((vote) => {
      receivedVotes.push({
        voterId: vote.voterId,
        windowId: vote.windowId,
        choiceId: vote.choiceId,
      });
    });
    voter.onState((snap) => voterSnapshots.push(snap));
    otherRoomVoter.onState((snap) => otherSnapshots.push(snap));

    voter.announceJoin();
    expect(joinedVoters).toEqual(['voter-1']);
    expect(voterSnapshots).toHaveLength(1);
    expect(voterSnapshots[0].roomCode).toBe('Z7KQ');
    expect(voterSnapshots[0].connectedVoterCount).toBe(1);
    expect(otherSnapshots).toHaveLength(0);

    voter.castVote('r1-w1', 'rooftop');
    expect(receivedVotes).toEqual([
      { voterId: 'voter-1', windowId: 'r1-w1', choiceId: 'rooftop' },
    ]);

    await host.disconnect();
    await voter.disconnect();
    await otherRoomVoter.disconnect();
  });

  it('throttles non-immediate Host state broadcasts to <= 4 Hz while delivering immediate transitions without delay', async () => {
    let nowMs = 10_000;
    const transport = createInMemoryRoomTransport({
      useBroadcastChannel: false,
      now: () => nowMs,
      minPublishIntervalMs: 250,
    });

    const host = transport.openHostRoom('R2D2');
    const voter = transport.joinVoterRoom('R2D2', 'voter-a');
    const received: number[] = [];
    voter.onState((snap) => received.push(snap.updatedAtMs));

    // Rapid 60 Hz non-immediate publishes over 200 ms -> only 1 delivered
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_000 }));
    nowMs = 10_050;
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_050 }));
    nowMs = 10_180;
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_180 }));
    expect(received).toEqual([10_000]);

    // After >= 250 ms interval, next non-immediate publish goes through
    nowMs = 10_260;
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_260 }));
    expect(received).toEqual([10_000, 10_260]);

    // Immediate publish bypasses throttle (e.g. Decision Window open/close)
    nowMs = 10_300;
    host.publishState(
      makeSnapshot('R2D2', { phase: 'decision-1', updatedAtMs: 10_300 }),
      { immediate: true }
    );
    expect(received).toEqual([10_000, 10_260, 10_300]);

    await host.disconnect();
    await voter.disconnect();
  });

  it('stops delivering messages and updates status after disconnect', async () => {
    const transport = createInMemoryRoomTransport({ useBroadcastChannel: false });
    const host = transport.openHostRoom('K9M4');
    const voter = transport.joinVoterRoom('K9M4', 'voter-1');

    const statusListener = vi.fn();
    const onVote = vi.fn();
    host.onStatusChange(statusListener);
    host.onVote(onVote);

    expect(host.getStatus()).toBe('offline-demo');
    await host.disconnect();

    expect(host.getStatus()).toBe('disconnected');
    expect(statusListener).toHaveBeenCalledWith('disconnected');

    voter.castVote('r1-w1', 'underground');
    expect(onVote).not.toHaveBeenCalled();

    await voter.disconnect();
  });
});
