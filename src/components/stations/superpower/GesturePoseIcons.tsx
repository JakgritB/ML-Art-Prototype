import type { SuperpowerGesture } from '@/lib/superpower/gesture-classifier';

export type IndicatorGesture = Exclude<SuperpowerGesture, 'none'>;

export interface GestureIndicatorMeta {
  readonly gesture: IndicatorGesture;
  readonly labelTh: string;
  readonly ariaLabel: string;
  readonly accentClass: string;
}

export const SUPERPOWER_GESTURE_INDICATORS: readonly GestureIndicatorMeta[] = [
  {
    gesture: 'open-palm',
    labelTh: 'แบมือ',
    ariaLabel: 'แบมือ ลูกพลัง',
    accentClass: 'border-sky-400/70 bg-sky-400/18 text-sky-200 shadow-[0_0_20px_rgba(56,189,248,0.45)]',
  },
  {
    gesture: 'index-point',
    labelTh: 'ชี้นิ้ว',
    ariaLabel: 'ชี้นิ้ว เส้นแสง',
    accentClass: 'border-fuchsia-400/70 bg-fuchsia-400/18 text-fuchsia-200 shadow-[0_0_20px_rgba(217,70,239,0.45)]',
  },
  {
    gesture: 'fist-charge',
    labelTh: 'กำ-ปล่อย',
    ariaLabel: 'กำมือและปล่อย คลื่นพลัง',
    accentClass: 'border-amber-400/70 bg-amber-400/18 text-amber-200 shadow-[0_0_20px_rgba(251,191,36,0.45)]',
  },
  {
    gesture: 'two-hand-arc',
    labelTh: 'สองมือ',
    ariaLabel: 'สองมือ สายฟ้า',
    accentClass: 'border-cyan-300/75 bg-cyan-400/20 text-cyan-100 shadow-[0_0_20px_rgba(34,211,238,0.5)]',
  },
] as const;

interface GesturePoseIconProps {
  gesture: IndicatorGesture;
  className?: string;
}

export function GesturePoseIcon({ gesture, className }: GesturePoseIconProps) {
  switch (gesture) {
    case 'open-palm':
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* Glowing energy orb ring centered over palm */}
          <circle
            cx="16"
            cy="16"
            r="3.2"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeOpacity="0.85"
          />
          {/* Five extended fingers open palm */}
          <path
            d="M10.5 17.5V9.5C10.5 8.67 11.17 8 12 8C12.83 8 13.5 8.67 13.5 9.5V14.5M13.5 14V7.2C13.5 6.37 14.17 5.7 15 5.7C15.83 5.7 16.5 6.37 16.5 7.2V14M16.5 14V7.8C16.5 6.97 17.17 6.3 18 6.3C18.83 6.3 19.5 6.97 19.5 7.8V14.8M19.5 14.8V10.4C19.5 9.57 20.17 8.9 21 8.9C21.83 8.9 22.5 9.57 22.5 10.4V18.5C22.5 22.8 19.6 26 15.5 26C12.4 26 10.2 24.4 8.7 21.8L6.5 17.8C6.05 17.05 6.3 16.05 7.05 15.6C7.8 15.15 8.78 15.4 9.25 16.15L10.5 18"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'index-point':
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* Neon light trail arc sweeping from fingertip */}
          <path
            d="M7 9.5C9.4 6.2 13 5.2 16 6.2"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray="2 2.4"
          />
          <circle cx="16" cy="5.5" r="1.4" fill="currentColor" />
          {/* Index finger extended, middle/ring/pinky curled */}
          <path
            d="M14.5 16.5V8.5C14.5 7.67 15.17 7 16 7C16.83 7 17.5 7.67 17.5 8.5V15.5M17.5 15.2C17.5 14.37 18.17 13.7 19 13.7C19.83 13.7 20.5 14.37 20.5 15.2V16.8M20.5 16.2C20.5 15.45 21.12 14.85 21.88 14.85C22.64 14.85 23.25 15.45 23.25 16.2V20C23.25 23.4 20.55 26 16.8 26C13.8 26 11.7 24.4 10.6 21.8L9.6 19.2C9.25 18.35 9.65 17.4 10.5 17.05C11.3 16.72 12.2 17.08 12.6 17.85L13.5 19.5V16.5"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'fist-charge':
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* Radiating charge/shockwave ticks */}
          <path
            d="M16 4.2V6.4M24.2 7.8L22.6 9.4M7.8 7.8L9.4 9.4M26.5 16H24.3M7.7 16H5.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {/* Clenched fist */}
          <path
            d="M10.8 14.5V12.6C10.8 11.72 11.52 11 12.4 11C13.28 11 14 11.72 14 12.6V14.5M14 14V11.8C14 10.92 14.72 10.2 15.6 10.2C16.48 10.2 17.2 10.92 17.2 11.8V14M17.2 14V12.2C17.2 11.32 17.92 10.6 18.8 10.6C19.68 10.6 20.4 11.32 20.4 12.2V14.8M20.4 14.2C20.4 13.42 21.02 12.8 21.8 12.8C22.58 12.8 23.2 13.42 23.2 14.2V19.2C23.2 22.9 20.2 25.8 16.4 25.8H15.2C11.9 25.8 9.4 23.4 9.4 20.1V17.4C9.4 16.2 10.35 15.3 11.55 15.3H15.2"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'two-hand-arc':
      return (
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* Left open hand contour */}
          <path
            d="M6.5 9.5C5.5 11.8 5.5 14.8 6.4 17.5C7.1 19.6 8.3 21.5 9.8 23"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M8.8 11.5C8.2 13.5 8.2 15.8 8.9 17.8"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeOpacity="0.7"
          />
          {/* Right open hand contour */}
          <path
            d="M25.5 9.5C26.5 11.8 26.5 14.8 25.6 17.5C24.9 19.6 23.7 21.5 22.2 23"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M23.2 11.5C23.8 13.5 23.8 15.8 23.1 17.8"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeOpacity="0.7"
          />
          {/* Crackling lightning arc stretching between both palms */}
          <path
            d="M9.6 16.2L13.5 13.2L15.4 17.4L18.6 12.6L20.3 16.6L22.4 15.4"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
