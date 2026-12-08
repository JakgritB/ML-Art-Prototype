import {
  createClient,
  type RealtimeChannel,
  type SupabaseClient,
} from '@supabase/supabase-js';
import {
  HOST_PUBLISH_MIN_INTERVAL_MS,
  createRoomTransport,
  getRegisteredRealtimeTransportFactory,
  normalizeRoomCode,
  registerRealtimeTransportFactory,
  type ChoiceId,
  type RealtimeTransportFactory,
  type HostRoomChannel,
  type PublishStateOptions,
  type RoomConnectionStatus,
  type RoomStateSnapshot,
  type RoomTransport,
  type Unsubscribe,
  type VoterJoinEvent,
  type VoterRoomChannel,
  type VoteSubmission,
} from './room-transport';

export type SupabaseSubscribeStatus =
  | 'SUBSCRIBED'
  | 'TIMED_OUT'
  | 'CLOSED'
  | 'CHANNEL_ERROR';

export interface SupabaseBroadcastEnvelope<T = unknown> {
  readonly type?: 'broadcast';
  readonly event: string;
  readonly payload?: T;
}

export interface SupabaseRealtimeChannelLike {
  on(
    type: 'broadcast',
    filter: { event: string },
    callback: (envelope: SupabaseBroadcastEnvelope<unknown>) => void
  ): SupabaseRealtimeChannelLike;
  subscribe(
    callback?: (status: SupabaseSubscribeStatus, err?: Error) => void,
    timeout?: number
  ): SupabaseRealtimeChannelLike;
  send(message: {
    type: 'broadcast';
    event: string;
    payload: unknown;
  }): Promise<string>;
}

export interface SupabaseRealtimeClientLike {
  channel(
    name: string,
    opts?: {
      config?: {
        broadcast?: {
          self?: boolean;
          ack?: boolean;
        };
      };
    }
  ): SupabaseRealtimeChannelLike;
  removeChannel(channel: SupabaseRealtimeChannelLike): Promise<string>;
}

export interface SupabaseConfig {
  readonly url: string;
  readonly anonKey: string;
}

export interface SupabaseEnvLike {
  readonly NEXT_PUBLIC_SUPABASE_URL?: string;
  readonly NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
}

export const ROOM_CHANNEL_PREFIX = 'stage-lab:room:';

const BROADCAST_EVENTS = {
  state: 'state',
  vote: 'vote',
  join: 'join',
} as const;

const VALID_CHOICE_IDS: ReadonlySet<string> = new Set<ChoiceId>([
  'rooftop',
  'underground',
  'laser',
  'shield',
  'swarm',
  'flare',
  'breach',
]);

export function getRoomChannelName(roomCode: string): string {
  return `${ROOM_CHANNEL_PREFIX}${normalizeRoomCode(roomCode)}`;
}

/**
 * Reads and validates Supabase public browser credentials.
 * Uses literal `process.env.NEXT_PUBLIC_*` reads so Next.js inlines values into client bundles.
 */
export function readSupabaseConfig(env?: SupabaseEnvLike): SupabaseConfig | null {
  const rawUrl =
    env !== undefined
      ? env.NEXT_PUBLIC_SUPABASE_URL
      : typeof process !== 'undefined'
        ? process.env.NEXT_PUBLIC_SUPABASE_URL
        : undefined;
  const rawKey =
    env !== undefined
      ? env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      : typeof process !== 'undefined'
        ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
        : undefined;

  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  const anonKey = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!url || !anonKey) {
    return null;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
  } catch {
    return null;
  }

  return { url, anonKey };
}

export function isSupabaseConfigured(env?: SupabaseEnvLike): boolean {
  return readSupabaseConfig(env) !== null;
}

let cachedClientKey: string | null = null;
let cachedRealtimeClient: SupabaseRealtimeClientLike | null = null;

function wrapSupabaseClient(client: SupabaseClient): SupabaseRealtimeClientLike {
  const rawChannels = new WeakMap<SupabaseRealtimeChannelLike, RealtimeChannel>();
  return {
    channel(name, opts) {
      const ch = client.channel(
        name,
        opts ? { config: { broadcast: opts.config?.broadcast } } : undefined
      );
      const wrapped: SupabaseRealtimeChannelLike = {
        on(type, filter, callback) {
          ch.on(type, filter, (envelope) => {
            callback({
              type: 'broadcast',
              event: envelope.event,
              payload: envelope.payload,
            });
          });
          return wrapped;
        },
        subscribe(callback, timeout) {
          ch.subscribe((status, err) => {
            callback?.(status, err);
          }, timeout);
          return wrapped;
        },
        async send(message) {
          return ch.send({
            type: message.type,
            event: message.event,
            payload: message.payload,
          });
        },
      };
      rawChannels.set(wrapped, ch);
      return wrapped;
    },
    async removeChannel(channel) {
      const raw = rawChannels.get(channel);
      if (!raw) return 'ok';
      rawChannels.delete(channel);
      return client.removeChannel(raw);
    },
  };
}

export function createSupabaseBrowserClient(
  config: SupabaseConfig
): SupabaseRealtimeClientLike {
  const cacheKey = `${config.url}|${config.anonKey}`;
  if (cachedRealtimeClient && cachedClientKey === cacheKey) {
    return cachedRealtimeClient;
  }

  const client = createClient(config.url, config.anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });

  cachedClientKey = cacheKey;
  cachedRealtimeClient = wrapSupabaseClient(client);
  return cachedRealtimeClient;
}

function parseVoteSubmission(
  payload: unknown,
  fallbackNowMs: number
): VoteSubmission | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as Record<string, unknown>;
  if (
    typeof candidate.voterId !== 'string' ||
    candidate.voterId.trim().length === 0 ||
    typeof candidate.windowId !== 'string' ||
    candidate.windowId.trim().length === 0 ||
    typeof candidate.choiceId !== 'string' ||
    !VALID_CHOICE_IDS.has(candidate.choiceId)
  ) {
    return null;
  }
  const sentAtMs =
    typeof candidate.sentAtMs === 'number' && Number.isFinite(candidate.sentAtMs)
      ? candidate.sentAtMs
      : fallbackNowMs;
  return {
    voterId: candidate.voterId,
    windowId: candidate.windowId,
    choiceId: candidate.choiceId as ChoiceId,
    sentAtMs,
  };
}

function parseVoterJoinEvent(
  payload: unknown,
  fallbackNowMs: number
): VoterJoinEvent | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as Record<string, unknown>;
  if (
    typeof candidate.voterId !== 'string' ||
    candidate.voterId.trim().length === 0
  ) {
    return null;
  }
  const joinedAtMs =
    typeof candidate.joinedAtMs === 'number' && Number.isFinite(candidate.joinedAtMs)
      ? candidate.joinedAtMs
      : fallbackNowMs;
  return {
    voterId: candidate.voterId,
    joinedAtMs,
  };
}

function parseRoomStateSnapshot(payload: unknown): RoomStateSnapshot | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as Record<string, unknown>;
  if (
    typeof candidate.roomCode !== 'string' ||
    typeof candidate.phase !== 'string' ||
    typeof candidate.roundNumber !== 'number' ||
    typeof candidate.act !== 'number'
  ) {
    return null;
  }
  return candidate as unknown as RoomStateSnapshot;
}

export interface SupabaseRoomTransportOptions {
  readonly client: SupabaseRealtimeClientLike;
  /**
   * Offline/Demo transport used while the Supabase channel is unreachable
   * (TIMED_OUT / CHANNEL_ERROR / CLOSED). Detached again once Supabase reconnects.
   */
  readonly fallbackTransport?: RoomTransport;
  readonly minPublishIntervalMs?: number;
  readonly now?: () => number;
}

export function createSupabaseRoomTransport(
  options: SupabaseRoomTransportOptions
): RoomTransport {
  const { client } = options;
  const minPublishIntervalMs =
    options.minPublishIntervalMs ?? HOST_PUBLISH_MIN_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());

  return {
    mode: 'realtime',

    openHostRoom(rawRoomCode: string): HostRoomChannel {
      const roomCode = normalizeRoomCode(rawRoomCode);
      const topic = getRoomChannelName(roomCode);

      const statusListeners = new Set<(status: RoomConnectionStatus) => void>();
      const voteListeners = new Set<(vote: VoteSubmission) => void>();
      const joinListeners = new Set<(event: VoterJoinEvent) => void>();

      let status: RoomConnectionStatus = 'connecting';
      let isSubscribed = false;
      let disconnected = false;
      let lastPublishedAtMs = Number.NEGATIVE_INFINITY;
      let latestSnapshot: RoomStateSnapshot | null = null;
      let pendingSnapshot: RoomStateSnapshot | null = null;
      let needsFlushOnSubscribe = false;
      let trailingTimer: ReturnType<typeof setTimeout> | null = null;
      let fallbackChannel: HostRoomChannel | null = null;
      let fallbackUnsubs: Unsubscribe[] = [];

      const emitVote = (vote: VoteSubmission) => {
        for (const listener of voteListeners) {
          listener(vote);
        }
      };
      const emitJoin = (event: VoterJoinEvent) => {
        for (const listener of joinListeners) {
          listener(event);
        }
      };

      const attachFallback = () => {
        if (!options.fallbackTransport || fallbackChannel || disconnected) return;
        const fb = options.fallbackTransport.openHostRoom(roomCode);
        fallbackChannel = fb;
        fallbackUnsubs = [fb.onVote(emitVote), fb.onVoterJoin(emitJoin)];
        if (latestSnapshot) {
          fb.publishState(latestSnapshot, { immediate: true });
        }
      };
      const detachFallback = () => {
        const fb = fallbackChannel;
        if (!fb) return;
        fallbackChannel = null;
        for (const unsub of fallbackUnsubs) unsub();
        fallbackUnsubs = [];
        void fb.disconnect().catch(() => {});
      };

      const clearTrailingTimer = () => {
        if (trailingTimer !== null) {
          clearTimeout(trailingTimer);
          trailingTimer = null;
        }
      };

      const setStatus = (next: RoomConnectionStatus) => {
        if (status === next) return;
        status = next;
        for (const listener of statusListeners) {
          listener(next);
        }
      };

      const channel = client.channel(topic, {
        config: {
          broadcast: {
            self: false,
            ack: false,
          },
        },
      });

      const sendSnapshotNow = (snapshot: RoomStateSnapshot) => {
        clearTrailingTimer();
        pendingSnapshot = null;
        needsFlushOnSubscribe = false;
        lastPublishedAtMs = now();
        void channel
          .send({
            type: 'broadcast',
            event: BROADCAST_EVENTS.state,
            payload: snapshot,
          })
          .catch(() => {
            // Swallow transient send rejections; channel status callback surfaces drops.
          });
      };

      channel
        .on('broadcast', { event: BROADCAST_EVENTS.vote }, (envelope) => {
          if (disconnected) return;
          const vote = parseVoteSubmission(envelope.payload, now());
          if (!vote) return;
          emitVote(vote);
        })
        .on('broadcast', { event: BROADCAST_EVENTS.join }, (envelope) => {
          if (disconnected) return;
          const event = parseVoterJoinEvent(envelope.payload, now());
          if (!event) return;
          emitJoin(event);
        })
        .subscribe((subStatus) => {
          if (disconnected) return;
          if (subStatus === 'SUBSCRIBED') {
            isSubscribed = true;
            detachFallback();
            setStatus('connected');
            if (needsFlushOnSubscribe && latestSnapshot) {
              sendSnapshotNow(latestSnapshot);
            }
          } else if (
            subStatus === 'CHANNEL_ERROR' ||
            subStatus === 'TIMED_OUT' ||
            subStatus === 'CLOSED'
          ) {
            isSubscribed = false;
            clearTrailingTimer();
            if (latestSnapshot) {
              needsFlushOnSubscribe = true;
            }
            attachFallback();
            setStatus('offline-demo');
          }
        });

      return {
        roomCode,
        mode: 'realtime',
        getStatus: () => status,
        onStatusChange(listener) {
          statusListeners.add(listener);
          return () => {
            statusListeners.delete(listener);
          };
        },
        onVote(listener) {
          voteListeners.add(listener);
          return () => {
            voteListeners.delete(listener);
          };
        },
        onVoterJoin(listener) {
          joinListeners.add(listener);
          return () => {
            joinListeners.delete(listener);
          };
        },
        publishState(snapshot: RoomStateSnapshot, publishOptions?: PublishStateOptions) {
          if (disconnected) return;
          latestSnapshot = snapshot;
          if (!isSubscribed) {
            needsFlushOnSubscribe = true;
            fallbackChannel?.publishState(snapshot, publishOptions);
            return;
          }
          const immediate = Boolean(publishOptions?.immediate);
          const elapsed = now() - lastPublishedAtMs;
          if (immediate || elapsed >= minPublishIntervalMs) {
            sendSnapshotNow(snapshot);
            return;
          }

          pendingSnapshot = snapshot;
          if (trailingTimer === null) {
            const waitMs = Math.max(0, minPublishIntervalMs - elapsed);
            trailingTimer = setTimeout(() => {
              trailingTimer = null;
              if (disconnected || !isSubscribed || !pendingSnapshot) return;
              const nextToSend = pendingSnapshot;
              pendingSnapshot = null;
              sendSnapshotNow(nextToSend);
            }, waitMs);
          }
        },
        async disconnect() {
          if (disconnected) return;
          disconnected = true;
          isSubscribed = false;
          clearTrailingTimer();
          pendingSnapshot = null;
          latestSnapshot = null;
          needsFlushOnSubscribe = false;
          detachFallback();
          voteListeners.clear();
          joinListeners.clear();
          try {
            await client.removeChannel(channel);
          } catch {
            // Best-effort channel cleanup on Station exit.
          }
          setStatus('disconnected');
          statusListeners.clear();
        },
      };
    },

    joinVoterRoom(rawRoomCode: string, voterId: string): VoterRoomChannel {
      const roomCode = normalizeRoomCode(rawRoomCode);
      const topic = getRoomChannelName(roomCode);

      const statusListeners = new Set<(status: RoomConnectionStatus) => void>();
      const stateListeners = new Set<(snapshot: RoomStateSnapshot) => void>();

      let status: RoomConnectionStatus = 'connecting';
      let isSubscribed = false;
      let disconnected = false;
      let hasAnnounced = false;
      let pendingJoin = false;
      const pendingVotes = new Map<string, ChoiceId>();
      let fallbackChannel: VoterRoomChannel | null = null;
      let fallbackUnsub: Unsubscribe | null = null;

      const emitState = (snapshot: RoomStateSnapshot) => {
        for (const listener of stateListeners) {
          listener(snapshot);
        }
      };

      const attachFallback = () => {
        if (!options.fallbackTransport || fallbackChannel || disconnected) return;
        const fb = options.fallbackTransport.joinVoterRoom(roomCode, voterId);
        fallbackChannel = fb;
        fallbackUnsub = fb.onState(emitState);
        if (hasAnnounced) {
          fb.announceJoin();
        }
        for (const [winId, choice] of pendingVotes.entries()) {
          fb.castVote(winId, choice);
        }
        pendingVotes.clear();
      };
      const detachFallback = () => {
        const fb = fallbackChannel;
        if (!fb) return;
        fallbackChannel = null;
        fallbackUnsub?.();
        fallbackUnsub = null;
        void fb.disconnect().catch(() => {});
      };

      const setStatus = (next: RoomConnectionStatus) => {
        if (status === next) return;
        status = next;
        for (const listener of statusListeners) {
          listener(next);
        }
      };

      const channel = client.channel(topic, {
        config: {
          broadcast: {
            self: false,
            ack: false,
          },
        },
      });

      const sendJoinNow = () => {
        pendingJoin = false;
        const payload: VoterJoinEvent = {
          voterId,
          joinedAtMs: now(),
        };
        void channel
          .send({
            type: 'broadcast',
            event: BROADCAST_EVENTS.join,
            payload,
          })
          .catch(() => {});
      };

      const sendVoteNow = (windowId: string, choiceId: ChoiceId) => {
        const payload: VoteSubmission = {
          voterId,
          windowId,
          choiceId,
          sentAtMs: now(),
        };
        void channel
          .send({
            type: 'broadcast',
            event: BROADCAST_EVENTS.vote,
            payload,
          })
          .catch(() => {});
      };

      channel
        .on('broadcast', { event: BROADCAST_EVENTS.state }, (envelope) => {
          if (disconnected) return;
          const snapshot = parseRoomStateSnapshot(envelope.payload);
          if (!snapshot) return;
          emitState(snapshot);
        })
        .subscribe((subStatus) => {
          if (disconnected) return;
          if (subStatus === 'SUBSCRIBED') {
            isSubscribed = true;
            detachFallback();
            setStatus('connected');
            if (pendingJoin || hasAnnounced) {
              sendJoinNow();
            }
            if (pendingVotes.size > 0) {
              for (const [winId, choice] of pendingVotes.entries()) {
                sendVoteNow(winId, choice);
              }
              pendingVotes.clear();
            }
          } else if (
            subStatus === 'CHANNEL_ERROR' ||
            subStatus === 'TIMED_OUT' ||
            subStatus === 'CLOSED'
          ) {
            isSubscribed = false;
            attachFallback();
            setStatus('offline-demo');
          }
        });

      return {
        roomCode,
        voterId,
        mode: 'realtime',
        getStatus: () => status,
        onStatusChange(listener) {
          statusListeners.add(listener);
          return () => {
            statusListeners.delete(listener);
          };
        },
        onState(listener) {
          stateListeners.add(listener);
          return () => {
            stateListeners.delete(listener);
          };
        },
        announceJoin() {
          if (disconnected) return;
          hasAnnounced = true;
          if (!isSubscribed) {
            pendingJoin = true;
            fallbackChannel?.announceJoin();
            return;
          }
          sendJoinNow();
        },
        castVote(windowId: string, choiceId: ChoiceId) {
          if (disconnected) return;
          if (!isSubscribed) {
            if (fallbackChannel) {
              fallbackChannel.castVote(windowId, choiceId);
              return;
            }
            if (!pendingVotes.has(windowId)) {
              pendingVotes.set(windowId, choiceId);
            }
            return;
          }
          sendVoteNow(windowId, choiceId);
        },
        async disconnect() {
          if (disconnected) return;
          disconnected = true;
          isSubscribed = false;
          pendingJoin = false;
          pendingVotes.clear();
          detachFallback();
          stateListeners.clear();
          try {
            await client.removeChannel(channel);
          } catch {
            // Best-effort cleanup.
          }
          setStatus('disconnected');
          statusListeners.clear();
        },
      };
    },
  };
}

export interface CreateConfiguredSupabaseRoomTransportOptions {
  readonly env?: SupabaseEnvLike;
  readonly createClient?: (config: SupabaseConfig) => SupabaseRealtimeClientLike;
  readonly fallbackTransport?: RoomTransport;
  readonly minPublishIntervalMs?: number;
  readonly now?: () => number;
}

export function createConfiguredSupabaseRoomTransport(
  options: CreateConfiguredSupabaseRoomTransportOptions = {}
): RoomTransport | null {
  const config = readSupabaseConfig(options.env);
  if (!config) {
    return null;
  }
  const clientFactory = options.createClient ?? createSupabaseBrowserClient;
  return createSupabaseRoomTransport({
    client: clientFactory(config),
    fallbackTransport: options.fallbackTransport,
    minPublishIntervalMs: options.minPublishIntervalMs,
    now: options.now,
  });
}

export type RegisterSupabaseRoomTransportOptions =
  CreateConfiguredSupabaseRoomTransportOptions;

/**
 * Registers the Supabase adapter with the RoomTransport seam.
 * When env vars are absent the factory yields null so `createRoomTransport()`
 * falls back to the built-in Offline/Demo adapter. Returns an unregister function.
 */
export function registerSupabaseRoomTransport(
  options: RegisterSupabaseRoomTransportOptions = {}
): () => void {
  let cached: RoomTransport | null | undefined;
  const factory: RealtimeTransportFactory = () => {
    if (cached === undefined) {
      cached = createConfiguredSupabaseRoomTransport({
        ...options,
        fallbackTransport:
          options.fallbackTransport ??
          createRoomTransport({ preferRealtime: false }),
      });
    }
    return cached;
  };
  registerRealtimeTransportFactory(factory);
  return () => {
    if (getRegisteredRealtimeTransportFactory() === factory) {
      registerRealtimeTransportFactory(null);
    }
  };
}

/** Idempotent auto-registration; never overrides an explicitly registered factory. */
export function ensureSupabaseRoomTransportRegistered(): void {
  if (getRegisteredRealtimeTransportFactory() !== null) return;
  registerSupabaseRoomTransport();
}
