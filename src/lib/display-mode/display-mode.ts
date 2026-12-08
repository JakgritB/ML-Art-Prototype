export type DisplayMode = 'ipad' | 'projector';

export type PreferredFacingMode = 'user' | 'environment';

export const BLACKOUT_PADDING_MIN = 0;
export const BLACKOUT_PADDING_MAX = 40;
export const DEFAULT_BLACKOUT_PADDING_PX = 12;

export interface ProjectorCalibration {
  readonly blackoutMaskEnabled: boolean;
  readonly blackoutPaddingPx: number;
  readonly mirror: boolean;
  readonly fullscreen: boolean;
}

export interface DisplayModeState {
  readonly displayMode: DisplayMode;
  readonly pureBlackBackdrop: boolean;
  readonly controlsVisible: boolean;
  readonly calibrationOpen: boolean;
  readonly preferredFacingMode: PreferredFacingMode;
  readonly calibration: ProjectorCalibration;
}

export interface DisplayModeConfig {
  supportsBlackout: boolean;
  defaultBlackoutEnabled?: boolean;
}

export type DisplayModeAction =
  | { type: 'SET_DISPLAY_MODE'; mode: DisplayMode }
  | { type: 'TOGGLE_CALIBRATION' }
  | { type: 'SET_CALIBRATION_OPEN'; open: boolean }
  | { type: 'SET_BLACKOUT_MASK'; enabled: boolean }
  | { type: 'SET_BLACKOUT_PADDING'; paddingPx: number }
  | { type: 'SET_MIRROR'; mirror: boolean }
  | { type: 'SET_FULLSCREEN'; fullscreen: boolean };

export function clampBlackoutPadding(paddingPx: number): number {
  if (!Number.isFinite(paddingPx)) return DEFAULT_BLACKOUT_PADDING_PX;
  return Math.max(
    BLACKOUT_PADDING_MIN,
    Math.min(BLACKOUT_PADDING_MAX, Math.round(paddingPx))
  );
}

export function createInitialDisplayModeState(
  config: DisplayModeConfig
): DisplayModeState {
  const blackoutMaskEnabled =
    config.supportsBlackout && (config.defaultBlackoutEnabled ?? true);
  return {
    displayMode: 'ipad',
    pureBlackBackdrop: false,
    controlsVisible: true,
    calibrationOpen: false,
    preferredFacingMode: 'user',
    calibration: {
      blackoutMaskEnabled,
      blackoutPaddingPx: DEFAULT_BLACKOUT_PADDING_PX,
      mirror: true,
      fullscreen: false,
    },
  };
}

export function displayModeReducer(
  state: DisplayModeState,
  action: DisplayModeAction
): DisplayModeState {
  switch (action.type) {
    case 'SET_DISPLAY_MODE': {
      const isProjector = action.mode === 'projector';
      return {
        ...state,
        displayMode: action.mode,
        pureBlackBackdrop: isProjector,
        controlsVisible: !isProjector,
        calibrationOpen: false,
        preferredFacingMode: isProjector ? 'environment' : 'user',
        calibration: {
          ...state.calibration,
          mirror: !isProjector,
        },
      };
    }
    case 'TOGGLE_CALIBRATION':
      return {
        ...state,
        calibrationOpen: !state.calibrationOpen,
      };
    case 'SET_CALIBRATION_OPEN':
      return {
        ...state,
        calibrationOpen: action.open,
      };
    case 'SET_BLACKOUT_MASK':
      return {
        ...state,
        calibration: {
          ...state.calibration,
          blackoutMaskEnabled: action.enabled,
        },
      };
    case 'SET_BLACKOUT_PADDING':
      return {
        ...state,
        calibration: {
          ...state.calibration,
          blackoutPaddingPx: clampBlackoutPadding(action.paddingPx),
        },
      };
    case 'SET_MIRROR':
      return {
        ...state,
        calibration: {
          ...state.calibration,
          mirror: action.mirror,
        },
      };
    case 'SET_FULLSCREEN':
      return {
        ...state,
        calibration: {
          ...state.calibration,
          fullscreen: action.fullscreen,
        },
      };
  }
}

export interface ShortcutKeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  targetTagName?: string | null;
  targetIsContentEditable?: boolean;
}

const IGNORED_INPUT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isCalibrationShortcutKey(input: ShortcutKeyInput): boolean {
  if (input.ctrlKey || input.metaKey || input.altKey) return false;
  if (input.targetIsContentEditable) return false;
  if (
    input.targetTagName &&
    IGNORED_INPUT_TAGS.has(input.targetTagName.toUpperCase())
  ) {
    return false;
  }
  return input.key.toLowerCase() === 'h';
}
