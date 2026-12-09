import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createZombieVoteHostController,
  DEFAULT_TIMINGS,
} from './engine';
import {
  createConfiguredSupabaseRoomTransport,
  createSupabaseRoomTransport,
  ensureSupabaseRoomTransportRegistered,
  getRoomChannelName,
  readSupabaseConfig,
  registerSupabaseRoomTransport,
  type SupabaseBroadcastEnvelope,
  type SupabaseRealtimeChannelLike,
  type SupabaseRealtimeClientLike,
  type SupabaseSubscribeStatus,
} from './supabase-transport';
import {
  createInMemoryRoomTransport,
  createRoomTransport,
  registerRealtimeTransportFactory,
  type RoomStateSnapshot,
} from './room-transport';

interface FakeChannelRecord {
  readonly topic: string;
  readonly self: boolean;
  readonly ack: boolean;
  readonly listeners: Map<
    string,
    Set<(envelope: SupabaseBroadcastEnvelope<unknown>) => void>
  >;
  readonly subscribeCallbacks: Set<
    (status: SupabaseSubscribeStatus, err?: Error) => void
  >;
  subscribed: boolean;
  removed: boolean;
  readonly sentMessages: Array<{ event: string; payload: unknown }>;
  channel: SupabaseRealtimeChannelLike;
}

/**
 * Deterministic in-memory Supabase Realtime Broadcast broker for Room Transport seam tests.
 * Mirrors Supabase Broadcast semantics (topic scoping, `self: false | true`, status events, `removeChannel`).
 */
function createFakeSupabaseBroker(options: { autoSubscribe?: boolean } = {}) {
  const autoSubscribe = options.autoSubscribe ?? true;
  const channels: FakeChannelRecord[] = [];
  const removedChannels: FakeChannelRecord[] = [];

  const createClient = (): SupabaseRealtimeClientLike => ({
    channel(name, opts) {
      const record: FakeChannelRecord = {
        topic: name,
        self: opts?.config?.broadcast?.self ?? false,
        ack: opts?.config?.broadcast?.ack ?? false,
        listeners: new Map(),
        subscribeCallbacks: new Set(),
        subscribed: false,
        removed: false,
        sentMessages: [],
        channel: null as unknown as SupabaseRealtimeChannelLike,
      };

      const channel: SupabaseRealtimeChannelLike = {
        on(type, filter, callback) {
          if (type === 'broadcast') {
            let set = record.listeners.get(filter.event);
            if (!set) {
              set = new Set();
              record.listeners.set(filter.event, set);
            }
            set.add(callback);
          }
          return channel;
        },
        subscribe(callback) {
          if (callback) {
            record.subscribeCallbacks.add(callback);
          }
          if (autoSubscribe) {
            record.subscribed = true;
            callback?.('SUBSCRIBED');
          }
          return channel;
        },
        async send(message) {
          if (record.removed) return 'error';
          record.sentMessages.push({
            event: message.event,
            payload: message.payload,
          });
          for (const peer of channels) {
            if (peer.removed || !peer.subscribed) continue;
            if (peer.topic !== record.topic) continue;
            if (peer === record && !peer.self) continue;
            const cbs = peer.listeners.get(message.event);
            if (!cbs) continue;
            for (const cb of cbs) {
              cb({
                type: 'broadcast',
                event: message.event,
                payload: message.payload,
              });
            }
          }
          return 'ok';
        },
      };

      record.channel = channel;
      channels.push(record);
      return channel;
    },
    async removeChannel(target) {
      const idx = channels.findIndex((c) => c.channel === target);
      if (idx >= 0) {
        const [removed] = channels.splice(idx, 1);
        removed.removed = true;
        removed.subscribed = false;
        removedChannels.push(removed);
        for (const cb of removed.subscribeCallbacks) {
          cb('CLOSED');
        }
      }
      return 'ok';
    },
  });

  const emitStatus = (
    record: FakeChannelRecord,
    status: SupabaseSubscribeStatus,
    err?: Error
  ) => {
    record.subscribed = status === 'SUBSCRIBED';
    for (const cb of record.subscribeCallbacks) {
      cb(status, err);
    }
  };

  return {
    createClient,
    channels,
    removedChannels,
    emitStatus,
  };
}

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

afterEach(() => {
  registerRealtimeTransportFactory(null);
  vi.useRealTimers();
});

describe('RoomTransport seam — Supabase Realtime Broadcast Adapter', () => {
  it('validates Supabase env configuration and returns null when missing or malformed', () => {
    expect(readSupabaseConfig({})).toBeNull();
    expect(
      readSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: '   ',
      })
    ).toBeNull();
    expect(
      readSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: 'not-a-valid-url',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
      })
    ).toBeNull();
    expect(
      readSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: 'ftp://demo.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
      })
    ).toBeNull();
    expect(
      readSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: ' https://demo.supabase.co ',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: ' public-anon-key ',
      })
    ).toEqual({
      url: 'https://demo.supabase.co',
      anonKey: 'public-anon-key',
    });

    expect(createConfiguredSupabaseRoomTransport({ env: {} })).toBeNull();
  });

  it('connects Host Screen and Voters over scoped stage-lab:room:<CODE> Broadcast channels and isolates separate Rooms', async () => {
    const broker = createFakeSupabaseBroker({ autoSubscribe: true });
    const hostTransport = createSupabaseRoomTransport({
      client: broker.createClient(),
      now: () => 1_000,
    });
    const voterTransport = createSupabaseRoomTransport({
      client: broker.createClient(),
      now: () => 1_050,
    });

    expect(getRoomChannelName(' z7-kq ')).toBe('stage-lab:room:Z7KQ');
    expect(hostTransport.mode).toBe('realtime');

    const host = hostTransport.openHostRoom('z7kq');
    const voter = voterTransport.joinVoterRoom('Z7KQ', 'voter-1');
    const otherVoter = voterTransport.joinVoterRoom('XXXX', 'voter-other');

    expect(host.getStatus()).toBe('connected');
    expect(voter.getStatus()).toBe('connected');
    expect(broker.channels.map((c) => c.topic)).toEqual([
      'stage-lab:room:Z7KQ',
      'stage-lab:room:Z7KQ',
      'stage-lab:room:XXXX',
    ]);
    for (const rec of broker.channels) {
      expect(rec.self).toBe(false);
      expect(rec.ack).toBe(false);
    }

    const joins: string[] = [];
    const votes: Array<{ voterId: string; windowId: string; choiceId: string }> = [];
    const voterSnapshots: RoomStateSnapshot[] = [];
    const otherSnapshots: RoomStateSnapshot[] = [];

    host.onVoterJoin((event) => {
      joins.push(event.voterId);
      host.publishState(
        makeSnapshot('Z7KQ', { connectedVoterCount: joins.length, updatedAtMs: 1_100 }),
        { immediate: true }
      );
    });
    host.onVote((vote) => {
      votes.push({
        voterId: vote.voterId,
        windowId: vote.windowId,
        choiceId: vote.choiceId,
      });
    });
    voter.onState((snap) => voterSnapshots.push(snap));
    otherVoter.onState((snap) => otherSnapshots.push(snap));

    voter.announceJoin();
    expect(joins).toEqual(['voter-1']);
    expect(voterSnapshots).toHaveLength(1);
    expect(voterSnapshots[0].connectedVoterCount).toBe(1);
    expect(otherSnapshots).toHaveLength(0);

    voter.castVote('r1-w1', 'rooftop');
    expect(votes).toEqual([
      { voterId: 'voter-1', windowId: 'r1-w1', choiceId: 'rooftop' },
    ]);

    await host.disconnect();
    await voter.disconnect();
    await otherVoter.disconnect();
    expect(broker.channels).toHaveLength(0);
    expect(broker.removedChannels).toHaveLength(3);
  });

  it('throttles non-immediate Host broadcasts to <= 4 Hz, flushes trailing latest snapshot, sends immediate transitions without delay, and cancels pending timers on disconnect', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);

    const broker = createFakeSupabaseBroker({ autoSubscribe: true });
    const hostTransport = createSupabaseRoomTransport({
      client: broker.createClient(),
      now: () => Date.now(),
      minPublishIntervalMs: 250,
    });
    const voterTransport = createSupabaseRoomTransport({
      client: broker.createClient(),
      now: () => Date.now(),
    });

    const host = hostTransport.openHostRoom('R2D2');
    const voter = voterTransport.joinVoterRoom('R2D2', 'voter-a');
    const received: Array<{ phase: string; updatedAtMs: number }> = [];
    voter.onState((snap) =>
      received.push({ phase: snap.phase, updatedAtMs: snap.updatedAtMs })
    );

    // Burst at 0ms, 50ms, 120ms, 180ms -> only 0ms sent immediately; 180ms queued as trailing latest
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_000 }));
    vi.advanceTimersByTime(50);
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_050 }));
    vi.advanceTimersByTime(70);
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_120 }));
    vi.advanceTimersByTime(60);
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_180 }));

    expect(received).toEqual([{ phase: 'act-1-wave', updatedAtMs: 10_000 }]);

    // At t = 250ms, trailing latest snapshot (10_180) flushes automatically
    vi.advanceTimersByTime(70);
    expect(received).toEqual([
      { phase: 'act-1-wave', updatedAtMs: 10_000 },
      { phase: 'act-1-wave', updatedAtMs: 10_180 },
    ]);

    // Queue another throttled update at +40ms, then send an immediate Decision Window open at +80ms
    vi.advanceTimersByTime(40);
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_290 }));
    vi.advanceTimersByTime(40);
    host.publishState(
      makeSnapshot('R2D2', { phase: 'decision-1', updatedAtMs: 10_330 }),
      { immediate: true }
    );

    // Immediate update went through immediately AND cancelled the stale 10_290 trailing timer
    expect(received).toEqual([
      { phase: 'act-1-wave', updatedAtMs: 10_000 },
      { phase: 'act-1-wave', updatedAtMs: 10_180 },
      { phase: 'decision-1', updatedAtMs: 10_330 },
    ]);
    vi.advanceTimersByTime(500);
    expect(received).toHaveLength(3);

    // Queue a trailing update and disconnect before the 250ms timer fires -> timer must be cancelled
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_830 }));
    vi.advanceTimersByTime(50);
    host.publishState(makeSnapshot('R2D2', { updatedAtMs: 10_880 }));
    expect(received).toHaveLength(4);

    await host.disconnect();
    vi.advanceTimersByTime(500);
    expect(received).toHaveLength(4);

    await voter.disconnect();
  });

  it('syncs late-joining Voters on SUBSCRIBED, re-announces on reconnect, and preserves single-vote deduplication across reconnects', async () => {
    let nowMs = 5_000;
    const broker = createFakeSupabaseBroker({ autoSubscribe: false });
    const hostTransport = createSupabaseRoomTransport({
      client: broker.createClient(),
      now: () => nowMs,
    });
    const voterTransport = createSupabaseRoomTransport({
      client: broker.createClient(),
      now: () => nowMs,
    });

    const host = createZombieVoteHostController({
      roomCode: 'SYNC',
      transport: hostTransport,
      now: () => nowMs,
    });
    const hostRecord = broker.channels[0];
    expect(host.getStatus()).toBe('connecting');

    // Host starts before WebSocket finishes handshake, then subscribes
    host.start();
    broker.emitStatus(hostRecord, 'SUBSCRIBED');
    expect(host.getStatus()).toBe('connected');

    // Advance Host into Act 1 Decision Window before Voter ever joins
    nowMs += DEFAULT_TIMINGS.act1WaveMs;
    let remaining = DEFAULT_TIMINGS.act1WaveMs;
    while (remaining > 0) {
      host.step(200);
      remaining -= 200;
    }
    expect(host.getState().phase).toBe('decision-1');
    const windowId = host.getSnapshot().activeWindow!.windowId;

    // Late-joining Voter opens room and calls announceJoin() BEFORE SUBSCRIBED
    const voter = voterTransport.joinVoterRoom('SYNC', 'stable-voter-42');
    const voterRecord = broker.channels[1];
    const voterStatuses: string[] = [];
    const voterSnapshots: RoomStateSnapshot[] = [];
    voter.onStatusChange((s) => voterStatuses.push(s));
    voter.onState((snap) => voterSnapshots.push(snap));

    expect(voter.getStatus()).toBe('connecting');
    voter.announceJoin();
    expect(voterSnapshots).toHaveLength(0);

    // Once Voter channel reaches SUBSCRIBED, Voter automatically announces join and receives active Decision Window
    broker.emitStatus(voterRecord, 'SUBSCRIBED');
    expect(voter.getStatus()).toBe('connected');
    expect(voterSnapshots).toHaveLength(1);
    expect(voterSnapshots[0].phase).toBe('decision-1');
    expect(voterSnapshots[0].activeWindow?.windowId).toBe(windowId);
    expect(host.getState().connectedVoterCount).toBe(1);

    // Voter casts vote -> Host counts 1 vote
    voter.castVote(windowId, 'rooftop');
    expect(host.getSnapshot().activeWindow?.counts).toEqual({
      rooftop: 1,
      underground: 0,
    });

    // Brief disconnect -> reconnect -> Voter automatically re-announces & resyncs without duplicating voter count or vote
    broker.emitStatus(voterRecord, 'CHANNEL_ERROR', new Error('Wi-Fi blip'));
    expect(voter.getStatus()).toBe('offline-demo');

    broker.emitStatus(voterRecord, 'SUBSCRIBED');
    expect(voter.getStatus()).toBe('connected');
    expect(voterStatuses).toEqual(['connected', 'offline-demo', 'connected']);
    expect(voterSnapshots.length).toBeGreaterThanOrEqual(2);
    expect(host.getState().connectedVoterCount).toBe(1);

    // Re-voting after reconnect with the same stable voterId in the same Decision Window is rejected
    voter.castVote(windowId, 'rooftop');
    voter.castVote(windowId, 'underground');
    expect(host.getSnapshot().activeWindow?.counts).toEqual({
      rooftop: 1,
      underground: 0,
    });
    expect(host.getSnapshot().activeWindow?.totalVotes).toBe(1);

    await voter.disconnect();
    await host.destroy();
  });

  it('falls back seamlessly to Offline/Demo transport when Supabase times out or errors, then cleanly detaches fallback on reconnect', async () => {
    const broker = createFakeSupabaseBroker({ autoSubscribe: false });
    const fallbackTransport = createInMemoryRoomTransport({
      useBroadcastChannel: false,
      now: () => 20_000,
    });

    const hostTransport = createSupabaseRoomTransport({
      client: broker.createClient(),
      fallbackTransport,
      now: () => 20_000,
    });
    const voterTransport = createSupabaseRoomTransport({
      client: broker.createClient(),
      fallbackTransport,
      now: () => 20_000,
    });

    const host = hostTransport.openHostRoom('FALL');
    const voter = voterTransport.joinVoterRoom('FALL', 'voter-fb');
    const hostRec = broker.channels[0];
    const voterRec = broker.channels[1];

    const receivedVotes: string[] = [];
    const receivedSnapshots: RoomStateSnapshot[] = [];
    host.onVoterJoin(() => {
      host.publishState(
        makeSnapshot('FALL', { phase: 'decision-1', updatedAtMs: 20_100 }),
        { immediate: true }
      );
    });
    host.onVote((v) => receivedVotes.push(v.choiceId));
    voter.onState((s) => receivedSnapshots.push(s));

    // Simulate unreachable Supabase WebSocket -> TIMED_OUT on both Host & Voter
    broker.emitStatus(hostRec, 'TIMED_OUT');
    broker.emitStatus(voterRec, 'TIMED_OUT');

    expect(host.getStatus()).toBe('offline-demo');
    expect(voter.getStatus()).toBe('offline-demo');

    // Gameplay continues without blocking via fallback Offline/Demo adapter
    voter.announceJoin();
    expect(receivedSnapshots).toHaveLength(1);
    expect(receivedSnapshots[0].phase).toBe('decision-1');

    voter.castVote('r1-w1', 'underground');
    expect(receivedVotes).toEqual(['underground']);

    // When Supabase later recovers -> fallback disconnects so votes are NOT duplicated
    broker.emitStatus(hostRec, 'SUBSCRIBED');
    broker.emitStatus(voterRec, 'SUBSCRIBED');
    expect(host.getStatus()).toBe('connected');
    expect(voter.getStatus()).toBe('connected');

    voter.castVote('r1-w2', 'laser');
    expect(receivedVotes).toEqual(['underground', 'laser']);

    await host.disconnect();
    await voter.disconnect();
    expect(broker.channels).toHaveLength(0);
  });

  it('auto-registers with RoomTransport factory when configured and falls back to Demo when env vars are absent', () => {
    const broker = createFakeSupabaseBroker({ autoSubscribe: true });

    // Unconfigured env -> falls back cleanly to demo mode
    const unregisterEmpty = registerSupabaseRoomTransport({
      env: {},
      createClient: () => broker.createClient(),
    });
    expect(createRoomTransport().mode).toBe('demo');
    unregisterEmpty();

    // Configured env -> returns realtime transport
    const unregisterLive = registerSupabaseRoomTransport({
      env: {
        NEXT_PUBLIC_SUPABASE_URL: 'https://stage-lab.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-public-key',
      },
      createClient: () => broker.createClient(),
    });
    expect(createRoomTransport().mode).toBe('realtime');
    // Respects preferRealtime: false override
    expect(createRoomTransport({ preferRealtime: false }).mode).toBe('demo');
    unregisterLive();

    // Custom factory registered explicitly is not overwritten by ensureSupabaseRoomTransportRegistered
    const customTransport = createInMemoryRoomTransport({
      useBroadcastChannel: false,
    });
    registerRealtimeTransportFactory(() => customTransport);
    ensureSupabaseRoomTransportRegistered();
    expect(createRoomTransport()).toBe(customTransport);
  });

  it('ignores malformed Broadcast payloads safely without throwing', async () => {
    const broker = createFakeSupabaseBroker({ autoSubscribe: true });
    const client = broker.createClient();
    const transport = createSupabaseRoomTransport({ client });

    const host = transport.openHostRoom('SAFE');
    const voter = transport.joinVoterRoom('SAFE', 'v-safe');
    const onVote = vi.fn();
    const onJoin = vi.fn();
    const onState = vi.fn();
    host.onVote(onVote);
    host.onVoterJoin(onJoin);
    voter.onState(onState);

    const peer = broker.createClient().channel('stage-lab:room:SAFE', {
      config: { broadcast: { self: false, ack: false } },
    });
    peer.subscribe();

    await peer.send({
      type: 'broadcast',
      event: 'vote',
      payload: { voterId: 'v-1', windowId: 'r1-w1', choiceId: 'not-a-choice' },
    });
    await peer.send({
      type: 'broadcast',
      event: 'join',
      payload: { voterId: '' },
    });
    await peer.send({
      type: 'broadcast',
      event: 'state',
      payload: null,
    });

    expect(onVote).not.toHaveBeenCalled();
    expect(onJoin).not.toHaveBeenCalled();
    expect(onState).not.toHaveBeenCalled();

    await host.disconnect();
    await voter.disconnect();
  });
});
