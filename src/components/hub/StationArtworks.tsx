import type { StationId } from '@/lib/stations';

interface StationArtworkProps {
  stationId: StationId;
  className?: string;
}

export function StationArtwork({ stationId, className }: StationArtworkProps) {
  switch (stationId) {
    case 'zombie-vote':
      return (
        <svg
          viewBox="0 0 320 180"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <defs>
            <radialGradient id="zv-radial" cx="50%" cy="42%" r="60%">
              <stop offset="0%" stopColor="#ef4444" stopOpacity="0.45" />
              <stop offset="65%" stopColor="#991b1b" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#090a0f" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="zv-beam" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f87171" stopOpacity="0.38" />
              <stop offset="100%" stopColor="#ef4444" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <rect width="320" height="180" fill="url(#zv-radial)" />
          {/* Stage floor grid */}
          <path
            d="M24 148H296M56 134H264M160 120L88 164M160 120L232 164"
            stroke="#f87171"
            strokeOpacity="0.2"
            strokeWidth="1"
          />
          {/* Dual branching spotlight beams */}
          <polygon points="116,18 68,148 152,148" fill="url(#zv-beam)" />
          <polygon points="204,18 168,148 252,148" fill="url(#zv-beam)" opacity="0.65" />
          {/* Stylized survivor silhouette center */}
          <circle cx="160" cy="86" r="10" fill="#fca5a5" fillOpacity="0.9" />
          <path
            d="M146 146L152 104C152 100 155 98 160 98C165 98 168 100 168 104L174 146"
            stroke="#fecaca"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Encroaching dark silhouettes */}
          <g fill="#ef4444" fillOpacity="0.55">
            <circle cx="84" cy="108" r="7" />
            <path d="M74 146L79 118H90L94 146H74Z" />
            <circle cx="238" cy="105" r="7.5" />
            <path d="M226 146L232 116H244L249 146H226Z" />
          </g>
          {/* Live vote bar motif */}
          <rect x="34" y="24" width="76" height="6" rx="3" fill="#ffffff" fillOpacity="0.14" />
          <rect x="34" y="24" width="52" height="6" rx="3" fill="#ef4444" />
          <rect x="34" y="36" width="76" height="6" rx="3" fill="#ffffff" fillOpacity="0.14" />
          <rect x="34" y="36" width="30" height="6" rx="3" fill="#f97316" fillOpacity="0.85" />
          {/* Minimal QR finder frame */}
          <g stroke="#fca5a5" strokeOpacity="0.7" strokeWidth="1.5">
            <rect x="256" y="22" width="34" height="34" rx="4" strokeOpacity="0.35" />
            <rect x="262" y="28" width="9" height="9" rx="1.5" />
            <rect x="275" y="28" width="9" height="9" rx="1.5" />
            <rect x="262" y="41" width="9" height="9" rx="1.5" />
            <rect x="276" y="42" width="7" height="7" rx="1" fill="#fca5a5" fillOpacity="0.7" stroke="none" />
          </g>
        </svg>
      );

    case 'superpower':
      return (
        <svg
          viewBox="0 0 320 180"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <defs>
            <radialGradient id="sp-core" cx="50%" cy="48%" r="48%">
              <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.95" />
              <stop offset="28%" stopColor="#38bdf8" stopOpacity="0.7" />
              <stop offset="68%" stopColor="#0284c7" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#090a0f" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="sp-arc" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
              <stop offset="50%" stopColor="#7dd3fc" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="320" height="180" fill="url(#sp-core)" />
          {/* Orbital energy rings */}
          <ellipse
            cx="160"
            cy="88"
            rx="74"
            ry="26"
            transform="rotate(-18 160 88)"
            stroke="#38bdf8"
            strokeOpacity="0.55"
            strokeWidth="1.5"
          />
          <ellipse
            cx="160"
            cy="88"
            rx="62"
            ry="22"
            transform="rotate(24 160 88)"
            stroke="#7dd3fc"
            strokeOpacity="0.45"
            strokeWidth="1.25"
          />
          {/* Central glowing orb */}
          <circle cx="160" cy="88" r="24" fill="#38bdf8" fillOpacity="0.28" />
          <circle cx="160" cy="88" r="14" fill="#bae6fd" fillOpacity="0.9" />
          {/* Crackling lightning arc */}
          <path
            d="M46 96L86 82L106 94L134 86M186 90L216 78L238 92L274 82"
            stroke="url(#sp-arc)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Floating sparks */}
          <circle cx="94" cy="54" r="2.5" fill="#bae6fd" />
          <circle cx="228" cy="50" r="2" fill="#7dd3fc" />
          <circle cx="212" cy="134" r="2.5" fill="#38bdf8" />
          <circle cx="110" cy="130" r="1.8" fill="#e0f2fe" />
          {/* Subtle open palm contour beneath orb */}
          <path
            d="M138 148C144 134 152 128 160 128C168 128 176 134 182 148"
            stroke="#7dd3fc"
            strokeOpacity="0.6"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'voice':
      return (
        <svg
          viewBox="0 0 320 180"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <defs>
            <linearGradient id="vc-aurora-1" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#6366f1" stopOpacity="0.1" />
              <stop offset="35%" stopColor="#a855f7" stopOpacity="0.85" />
              <stop offset="70%" stopColor="#ec4899" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.15" />
            </linearGradient>
            <linearGradient id="vc-aurora-2" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.1" />
              <stop offset="50%" stopColor="#c084fc" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#f472b6" stopOpacity="0.1" />
            </linearGradient>
            <radialGradient id="vc-pulse" cx="50%" cy="54%" r="50%">
              <stop offset="0%" stopColor="#a855f7" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#090a0f" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill="url(#vc-pulse)" />
          {/* Acoustic shockwave rings */}
          <circle cx="160" cy="92" r="56" stroke="#c084fc" strokeOpacity="0.22" strokeWidth="1.2" />
          <circle cx="160" cy="92" r="36" stroke="#e879f9" strokeOpacity="0.32" strokeWidth="1.2" />
          {/* Layered aurora ribbons */}
          <path
            d="M16 104C58 64 98 134 146 86C188 44 236 126 304 76"
            stroke="url(#vc-aurora-1)"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M16 116C70 92 114 58 164 102C212 144 252 72 304 98"
            stroke="url(#vc-aurora-2)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M28 84C84 114 126 62 178 92C222 116 258 84 294 64"
            stroke="#f5d0fe"
            strokeOpacity="0.38"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          {/* Whisper firefly particles */}
          <circle cx="72" cy="58" r="2.2" fill="#f5d0fe" fillOpacity="0.9" />
          <circle cx="122" cy="48" r="1.8" fill="#c084fc" fillOpacity="0.85" />
          <circle cx="204" cy="52" r="2.5" fill="#f472b6" fillOpacity="0.85" />
          <circle cx="248" cy="126" r="2" fill="#fbbf24" fillOpacity="0.8" />
          <circle cx="96" cy="134" r="1.8" fill="#a855f7" fillOpacity="0.75" />
        </svg>
      );

    case 'rebel-shadow':
      return (
        <svg
          viewBox="0 0 320 180"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <defs>
            <radialGradient id="rs-halo" cx="68%" cy="48%" r="44%">
              <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.45" />
              <stop offset="60%" stopColor="#d97706" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#090a0f" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="rs-rim" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fef3c7" />
              <stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
          </defs>
          <rect width="320" height="180" fill="url(#rs-halo)" />
          {/* Stage center split axis */}
          <line
            x1="160"
            y1="24"
            x2="160"
            y2="156"
            stroke="#fbbf24"
            strokeOpacity="0.28"
            strokeWidth="1"
            strokeDasharray="4 5"
          />
          {/* Real performer figure (left, muted) */}
          <g opacity="0.6">
            <circle cx="106" cy="58" r="12" fill="#94a3b8" />
            <path
              d="M90 144L98 84L74 102M122 144L114 84L134 94M98 84H114"
              stroke="#94a3b8"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
          {/* Rebel shadow figure (right, luminous rim + contrary pose) */}
          <g>
            <circle
              cx="216"
              cy="56"
              r="13"
              fill="#0b0c12"
              stroke="url(#rs-rim)"
              strokeWidth="2.4"
            />
            <path
              d="M202 146L210 82L184 62M234 146L222 82L252 72M206 82H224"
              stroke="url(#rs-rim)"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
          {/* Delayed echo contour */}
          <circle
            cx="240"
            cy="60"
            r="11"
            stroke="#f59e0b"
            strokeOpacity="0.3"
            strokeWidth="1.4"
            strokeDasharray="3 3"
          />
        </svg>
      );

    case 'avatar':
      return (
        <svg
          viewBox="0 0 320 180"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <defs>
            <radialGradient id="av-glow" cx="50%" cy="46%" r="48%">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.4" />
              <stop offset="68%" stopColor="#047857" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#090a0f" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill="url(#av-glow)" />
          {/* Motion trace arcs */}
          <path
            d="M84 82C96 56 122 42 160 42C198 42 224 56 236 82"
            stroke="#34d399"
            strokeOpacity="0.25"
            strokeWidth="1.4"
            strokeDasharray="4 4"
          />
          {/* Articulated geometric 2D puppet rig */}
          <polygon
            points="160,34 174,50 160,64 146,50"
            fill="#064e3b"
            stroke="#6ee7b7"
            strokeWidth="2"
          />
          <polygon
            points="142,74 178,74 170,114 150,114"
            fill="#065f46"
            fillOpacity="0.65"
            stroke="#34d399"
            strokeWidth="2"
          />
          {/* Arms & legs */}
          <path
            d="M142 78L114 92L98 72M178 78L206 90L224 68M152 114L142 146M168 114L180 146"
            stroke="#6ee7b7"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Joint nodes */}
          {[
            [142, 78],
            [178, 78],
            [114, 92],
            [206, 90],
            [98, 72],
            [224, 68],
            [152, 114],
            [168, 114],
            [142, 146],
            [180, 146],
          ].map(([cx, cy]) => (
            <circle
              key={`${cx}-${cy}`}
              cx={cx}
              cy={cy}
              r="3.5"
              fill="#ecfdf5"
              stroke="#10b981"
              strokeWidth="1.5"
            />
          ))}
        </svg>
      );
  }
}
