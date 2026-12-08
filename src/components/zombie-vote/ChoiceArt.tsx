import type { ChoiceId, EndingId } from '@/lib/zombie-vote/types';

interface ChoiceArtProps {
  choiceId: ChoiceId;
  className?: string;
}

/**
 * Bespoke crisp SVG choice artwork for Zombie Vote (ZERO emojis).
 */
export function ChoiceArt({ choiceId, className = 'h-12 w-12' }: ChoiceArtProps) {
  switch (choiceId) {
    case 'rooftop':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <path
            d="M8 50H56M14 50V30H26V50M34 50V22H50V50"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M32 10L24 18M32 10L40 18M32 10V26"
            stroke="#38bdf8"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M16 14L12 22M52 12L48 20"
            stroke="#7dd3fc"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'underground':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <path
            d="M10 50V32C10 19.8 19.8 10 32 10C44.2 10 54 19.8 54 32V50"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M20 50V35C20 28.4 25.4 23 32 23C38.6 23 44 28.4 44 35V50"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="2.2"
          />
          <path
            d="M32 30V48M32 48L24 40M32 48L40 40"
            stroke="#f59e0b"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'laser':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <path
            d="M8 32H56"
            stroke="#38bdf8"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M12 32H52"
            stroke="#ffffff"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M18 18L26 26M46 18L38 26M18 46L26 38M46 46L38 38"
            stroke="#7dd3fc"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="32" cy="32" r="7" stroke="#38bdf8" strokeWidth="2.4" />
        </svg>
      );

    case 'shield':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <path
            d="M32 8L52 16V31C52 44.2 43.4 53.5 32 57C20.6 53.5 12 44.2 12 31V16L32 8Z"
            stroke="#34d399"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <path
            d="M32 22V42M22 32H42"
            stroke="#a7f3d0"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'swarm':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <circle cx="20" cy="24" r="6" stroke="#f87171" strokeWidth="2.6" />
          <circle cx="44" cy="24" r="6" stroke="#f87171" strokeWidth="2.6" />
          <circle cx="32" cy="18" r="7" stroke="#ef4444" strokeWidth="2.8" />
          <path
            d="M10 48C10 40 15 35 22 35M54 48C54 40 49 35 42 35M19 52C20 41 25 35 32 35C39 35 44 41 45 52"
            stroke="#ef4444"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M32 42V54M26 48H38"
            stroke="#fca5a5"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'flare':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <path
            d="M32 54V28"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="32" cy="22" r="7" fill="#ef4444" />
          <path
            d="M32 6V11M18 12L22 16M46 12L42 16M13 24H19M45 24H51"
            stroke="#fca5a5"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'breach':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <rect
            x="16"
            y="10"
            width="32"
            height="44"
            rx="3"
            stroke="currentColor"
            strokeWidth="2.6"
          />
          <path
            d="M32 20L36 28L46 26L39 34L46 42L36 40L32 48L28 40L18 42L25 34L18 26L28 28L32 20Z"
            stroke="#f59e0b"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

interface EndingArtProps {
  endingId: EndingId;
  className?: string;
}

export function EndingArt({ endingId, className = 'h-16 w-16' }: EndingArtProps) {
  switch (endingId) {
    case 'helicopter-rescue':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <path
            d="M8 18H56M32 18V26"
            stroke="#38bdf8"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <rect
            x="16"
            y="26"
            width="28"
            height="14"
            rx="7"
            stroke="#e2e8f0"
            strokeWidth="2.8"
          />
          <path
            d="M44 33H56V27M20 46H40M26 40V46M34 40V46"
            stroke="#e2e8f0"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'breakout-survival':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <path
            d="M14 52V12H36V22M14 52H50"
            stroke="#f8fafc"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M28 34H52M52 34L43 25M52 34L43 43"
            stroke="#fbbf24"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'overrun':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <circle cx="32" cy="32" r="22" stroke="#ef4444" strokeWidth="2.8" />
          <path
            d="M22 22L42 42M42 22L22 42"
            stroke="#f87171"
            strokeWidth="3.4"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}
