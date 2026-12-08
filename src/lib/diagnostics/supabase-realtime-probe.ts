import {
  createSupabaseBrowserClient,
  readSupabaseConfig,
  type SupabaseConfig,
  type SupabaseEnvLike,
  type SupabaseRealtimeChannelLike,
  type SupabaseRealtimeClientLike,
} from '@/lib/zombie-vote/supabase-transport';
import {
  registerRealtimeProbe,
  type RealtimeProbeAdapter,
  type RealtimeProbeResult,
} from './realtime-probe';

export const SUPABASE_PROBE_PROVIDER = 'Supabase Realtime';
export const SUPABASE_PROBE_TIMEOUT_MS = 6000;
export const SUPABASE_PROBE_DEGRADED_LATENCY_MS = 800;

const PROBE_TOPIC_PREFIX = 'stage-lab:probe:';
const PROBE_EVENT = 'ping';

export interface SupabaseRealtimeProbeOptions {
  readonly env?: SupabaseEnvLike;
  readonly createClient?: (config: SupabaseConfig) => SupabaseRealtimeClientLike;
  readonly timeoutMs?: number;
  readonly degradedLatencyMs?: number;
  readonly now?: () => number;
  readonly createProbeId?: () => string;
}

function defaultProbeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Live Realtime Broadcast round-trip probe: subscribes to a throw-away channel
 * with `self: true`, sends a ping, and measures the time until it echoes back.
 */
export function createSupabaseRealtimeProbe(
  options: SupabaseRealtimeProbeOptions = {}
): RealtimeProbeAdapter {
  const now = options.now ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? SUPABASE_PROBE_TIMEOUT_MS;
  const degradedLatencyMs =
    options.degradedLatencyMs ?? SUPABASE_PROBE_DEGRADED_LATENCY_MS;
  const createProbeId = options.createProbeId ?? defaultProbeId;
  const clientFactory = options.createClient ?? createSupabaseBrowserClient;

  const result = (
    status: RealtimeProbeResult['status'],
    detail: string,
    latencyMs: number | null = null
  ): RealtimeProbeResult => ({
    status,
    provider: SUPABASE_PROBE_PROVIDER,
    latencyMs,
    detail,
    checkedAtIso: new Date().toISOString(),
  });

  return {
    provider: SUPABASE_PROBE_PROVIDER,
    isConfigured: () => readSupabaseConfig(options.env) !== null,
    async ping(signal?: AbortSignal): Promise<RealtimeProbeResult> {
      if (signal?.aborted) {
        return result('error', 'ยกเลิกการทดสอบการเชื่อมต่อ Realtime');
      }
      const config = readSupabaseConfig(options.env);
      if (!config) {
        return result(
          'unconfigured',
          'ข้ามการทดสอบ: ยังไม่ได้ตั้งค่า NEXT_PUBLIC_SUPABASE_URL / ANON_KEY (ใช้โหมดออฟไลน์)'
        );
      }

      let client: SupabaseRealtimeClientLike;
      try {
        client = clientFactory(config);
      } catch {
        return result('error', 'สร้างการเชื่อมต่อ Supabase ไม่สำเร็จ');
      }

      return new Promise<RealtimeProbeResult>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let channel: SupabaseRealtimeChannelLike | null = null;
        let sentAtMs: number | null = null;
        const probeId = createProbeId();

        const finish = (value: RealtimeProbeResult) => {
          if (settled) return;
          settled = true;
          if (timer !== null) clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          if (channel) {
            void client.removeChannel(channel).catch(() => {});
          }
          resolve(value);
        };
        const onAbort = () =>
          finish(result('error', 'ยกเลิกการทดสอบการเชื่อมต่อ Realtime'));

        signal?.addEventListener('abort', onAbort);
        timer = setTimeout(() => {
          finish(
            result(
              'error',
              `หมดเวลา ${Math.round(timeoutMs / 1000)} วินาที: เชื่อมต่อ WebSocket ไม่ได้ ตรวจสอบ Wi-Fi`
            )
          );
        }, timeoutMs);

        try {
          channel = client.channel(`${PROBE_TOPIC_PREFIX}${probeId}`, {
            config: { broadcast: { self: true, ack: false } },
          });
          channel
            .on('broadcast', { event: PROBE_EVENT }, (envelope) => {
              const payload = envelope.payload as { probeId?: unknown } | undefined;
              if (!payload || payload.probeId !== probeId || sentAtMs === null) return;
              const latencyMs = Math.max(0, Math.round(now() - sentAtMs));
              if (latencyMs > degradedLatencyMs) {
                finish(result('degraded', `ตอบกลับช้า ${latencyMs} ms`, latencyMs));
              } else {
                finish(result('ok', `ส่ง-รับ Broadcast สำเร็จ ${latencyMs} ms`, latencyMs));
              }
            })
            .subscribe((status, err) => {
              if (settled) return;
              if (status === 'SUBSCRIBED') {
                sentAtMs = now();
                void channel
                  ?.send({
                    type: 'broadcast',
                    event: PROBE_EVENT,
                    payload: { probeId },
                  })
                  .catch(() => {
                    finish(result('error', 'ส่ง Broadcast ไม่สำเร็จ'));
                  });
              } else if (
                status === 'CHANNEL_ERROR' ||
                status === 'TIMED_OUT' ||
                status === 'CLOSED'
              ) {
                finish(
                  result(
                    'error',
                    err?.message
                      ? `เชื่อมต่อไม่สำเร็จ: ${err.message}`
                      : `เชื่อมต่อ Realtime ไม่สำเร็จ (${status})`
                  )
                );
              }
            });
        } catch {
          finish(result('error', 'เปิดช่อง Realtime ไม่สำเร็จ'));
        }
      });
    },
  };
}

let registeredUnregister: (() => void) | null = null;

/** Registers the live Supabase probe with the shared `/ipad-check` diagnostic hook. */
export function registerSupabaseRealtimeProbe(
  options: SupabaseRealtimeProbeOptions = {}
): () => void {
  const unregister = registerRealtimeProbe(createSupabaseRealtimeProbe(options));
  return () => {
    unregister();
    registeredUnregister = null;
  };
}

/** Idempotent auto-registration used by the `/ipad-check` dashboard. */
export function ensureSupabaseRealtimeProbeRegistered(): void {
  if (registeredUnregister) return;
  registeredUnregister = registerSupabaseRealtimeProbe();
}
