import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertNoEmojis } from '@/lib/emoji';
import type {
  SupabaseRealtimeChannelLike,
  SupabaseRealtimeClientLike,
  SupabaseSubscribeStatus,
} from '@/lib/zombie-vote/supabase-transport';
import {
  getActiveRealtimeProbe,
  resetRealtimeProbe,
} from './realtime-probe';
import {
  createSupabaseRealtimeProbe,
  registerSupabaseRealtimeProbe,
} from './supabase-realtime-probe';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://stage-lab.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-public-key',
};

interface FakeClientControl {
  readonly client: SupabaseRealtimeClientLike;
  readonly removed: SupabaseRealtimeChannelLike[];
  readonly topics: string[];
}

function createFakeClient(behavior: {
  status?: SupabaseSubscribeStatus;
  echo?: boolean;
  echoDelayMs?: () => void;
  rejectSend?: boolean;
}): FakeClientControl {
  const removed: SupabaseRealtimeChannelLike[] = [];
  const topics: string[] = [];
  const client: SupabaseRealtimeClientLike = {
    channel(name) {
      topics.push(name);
      let listener: ((e: { event: string; payload?: unknown }) => void) | null = null;
      const channel: SupabaseRealtimeChannelLike = {
        on(_type, _filter, cb) {
          listener = cb;
          return channel;
        },
        subscribe(cb) {
          cb?.(behavior.status ?? 'SUBSCRIBED');
          return channel;
        },
        async send(message) {
          if (behavior.rejectSend) throw new Error('send failed');
          behavior.echoDelayMs?.();
          if (behavior.echo !== false) {
            listener?.({ event: message.event, payload: message.payload });
          }
          return 'ok';
        },
      };
      return channel;
    },
    async removeChannel(channel) {
      removed.push(channel);
      return 'ok';
    },
  };
  return { client, removed, topics };
}

afterEach(() => {
  resetRealtimeProbe();
  vi.useRealTimers();
});

describe('Supabase Realtime ping probe for /ipad-check', () => {
  it('reports a Thai skipped/not-configured status without touching the network when env is missing', async () => {
    const createClient = vi.fn();
    const probe = createSupabaseRealtimeProbe({ env: {}, createClient });
    expect(probe.isConfigured()).toBe(false);
    const result = await probe.ping();
    expect(result.status).toBe('unconfigured');
    expect(result.latencyMs).toBeNull();
    expect(result.detail).toMatch(/[\u0E00-\u0E7F]/);
    assertNoEmojis(result.detail, 'supabase probe detail');
    expect(createClient).not.toHaveBeenCalled();
  });

  it('measures Broadcast round-trip latency, passes, and removes its throw-away channel', async () => {
    let t = 1_000;
    const control = createFakeClient({
      echoDelayMs: () => {
        t += 42;
      },
    });
    const probe = createSupabaseRealtimeProbe({
      env: ENV,
      createClient: () => control.client,
      now: () => t,
      createProbeId: () => 'p1',
    });
    expect(probe.isConfigured()).toBe(true);
    const result = await probe.ping();
    expect(result.status).toBe('ok');
    expect(result.latencyMs).toBe(42);
    expect(control.topics).toEqual(['stage-lab:probe:p1']);
    expect(control.removed).toHaveLength(1);
    assertNoEmojis(result.detail, 'supabase probe detail');
  });

  it('flags slow round trips as degraded', async () => {
    let t = 0;
    const control = createFakeClient({
      echoDelayMs: () => {
        t += 1500;
      },
    });
    const probe = createSupabaseRealtimeProbe({
      env: ENV,
      createClient: () => control.client,
      now: () => t,
    });
    const result = await probe.ping();
    expect(result.status).toBe('degraded');
    expect(result.latencyMs).toBe(1500);
  });

  it('fails fast on channel errors and send failures, and always cleans up', async () => {
    const errored = createFakeClient({ status: 'CHANNEL_ERROR' });
    const r1 = await createSupabaseRealtimeProbe({
      env: ENV,
      createClient: () => errored.client,
    }).ping();
    expect(r1.status).toBe('error');
    expect(errored.removed).toHaveLength(1);

    const rejected = createFakeClient({ rejectSend: true });
    const r2 = await createSupabaseRealtimeProbe({
      env: ENV,
      createClient: () => rejected.client,
    }).ping();
    expect(r2.status).toBe('error');
    expect(rejected.removed).toHaveLength(1);
  });

  it('times out when no echo arrives', async () => {
    vi.useFakeTimers();
    const control = createFakeClient({ echo: false });
    const probe = createSupabaseRealtimeProbe({
      env: ENV,
      createClient: () => control.client,
      timeoutMs: 3000,
    });
    const pending = probe.ping();
    await vi.advanceTimersByTimeAsync(3000);
    const result = await pending;
    expect(result.status).toBe('error');
    expect(result.detail).toMatch(/[\u0E00-\u0E7F]/);
    expect(control.removed).toHaveLength(1);
  });

  it('honours an already aborted signal', async () => {
    const createClient = vi.fn();
    const controller = new AbortController();
    controller.abort();
    const result = await createSupabaseRealtimeProbe({
      env: ENV,
      createClient,
    }).ping(controller.signal);
    expect(result.status).toBe('error');
    expect(createClient).not.toHaveBeenCalled();
  });

  it('plugs into the shared diagnostic hook via registerRealtimeProbe', () => {
    const unregister = registerSupabaseRealtimeProbe({ env: ENV });
    expect(getActiveRealtimeProbe().isConfigured()).toBe(true);
    unregister();
    expect(getActiveRealtimeProbe().provider).toBe('Supabase Realtime');
  });
});
