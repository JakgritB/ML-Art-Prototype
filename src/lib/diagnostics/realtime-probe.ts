export type RealtimeProbeStatus =
  | 'unconfigured'
  | 'ok'
  | 'degraded'
  | 'error';

export interface RealtimeProbeResult {
  readonly status: RealtimeProbeStatus;
  readonly provider: string;
  readonly latencyMs: number | null;
  readonly detail: string;
  readonly checkedAtIso: string;
}

export interface RealtimeProbeAdapter {
  readonly provider: string;
  isConfigured(): boolean;
  ping(signal?: AbortSignal): Promise<RealtimeProbeResult>;
}

export interface PlaceholderRealtimeProbeOptions {
  hasSupabaseEnv?: () => boolean;
}

function defaultHasSupabaseEnv(): boolean {
  const url =
    typeof process !== 'undefined'
      ? process.env?.NEXT_PUBLIC_SUPABASE_URL
      : undefined;
  const key =
    typeof process !== 'undefined'
      ? process.env?.NEXT_PUBLIC_SUPABASE_ANON_KEY
      : undefined;
  return Boolean(url && key);
}

export function createPlaceholderRealtimeProbe(
  options: PlaceholderRealtimeProbeOptions = {}
): RealtimeProbeAdapter {
  const hasSupabaseEnv = options.hasSupabaseEnv ?? defaultHasSupabaseEnv;

  return {
    provider: 'Supabase Realtime',
    isConfigured: () => hasSupabaseEnv(),
    async ping(signal?: AbortSignal): Promise<RealtimeProbeResult> {
      if (signal?.aborted) {
        return {
          status: 'error',
          provider: 'Supabase Realtime',
          latencyMs: null,
          detail: 'ยกเลิกการทดสอบการเชื่อมต่อ Realtime',
          checkedAtIso: new Date().toISOString(),
        };
      }

      if (hasSupabaseEnv()) {
        return {
          status: 'unconfigured',
          provider: 'Supabase Realtime',
          latencyMs: null,
          detail:
            'พบคีย์ Supabase ในระบบแล้ว รอการเชื่อมต่อตัวทดสอบ Broadcast จริง',
          checkedAtIso: new Date().toISOString(),
        };
      }

      return {
        status: 'unconfigured',
        provider: 'Supabase Realtime',
        latencyMs: null,
        detail:
          'ยังไม่ได้ตั้งค่า NEXT_PUBLIC_SUPABASE_URL / ANON_KEY (โหมดออฟไลน์พร้อมใช้งาน)',
        checkedAtIso: new Date().toISOString(),
      };
    },
  };
}

let activeProbe: RealtimeProbeAdapter = createPlaceholderRealtimeProbe();

export function getActiveRealtimeProbe(): RealtimeProbeAdapter {
  return activeProbe;
}

export function registerRealtimeProbe(
  adapter: RealtimeProbeAdapter
): () => void {
  const previous = activeProbe;
  activeProbe = adapter;
  return () => {
    if (activeProbe === adapter) {
      activeProbe = previous;
    }
  };
}

export function resetRealtimeProbe(): void {
  activeProbe = createPlaceholderRealtimeProbe();
}
