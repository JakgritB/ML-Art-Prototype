import type {
  ChoiceId,
  RoomStateSnapshot,
  VoterJoinEvent,
  VoteSubmission,
} from './types';

export type {
  ChoiceId,
  RoomStateSnapshot,
  VoterJoinEvent,
  VoteSubmission,
} from './types';

/** Default minimum interval between non-immediate Host Screen broadcasts (<= 4 Hz per ADR-0002). */
export const HOST_PUBLISH_MIN_INTERVAL_MS = 250;

export type RoomTransportMode = 'demo' | 'realtime';

export type RoomConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'offline-demo'
  | 'disconnected';

export type Unsubscribe = () => void;

export interface PublishStateOptions {
  /**
   * When true, bypasses the <= 4 Hz throttle (used for Decision Window open/close,
   * phase transitions, late-joiner sync, and replay).
   */
  readonly immediate?: boolean;
}

export interface HostRoomChannel {
  readonly roomCode: string;
  readonly mode: RoomTransportMode;
  getStatus(): RoomConnectionStatus;
  onStatusChange(listener: (status: RoomConnectionStatus) => void): Unsubscribe;
  onVote(listener: (vote: VoteSubmission) => void): Unsubscribe;
  onVoterJoin(listener: (event: VoterJoinEvent) => void): Unsubscribe;
  publishState(snapshot: RoomStateSnapshot, options?: PublishStateOptions): void;
  disconnect(): Promise<void>;
}

export interface VoterRoomChannel {
  readonly roomCode: string;
  readonly voterId: string;
  readonly mode: RoomTransportMode;
  getStatus(): RoomConnectionStatus;
  onStatusChange(listener: (status: RoomConnectionStatus) => void): Unsubscribe;
  onState(listener: (snapshot: RoomStateSnapshot) => void): Unsubscribe;
  announceJoin(): void;
  castVote(windowId: string, choiceId: ChoiceId): void;
  disconnect(): Promise<void>;
}

export interface RoomTransport {
  readonly mode: RoomTransportMode;
  openHostRoom(roomCode: string): HostRoomChannel;
  joinVoterRoom(roomCode: string, voterId: string): VoterRoomChannel;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 4;
const VOTER_STORAGE_KEY = 'stage-lab:zombie-vote:voter-id';

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned.slice(0, 8) || 'DEMO';
}

export function generateRoomCode(rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const idx = Math.floor(rng() * ROOM_CODE_ALPHABET.length) % ROOM_CODE_ALPHABET.length;
    code += ROOM_CODE_ALPHABET[Math.max(0, idx)];
  }
  return code;
}

export function getOrCreateVoterId(storage?: Pick<Storage, 'getItem' | 'setItem'> | null): string {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? safeBrowserStorage()
        : null;

  if (targetStorage) {
    try {
      const existing = targetStorage.getItem(VOTER_STORAGE_KEY);
      if (existing && existing.trim().length > 0) {
        return existing;
      }
    } catch {
      // Fall through to ephemeral voter ID when storage is blocked.
    }
  }

  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `voter-${crypto.randomUUID()}`
      : `voter-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  if (targetStorage) {
    try {
      targetStorage.setItem(VOTER_STORAGE_KEY, generated);
    } catch {
      // Ignore Safari private browsing quota errors.
    }
  }

  return generated;
}

function safeBrowserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  }
}

type WireMessage =
  | { readonly type: 'state'; readonly payload: RoomStateSnapshot }
  | { readonly type: 'vote'; readonly payload: VoteSubmission }
  | { readonly type: 'join'; readonly payload: VoterJoinEvent };

export interface InMemoryRoomTransportOptions {
  /**
   * Bridge messages across same-origin browser tabs via BroadcastChannel when available.
   * Defaults to true in browsers so opening `/vote/[roomCode]` in a second tab works offline;
   * pass `false` for pure synchronous in-memory Vitest runs.
   */
  readonly useBroadcastChannel?: boolean;
  readonly minPublishIntervalMs?: number;
  readonly now?: () => number;
}

interface RoomBusEntry {
  readonly voteListeners: Set<(vote: VoteSubmission) => void>;
  readonly joinListeners: Set<(event: VoterJoinEvent) => void>;
  readonly stateListeners: Set<(snapshot: RoomStateSnapshot) => void>;
}

/**
 * In-Memory / Demo Adapter for the RoomTransport seam.
 * Supports deterministic synchronous testing in Vitest (`useBroadcastChannel: false`)
 * and live cross-tab Host Screen <-> Voter browser demos via BroadcastChannel (`useBroadcastChannel: true`).
 */
export function createInMemoryRoomTransport(
  options: InMemoryRoomTransportOptions = {}
): RoomTransport {
  const minPublishIntervalMs =
    options.minPublishIntervalMs ?? HOST_PUBLISH_MIN_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());
  const useBroadcastChannel =
    options.useBroadcastChannel ?? typeof BroadcastChannel !== 'undefined';

  const rooms = new Map<string, RoomBusEntry>();

  const getOrCreateBus = (code: string): RoomBusEntry => {
    let entry = rooms.get(code);
    if (!entry) {
      entry = {
        voteListeners: new Set(),
        joinListeners: new Set(),
        stateListeners: new Set(),
      };
      rooms.set(code, entry);
    }
    return entry;
  };

  const cleanupBusIfEmpty = (code: string): void => {
    const entry = rooms.get(code);
    if (
      entry &&
      entry.voteListeners.size === 0 &&
      entry.joinListeners.size === 0 &&
      entry.stateListeners.size === 0
    ) {
      rooms.delete(code);
    }
  };

  const createBroadcastBridge = (code: string): BroadcastChannel | null => {
    if (!useBroadcastChannel || typeof BroadcastChannel === 'undefined') {
      return null;
    }
    try {
      return new BroadcastChannel(`stage-lab:zombie-vote:${code}`);
    } catch {
      return null;
    }
  };

  return {
    mode: 'demo',

    openHostRoom(rawRoomCode: string): HostRoomChannel {
      const roomCode = normalizeRoomCode(rawRoomCode);
      const bus = getOrCreateBus(roomCode);
      const statusListeners = new Set<(status: RoomConnectionStatus) => void>();
      const localVoteListeners = new Set<(vote: VoteSubmission) => void>();
      const localJoinListeners = new Set<(event: VoterJoinEvent) => void>();

      let status: RoomConnectionStatus = 'offline-demo';
      let disconnected = false;
      let lastPublishedAtMs = Number.NEGATIVE_INFINITY;

      const emitVote = (vote: VoteSubmission) => {
        if (disconnected) return;
        for (const listener of localVoteListeners) {
          listener(vote);
        }
      };

      const emitJoin = (event: VoterJoinEvent) => {
        if (disconnected) return;
        for (const listener of localJoinListeners) {
          listener(event);
        }
      };

      bus.voteListeners.add(emitVote);
      bus.joinListeners.add(emitJoin);

      const bc = createBroadcastBridge(roomCode);
      if (bc) {
        bc.onmessage = (event: MessageEvent<WireMessage>) => {
          const data = event.data;
          if (!data || typeof data !== 'object') return;
          if (data.type === 'vote') {
            emitVote(data.payload);
          } else if (data.type === 'join') {
            emitJoin(data.payload);
          }
        };
      }

      const setStatus = (next: RoomConnectionStatus) => {
        if (status === next) return;
        status = next;
        for (const listener of statusListeners) {
          listener(next);
        }
      };

      return {
        roomCode,
        mode: 'demo',
        getStatus: () => status,
        onStatusChange(listener) {
          statusListeners.add(listener);
          return () => {
            statusListeners.delete(listener);
          };
        },
        onVote(listener) {
          localVoteListeners.add(listener);
          return () => {
            localVoteListeners.delete(listener);
          };
        },
        onVoterJoin(listener) {
          localJoinListeners.add(listener);
          return () => {
            localJoinListeners.delete(listener);
          };
        },
        publishState(snapshot: RoomStateSnapshot, publishOptions?: PublishStateOptions) {
          if (disconnected) return;
          const timestamp = now();
          const immediate = Boolean(publishOptions?.immediate);
          if (!immediate && timestamp - lastPublishedAtMs < minPublishIntervalMs) {
            return;
          }
          lastPublishedAtMs = timestamp;

          for (const listener of bus.stateListeners) {
            listener(snapshot);
          }
          if (bc) {
            try {
              const msg: WireMessage = { type: 'state', payload: snapshot };
              bc.postMessage(msg);
            } catch {
              // Ignore closed BroadcastChannel errors during teardown.
            }
          }
        },
        async disconnect() {
          if (disconnected) return;
          disconnected = true;
          bus.voteListeners.delete(emitVote);
          bus.joinListeners.delete(emitJoin);
          localVoteListeners.clear();
          localJoinListeners.clear();
          if (bc) {
            bc.onmessage = null;
            bc.close();
          }
          cleanupBusIfEmpty(roomCode);
          setStatus('disconnected');
          statusListeners.clear();
        },
      };
    },

    joinVoterRoom(rawRoomCode: string, voterId: string): VoterRoomChannel {
      const roomCode = normalizeRoomCode(rawRoomCode);
      const bus = getOrCreateBus(roomCode);
      const statusListeners = new Set<(status: RoomConnectionStatus) => void>();
      const localStateListeners = new Set<(snapshot: RoomStateSnapshot) => void>();

      let status: RoomConnectionStatus = 'offline-demo';
      let disconnected = false;

      const emitState = (snapshot: RoomStateSnapshot) => {
        if (disconnected) return;
        for (const listener of localStateListeners) {
          listener(snapshot);
        }
      };

      bus.stateListeners.add(emitState);

      const bc = createBroadcastBridge(roomCode);
      if (bc) {
        bc.onmessage = (event: MessageEvent<WireMessage>) => {
          const data = event.data;
          if (!data || typeof data !== 'object') return;
          if (data.type === 'state') {
            emitState(data.payload);
          }
        };
      }

      const setStatus = (next: RoomConnectionStatus) => {
        if (status === next) return;
        status = next;
        for (const listener of statusListeners) {
          listener(next);
        }
      };

      return {
        roomCode,
        voterId,
        mode: 'demo',
        getStatus: () => status,
        onStatusChange(listener) {
          statusListeners.add(listener);
          return () => {
            statusListeners.delete(listener);
          };
        },
        onState(listener) {
          localStateListeners.add(listener);
          return () => {
            localStateListeners.delete(listener);
          };
        },
        announceJoin() {
          if (disconnected) return;
          const payload: VoterJoinEvent = {
            voterId,
            joinedAtMs: now(),
          };
          for (const listener of bus.joinListeners) {
            listener(payload);
          }
          if (bc) {
            try {
              const msg: WireMessage = { type: 'join', payload };
              bc.postMessage(msg);
            } catch {
              // Ignore closed channel errors.
            }
          }
        },
        castVote(windowId: string, choiceId: ChoiceId) {
          if (disconnected) return;
          const payload: VoteSubmission = {
            voterId,
            windowId,
            choiceId,
            sentAtMs: now(),
          };
          for (const listener of bus.voteListeners) {
            listener(payload);
          }
          if (bc) {
            try {
              const msg: WireMessage = { type: 'vote', payload };
              bc.postMessage(msg);
            } catch {
              // Ignore closed channel errors.
            }
          }
        },
        async disconnect() {
          if (disconnected) return;
          disconnected = true;
          bus.stateListeners.delete(emitState);
          localStateListeners.clear();
          if (bc) {
            bc.onmessage = null;
            bc.close();
          }
          cleanupBusIfEmpty(roomCode);
          setStatus('disconnected');
          statusListeners.clear();
        },
      };
    },
  };
}

export type RealtimeTransportFactory = () => RoomTransport | null;

let registeredRealtimeFactory: RealtimeTransportFactory | null = null;
let sharedBrowserDemoTransport: RoomTransport | null = null;

/**
 * Extension point for Ticket #5 (Supabase Realtime Broadcast Adapter).
 * Returning null falls back seamlessly to the built-in Offline/Demo Adapter.
 */
export function registerRealtimeTransportFactory(
  factory: RealtimeTransportFactory | null
): void {
  registeredRealtimeFactory = factory;
}

export function getRegisteredRealtimeTransportFactory(): RealtimeTransportFactory | null {
  return registeredRealtimeFactory;
}

export interface CreateRoomTransportOptions {
  readonly preferRealtime?: boolean;
}

export function createRoomTransport(
  options: CreateRoomTransportOptions = {}
): RoomTransport {
  if (options.preferRealtime !== false && registeredRealtimeFactory) {
    const realtime = registeredRealtimeFactory();
    if (realtime) {
      return realtime;
    }
  }
  if (!sharedBrowserDemoTransport) {
    sharedBrowserDemoTransport = createInMemoryRoomTransport({
      useBroadcastChannel: typeof BroadcastChannel !== 'undefined',
    });
  }
  return sharedBrowserDemoTransport;
}
