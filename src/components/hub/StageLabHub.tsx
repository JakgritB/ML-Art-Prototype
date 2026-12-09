import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { STATIONS } from '@/lib/stations';
import { StationArtwork } from './StationArtworks';

export function StageLabHub() {
  return (
    <main className="relative flex min-h-dvh w-full flex-col justify-between overflow-hidden bg-[#08090d] px-5 py-6 text-zinc-100 sm:px-8 sm:py-8">
      {/* Subtle studio stage ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_45%_at_50%_0%,rgba(56,189,248,0.08),transparent_70%)]"
      />

      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-7">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="inline-flex h-2.5 w-2.5 rounded-full bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.9)]"
            />
            <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Puppydoo Puppa
            </h1>
          </div>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium tracking-[0.18em] text-zinc-400 uppercase">
            5 STATIONS
          </span>
        </header>

        <section
          aria-label="Stations"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6"
        >
          {STATIONS.map((station, index) => {
            const spanClass =
              index < 3 ? 'lg:col-span-2' : 'lg:col-span-3';

            return (
              <Link
                key={station.id}
                href={station.route}
                data-station-card={station.id}
                className={`group relative flex min-h-[210px] flex-col justify-between overflow-hidden rounded-3xl border border-white/10 bg-[#11131b] transition-all duration-300 hover:-translate-y-0.5 hover:border-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 active:scale-[0.99] sm:min-h-[230px] ${spanClass}`}
                style={{
                  boxShadow: `inset 0 1px 0 0 rgba(255,255,255,0.06)`,
                }}
              >
                <div className="relative h-36 w-full overflow-hidden sm:h-40">
                  <StationArtwork
                    stationId={station.id}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#11131b] to-transparent"
                  />
                </div>

                <div className="relative z-10 flex items-end justify-between px-5 pb-5 pt-1">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
                      {station.titleTh}
                    </span>
                    <span
                      className="text-xs font-medium tracking-[0.2em] uppercase"
                      style={{ color: station.accentHex }}
                    >
                      {station.subtitleEn}
                    </span>
                  </div>

                  <span
                    aria-hidden="true"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.05] text-zinc-300 transition-all duration-300 group-hover:border-white/25 group-hover:bg-white/12 group-hover:text-white"
                  >
                    <ArrowUpRight className="h-5 w-5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </section>
      </div>
    </main>
  );
}
