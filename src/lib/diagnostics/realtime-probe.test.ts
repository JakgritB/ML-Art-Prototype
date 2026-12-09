import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertNoEmojis } from '@/lib/emoji';
import {
  createPlaceholderRealtimeProbe,
  getActiveRealtimeProbe,
  registerRealtimeProbe,
  resetRealtimeProbe,
  type RealtimeProbeAdapter,
} from './realtime-probe';

afterEach(() => {
  resetRealtimeProbe();
});

describe('Realtime Probe Hook — Diagnostics Seam (Ticket #5 slot)', () => {
  it('defaults to a safe unconfigured placeholder probe with zero emojis', async () => {
    const probe = createPlaceholderRealtimeProbe({
      hasSupabaseEnv: () => false,
    });
    expect(probe.provider).toBe('Supabase Realtime');
    expect(probe.isConfigured()).toBe(false);

    const result = await probe.ping();
    expect(result.status).toBe('unconfigured');
    expect(result.latencyMs).toBeNull();
    expect(result.provider).toBe('Supabase Realtime');
    expect(result.detail.length).toBeGreaterThan(0);
    assertNoEmojis(result.detail, 'realtime probe detail');
  });

  it('allows Ticket #5 to register a live Realtime probe adapter and cleanly restore the previous probe on unregister', async () => {
    const livePing = vi.fn().mockResolvedValue({
      status: 'ok' as const,
      provider: 'Supabase Realtime Broadcast',
      latencyMs: 42,
      detail: 'Broadcast round-trip verified',
      checkedAtIso: '2026-12-08T12:00:00.000Z',
    });

    const liveAdapter: RealtimeProbeAdapter = {
      provider: 'Supabase Realtime Broadcast',
      isConfigured: () => true,
      ping: livePing,
    };

    const unregister = registerRealtimeProbe(liveAdapter);
    expect(getActiveRealtimeProbe()).toBe(liveAdapter);

    const result = await getActiveRealtimeProbe().ping();
    expect(livePing).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      status: 'ok',
      latencyMs: 42,
      provider: 'Supabase Realtime Broadcast',
    });

    unregister();
    expect(getActiveRealtimeProbe()).not.toBe(liveAdapter);
    expect(getActiveRealtimeProbe().provider).toBe('Supabase Realtime');
  });
});
