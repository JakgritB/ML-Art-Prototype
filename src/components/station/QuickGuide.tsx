'use client';

import { Play, Sparkles, X } from 'lucide-react';
import type { StationDefinition, StationId } from '@/lib/stations';

interface GuideTile {
  readonly id: string;
  readonly labelTh: string;
  readonly svg: React.ReactNode;
}

function getGuideTiles(stationId: StationId, accentHex: string): readonly GuideTile[] {
  switch (stationId) {
    case 'zombie-vote':
      return [
        {
          id: 'strike',
          labelTh: 'ชกหรือเตะซอมบี้',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="22" cy="18" r="6" fill="none" stroke="currentColor" strokeWidth="2.5" />
              <path d="M22 24v16M22 30l14-4M22 40l-7 13M22 40l9 12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <path d="M40 22l7-4M41 27l9 0M40 32l7 4" stroke={accentHex} strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          ),
        },
        {
          id: 'qr',
          labelTh: 'สแกน QR โหวต',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <rect x="12" y="12" width="16" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="2.5" />
              <rect x="36" y="12" width="16" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="2.5" />
              <rect x="12" y="36" width="16" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="2.5" />
              <rect x="17" y="17" width="6" height="6" fill={accentHex} />
              <rect x="41" y="17" width="6" height="6" fill="currentColor" />
              <rect x="17" y="41" width="6" height="6" fill="currentColor" />
              <path d="M36 38h8v6h8M44 48v4h8" stroke={accentHex} strokeWidth="2.5" strokeLinecap="round" fill="none" />
            </svg>
          ),
        },
        {
          id: 'branch',
          labelTh: 'เลือกทาง 3 องก์',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="14" cy="32" r="5" fill={accentHex} />
              <path d="M19 32h11l12-14h8M30 32l12 14h8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <circle cx="52" cy="18" r="4" fill="none" stroke={accentHex} strokeWidth="2.5" />
              <circle cx="52" cy="46" r="4" fill="none" stroke="currentColor" strokeWidth="2.5" />
            </svg>
          ),
        },
      ];

    case 'superpower':
      return [
        {
          id: 'orb',
          labelTh: 'แบมือ · ลูกพลัง',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="32" cy="20" r="10" fill={accentHex} fillOpacity="0.25" stroke={accentHex} strokeWidth="2.5" />
              <circle cx="32" cy="20" r="4" fill={accentHex} />
              <path d="M18 48c0-7 6-11 14-11s14 4 14 11" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <path d="M22 44v-7M28 42v-8M36 42v-8M42 44v-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          ),
        },
        {
          id: 'trail',
          labelTh: 'ชูนิ้ว · เส้นแสง',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <path d="M10 24c10-12 22 10 34-6" stroke={accentHex} strokeWidth="3" strokeLinecap="round" fill="none" />
              <circle cx="44" cy="18" r="3.5" fill={accentHex} />
              <path d="M44 26v18M38 44h12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          ),
        },
        {
          id: 'burst',
          labelTh: 'กำแล้วแบ · ระเบิด',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="32" cy="32" r="18" fill="none" stroke={accentHex} strokeWidth="2" strokeDasharray="4 4" />
              <circle cx="32" cy="32" r="9" fill="none" stroke="currentColor" strokeWidth="2.5" />
              <path d="M32 8v6M32 50v6M8 32h6M50 32h6" stroke={accentHex} strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          ),
        },
        {
          id: 'arc',
          labelTh: 'สองมือ · สายฟ้า',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="13" cy="32" r="6" fill="none" stroke="currentColor" strokeWidth="2.5" />
              <circle cx="51" cy="32" r="6" fill="none" stroke="currentColor" strokeWidth="2.5" />
              <path d="M19 32l7-7 6 12 6-10 7 5" stroke={accentHex} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          ),
        },
      ];

    case 'voice':
      return [
        {
          id: 'whisper',
          labelTh: 'กระซิบ · ละออง',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="20" cy="24" r="3" fill={accentHex} />
              <circle cx="34" cy="18" r="4" fill={accentHex} fillOpacity="0.7" />
              <circle cx="44" cy="32" r="3" fill="currentColor" />
              <circle cx="26" cy="40" r="2.5" fill="currentColor" />
              <circle cx="38" cy="44" r="3.5" fill={accentHex} fillOpacity="0.85" />
            </svg>
          ),
        },
        {
          id: 'pitch',
          labelTh: 'ร้อง · เปลี่ยนสี',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <path d="M8 34c8-16 16 16 24 0s16-16 24 0" stroke={accentHex} strokeWidth="3" strokeLinecap="round" fill="none" />
              <path d="M8 42c8-10 16 10 24 0s16-10 24 0" stroke="currentColor" strokeWidth="2" strokeOpacity="0.6" strokeLinecap="round" fill="none" />
            </svg>
          ),
        },
        {
          id: 'shout',
          labelTh: 'ตะโกน · กระแทก',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="32" cy="32" r="8" fill={accentHex} fillOpacity="0.3" stroke={accentHex} strokeWidth="2.5" />
              <circle cx="32" cy="32" r="16" fill="none" stroke={accentHex} strokeWidth="2" strokeOpacity="0.75" />
              <circle cx="32" cy="32" r="23" fill="none" stroke="currentColor" strokeWidth="1.8" strokeOpacity="0.45" />
            </svg>
          ),
        },
        {
          id: 'clap',
          labelTh: 'ปรบมือ · ประกาย',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <path d="M32 10v10M32 44v10M10 32h10M44 32h10M17 17l7 7M40 40l7 7M47 17l-7 7M24 40l-7 7" stroke={accentHex} strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="32" cy="32" r="5" fill="currentColor" />
            </svg>
          ),
        },
      ];

    case 'rebel-shadow':
      return [
        {
          id: 'opposite',
          labelTh: 'เดินสวนทาง',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="20" cy="20" r="5" fill="currentColor" />
              <path d="M20 27v16M13 36l-6 0" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="44" cy="20" r="5" fill="none" stroke={accentHex} strokeWidth="2.5" />
              <path d="M44 27v16M51 36l6 0" stroke={accentHex} strokeWidth="2.5" strokeLinecap="round" />
              <path d="M28 32h8" stroke="currentColor" strokeWidth="2" strokeDasharray="3 3" />
            </svg>
          ),
        },
        {
          id: 'delay',
          labelTh: 'ดีเลย์กบฏ',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="24" cy="28" r="10" fill="none" stroke={accentHex} strokeWidth="2.2" strokeOpacity="0.45" />
              <circle cx="36" cy="28" r="10" fill="none" stroke={accentHex} strokeWidth="2.5" />
              <path d="M36 22v6l4 3" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          ),
        },
        {
          id: 'freeze',
          labelTh: 'แช่แข็งหลุดร่าง',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <rect x="14" y="16" width="16" height="32" rx="8" fill="none" stroke={accentHex} strokeWidth="2.5" strokeDasharray="4 3" />
              <rect x="36" y="16" width="16" height="32" rx="8" fill="none" stroke="currentColor" strokeWidth="2.5" />
              <path d="M31 32h4" stroke={accentHex} strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          ),
        },
      ];

    case 'avatar':
      return [
        {
          id: 'pose',
          labelTh: 'ยืนเต็มตัวหน้ากล้อง',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="32" cy="14" r="5.5" fill="none" stroke={accentHex} strokeWidth="2.5" />
              <path d="M32 20v18M18 26l14 4 14-4M32 38l-9 15M32 38l9 15" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <circle cx="18" cy="26" r="2.5" fill={accentHex} />
              <circle cx="46" cy="26" r="2.5" fill={accentHex} />
            </svg>
          ),
        },
        {
          id: 'styles',
          labelTh: 'สลับ 3 สไตล์',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <circle cx="18" cy="32" r="8" fill="none" stroke="currentColor" strokeWidth="2.2" />
              <circle cx="32" cy="32" r="9" fill={accentHex} fillOpacity="0.22" stroke={accentHex} strokeWidth="2.5" />
              <circle cx="46" cy="32" r="8" fill="none" stroke="currentColor" strokeWidth="2.2" />
            </svg>
          ),
        },
        {
          id: 'place',
          labelTh: 'ตั้งค่าขนาด-ตำแหน่ง',
          svg: (
            <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
              <path d="M32 10v44M10 32h44" stroke="currentColor" strokeWidth="2" strokeOpacity="0.45" strokeLinecap="round" />
              <path d="M26 16l6-6 6 6M26 48l6 6 6-6M16 26l-6 6 6 6M48 26l6 6-6 6" stroke={accentHex} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          ),
        },
      ];
  }
}

export interface QuickGuideProps {
  readonly station: StationDefinition;
  readonly mode: 'entry' | 'overlay';
  readonly onDismiss: () => void;
}

export function QuickGuide({ station, mode, onDismiss }: QuickGuideProps) {
  const tiles = getGuideTiles(station.id, station.accentHex);
  const isEntry = mode === 'entry';

  return (
    <div
      role="dialog"
      aria-label="วิธีเล่น"
      data-quick-guide-mode={mode}
      className={
        isEntry
          ? 'pointer-events-none fixed inset-0 z-10 flex items-center justify-center bg-[#08090d]/72 px-4 backdrop-blur-sm'
          : 'fixed inset-0 z-30 flex items-center justify-center bg-[#08090d]/84 px-4 backdrop-blur-md'
      }
      onClick={(e) => {
        if (!isEntry && e.target === e.currentTarget) {
          onDismiss();
        }
      }}
    >
      <div className="pointer-events-auto relative flex w-full max-w-lg flex-col gap-5 rounded-3xl border border-white/15 bg-[#10121a]/95 p-6 text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex flex-col gap-0.5">
            <span
              className="text-[11px] font-medium tracking-[0.22em] uppercase"
              style={{ color: station.accentHex }}
            >
              {station.subtitleEn}
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              {station.titleTh}
            </h1>
          </div>

          <button
            type="button"
            aria-label="ปิดวิธีเล่น"
            onClick={onDismiss}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-zinc-200 transition hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div
          className={`grid gap-3 ${
            tiles.length === 4 ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          {tiles.map((tile) => (
            <div
              key={tile.id}
              className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-4 text-center"
            >
              <div className="text-zinc-100">{tile.svg}</div>
              <span className="text-xs font-medium text-zinc-200">
                {tile.labelTh}
              </span>
            </div>
          ))}
        </div>

        {!isEntry && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <Sparkles
              className="mt-0.5 h-4 w-4 shrink-0 text-sky-400"
              aria-hidden="true"
            />
            <span className="text-xs leading-relaxed text-zinc-300">
              {station.stageIdeaTh}
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex min-h-13 w-full items-center justify-center gap-2.5 rounded-full bg-white px-6 py-3 text-base font-semibold text-zinc-950 shadow-[0_0_28px_rgba(255,255,255,0.18)] transition hover:bg-zinc-100 active:scale-[0.98]"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          <span>{isEntry ? station.startActionLabel : 'เล่นต่อ'}</span>
        </button>
      </div>
    </div>
  );
}
