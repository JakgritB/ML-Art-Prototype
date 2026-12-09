'use client';

import { CheckCircle2, Clock, Heart, Radio } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChoiceArt, EndingArt } from '@/components/zombie-vote/ChoiceArt';
import { ENDING_METADATA } from '@/lib/zombie-vote/engine';
import {
  createRoomTransport,
  getOrCreateVoterId,
  normalizeRoomCode,
  type RoomConnectionStatus,
  type RoomTransport,
  type VoterRoomChannel,
} from '@/lib/zombie-vote/room-transport';
import { ensureSupabaseRoomTransportRegistered } from '@/lib/zombie-vote/supabase-transport';
import type { ChoiceId, RoomStateSnapshot } from '@/lib/zombie-vote/types';

export interface VoterScreenProps {
  roomCode: string;
  voterId?: string;
  transport?: RoomTransport;
}

function getChoiceCardStyle(choiceId: ChoiceId, isSelected: boolean): string {
  if (isSelected) {
    return 'border-emerald-400 bg-emerald-500/18 text-white shadow-[0_0_28px_rgba(16,185,129,0.25)]';
  }
  switch (choiceId) {
    case 'rooftop':
    case 'laser':
      return 'border-sky-400/30 bg-[#101522] text-white hover:border-sky-400/70 hover:bg-[#141d2e]';
    case 'underground':
    case 'breach':
      return 'border-amber-400/30 bg-[#1a140e] text-white hover:border-amber-400/70 hover:bg-[#241b12]';
    case 'shield':
      return 'border-emerald-400/30 bg-[#0e1b17] text-white hover:border-emerald-400/70 hover:bg-[#122620]';
    case 'swarm':
    case 'flare':
      return 'border-rose-400/35 bg-[#1d1014] text-white hover:border-rose-400/75 hover:bg-[#2a141a]';
  }
}

/**
 * Silent Mobile Voter UI (`/vote/[roomCode]`).
 * Strictly zero audio output, zero login prompt, zero emojis, minimal 2-4 Thai word cards.
 */
export function VoterScreen({
  roomCode: rawRoomCode,
  voterId: injectedVoterId,
  transport: injectedTransport,
}: VoterScreenProps) {
  const roomCode = normalizeRoomCode(rawRoomCode);
  const [snapshot, setSnapshot] = useState<RoomStateSnapshot | null>(null);
  const [status, setStatus] = useState<RoomConnectionStatus>('connecting');
  const [votedByWindow, setVotedByWindow] = useState<Record<string, ChoiceId>>({});

  const channelRef = useRef<VoterRoomChannel | null>(null);
  const hasSnapshotRef = useRef(false);

  useEffect(() => {
    hasSnapshotRef.current = snapshot !== null;
  }, [snapshot]);

  useEffect(() => {
    const resolvedVoterId = injectedVoterId ?? getOrCreateVoterId();
    if (!injectedTransport) {
      ensureSupabaseRoomTransportRegistered();
    }
    const transport = injectedTransport ?? createRoomTransport();
    const channel = transport.joinVoterRoom(roomCode, resolvedVoterId);
    channelRef.current = channel;
    setStatus(channel.getStatus());

    const unsubState = channel.onState((nextSnapshot) => {
      setSnapshot(nextSnapshot);
    });
    const unsubStatus = channel.onStatusChange((nextStatus) => {
      setStatus(nextStatus);
    });

    channel.announceJoin();

    // Gently re-announce join until first Host snapshot arrives (handles Host opening after Voter)
    const joinRetryId = window.setInterval(() => {
      if (!hasSnapshotRef.current) {
        channel.announceJoin();
      }
    }, 1_500);

    return () => {
      window.clearInterval(joinRetryId);
      unsubState();
      unsubStatus();
      void channel.disconnect();
      channelRef.current = null;
    };
  }, [roomCode, injectedVoterId, injectedTransport]);

  const handleCastVote = useCallback((windowId: string, choiceId: ChoiceId) => {
    setVotedByWindow((prev) => {
      if (prev[windowId]) return prev;
      channelRef.current?.castVote(windowId, choiceId);
      return { ...prev, [windowId]: choiceId };
    });
  }, []);

  const activeWindow = snapshot?.activeWindow ?? null;
  const votedChoice = activeWindow ? votedByWindow[activeWindow.windowId] ?? null : null;
  const endingMeta = snapshot?.ending ? ENDING_METADATA[snapshot.ending] : null;

  return (
    <main
      data-testid="voter-screen"
      data-room-code={roomCode}
      className="flex min-h-dvh w-full flex-col justify-between bg-[#08090d] px-4 py-5 text-zinc-100 select-none"
    >
      {/* Compact Header */}
      <header className="mx-auto flex w-full max-w-md items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-500" aria-hidden="true" />
          <span className="text-xs font-semibold tracking-[0.22em] text-zinc-300 uppercase">
            ZOMBIE VOTE
          </span>
        </div>

        <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] px-3 py-1 text-xs font-medium text-zinc-200">
          <Radio
            className={`h-3.5 w-3.5 ${
              status === 'connected' ? 'text-emerald-400' : 'text-sky-400'
            }`}
            aria-hidden="true"
          />
          <span>ห้อง</span>
          <span className="font-mono font-bold tracking-[0.14em] text-white">
            {roomCode}
          </span>
        </div>
      </header>

      {/* Main Interactive Body */}
      <section className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-6">
        {!snapshot || snapshot.phase === 'ready' ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-3xl border border-white/12 bg-white/[0.04]">
              <svg
                viewBox="0 0 64 64"
                fill="none"
                aria-hidden="true"
                className="h-10 w-10 text-rose-400"
              >
                <circle cx="32" cy="32" r="24" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2.5" />
                <circle cx="32" cy="32" r="14" stroke="currentColor" strokeOpacity="0.6" strokeWidth="2.5" />
                <circle cx="32" cy="32" r="5" fill="currentColor" />
              </svg>
            </div>
            <h1 className="text-2xl font-semibold text-white">รอเริ่มเกม</h1>
          </div>
        ) : activeWindow ? (
          <div className="flex flex-col gap-4">
            {/* Decision Header + Countdown */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-[11px] font-semibold tracking-[0.2em] text-rose-400 uppercase">
                  องก์ {activeWindow.act}
                </span>
                <h1 className="text-2xl font-bold text-white">
                  {activeWindow.titleTh}
                </h1>
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/20 px-3.5 py-1.5 text-base font-bold text-rose-200">
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span className="font-mono">
                  {Math.max(0, Math.ceil(activeWindow.remainingMs / 1000))} วิ
                </span>
              </div>
            </div>

            {/* Countdown Progress Bar */}
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-rose-500 transition-all duration-200"
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(
                      100,
                      (activeWindow.remainingMs / activeWindow.durationMs) * 100
                    )
                  )}%`,
                }}
              />
            </div>

            {/* 1-Tap SVG Choice Cards (2-4 Thai words) */}
            <div className="flex flex-col gap-3">
              {activeWindow.options.map((opt) => {
                const isSelected = votedChoice === opt.id;
                const isLocked = votedChoice !== null;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isLocked}
                    data-choice-id={opt.id}
                    onClick={() => handleCastVote(activeWindow.windowId, opt.id)}
                    className={`flex min-h-24 w-full items-center justify-between gap-4 rounded-3xl border px-5 py-4 text-left transition active:scale-[0.98] ${getChoiceCardStyle(
                      opt.id,
                      isSelected
                    )} ${isLocked && !isSelected ? 'opacity-40' : ''}`}
                  >
                    <div className="flex items-center gap-4">
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-black/35">
                        <ChoiceArt choiceId={opt.id} className="h-10 w-10" />
                      </div>
                      <span className="text-xl font-bold tracking-tight">
                        {opt.labelTh}
                      </span>
                    </div>

                    {isSelected && (
                      <CheckCircle2
                        className="h-7 w-7 shrink-0 text-emerald-400"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {votedChoice && (
              <div
                role="status"
                className="mt-1 flex items-center justify-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/15 py-2.5 text-sm font-semibold text-emerald-300"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>ส่งโหวตแล้ว</span>
              </div>
            )}
          </div>
        ) : snapshot.phase === 'ending' && snapshot.ending && endingMeta ? (
          <div className="flex flex-col items-center gap-5 rounded-3xl border border-white/12 bg-white/[0.04] p-7 text-center">
            <EndingArt endingId={snapshot.ending} className="h-20 w-20" />
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold tracking-[0.2em] text-zinc-400 uppercase">
                {endingMeta.subtitleEn}
              </span>
              <h1 className="text-2xl font-bold text-white">
                {endingMeta.titleTh}
              </h1>
            </div>
            <span className="rounded-full border border-white/10 bg-black/40 px-4 py-1.5 text-xs font-medium text-zinc-300">
              รอโฮสต์เริ่มรอบใหม่
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-5 rounded-3xl border border-white/12 bg-white/[0.04] p-6 text-center">
            <span className="rounded-full border border-rose-400/30 bg-rose-500/15 px-3.5 py-1 text-xs font-semibold tracking-[0.14em] text-rose-200">
              องก์ {snapshot.act}
            </span>

            <h1 className="text-2xl font-semibold text-white">
              รอช่วงโหวตถัดไป
            </h1>

            <div className="flex w-full flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                <span className="inline-flex items-center gap-1.5">
                  <Heart className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                  <span>พลังชีวิต</span>
                </span>
                <span className="font-mono text-white">
                  {snapshot.survivorHp}/{snapshot.maxHp}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-sky-400 transition-all duration-200"
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(100, (snapshot.survivorHp / snapshot.maxHp) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>

            {snapshot.lastResolvedWindow && (
              <span className="rounded-full border border-white/10 bg-black/45 px-3.5 py-1.5 text-xs font-medium text-zinc-200">
                ผลโหวตล่าสุด: {snapshot.lastResolvedWindow.winnerLabelTh}
              </span>
            )}
          </div>
        )}
      </section>

      {/* Silent Footer Cue */}
      <footer className="mx-auto w-full max-w-md text-center text-[11px] font-medium tracking-[0.16em] text-zinc-500 uppercase">
        PUPPYDOO PUPPA
      </footer>
    </main>
  );
}
