import { describe, expect, it } from 'vitest';
import {
  BLACKOUT_PADDING_MAX,
  BLACKOUT_PADDING_MIN,
  createInitialDisplayModeState,
  displayModeReducer,
  isCalibrationShortcutKey,
} from './display-mode';

describe('Display Mode & Projector Calibration state', () => {
  it('starts in iPad Mode with mirrored front camera defaults and switches cleanly to Projector Mode', () => {
    const initial = createInitialDisplayModeState({
      supportsBlackout: true,
      defaultBlackoutEnabled: true,
    });

    expect(initial.displayMode).toBe('ipad');
    expect(initial.pureBlackBackdrop).toBe(false);
    expect(initial.controlsVisible).toBe(true);
    expect(initial.calibrationOpen).toBe(false);
    expect(initial.preferredFacingMode).toBe('user');
    expect(initial.calibration).toEqual({
      blackoutMaskEnabled: true,
      blackoutPaddingPx: 12,
      mirror: true,
      fullscreen: false,
    });

    const projector = displayModeReducer(initial, {
      type: 'SET_DISPLAY_MODE',
      mode: 'projector',
    });

    expect(projector.displayMode).toBe('projector');
    expect(projector.pureBlackBackdrop).toBe(true);
    expect(projector.controlsVisible).toBe(false);
    expect(projector.calibrationOpen).toBe(false);
    expect(projector.preferredFacingMode).toBe('environment');
    expect(projector.calibration.mirror).toBe(false);

    const backToIpad = displayModeReducer(projector, {
      type: 'SET_DISPLAY_MODE',
      mode: 'ipad',
    });

    expect(backToIpad.displayMode).toBe('ipad');
    expect(backToIpad.pureBlackBackdrop).toBe(false);
    expect(backToIpad.controlsVisible).toBe(true);
    expect(backToIpad.calibration.mirror).toBe(true);
    expect(backToIpad.preferredFacingMode).toBe('user');
  });

  it('clamps blackout padding to 0..40 px and toggles calibration drawer, blackout mask, mirror, and fullscreen', () => {
    let state = createInitialDisplayModeState({
      supportsBlackout: true,
      defaultBlackoutEnabled: false,
    });

    state = displayModeReducer(state, {
      type: 'SET_DISPLAY_MODE',
      mode: 'projector',
    });
    state = displayModeReducer(state, { type: 'TOGGLE_CALIBRATION' });
    expect(state.calibrationOpen).toBe(true);

    state = displayModeReducer(state, {
      type: 'SET_BLACKOUT_MASK',
      enabled: true,
    });
    expect(state.calibration.blackoutMaskEnabled).toBe(true);

    state = displayModeReducer(state, {
      type: 'SET_BLACKOUT_PADDING',
      paddingPx: -15,
    });
    expect(state.calibration.blackoutPaddingPx).toBe(BLACKOUT_PADDING_MIN);

    state = displayModeReducer(state, {
      type: 'SET_BLACKOUT_PADDING',
      paddingPx: 99,
    });
    expect(state.calibration.blackoutPaddingPx).toBe(BLACKOUT_PADDING_MAX);

    state = displayModeReducer(state, {
      type: 'SET_BLACKOUT_PADDING',
      paddingPx: 24.6,
    });
    expect(state.calibration.blackoutPaddingPx).toBe(25);

    state = displayModeReducer(state, { type: 'SET_MIRROR', mirror: true });
    expect(state.calibration.mirror).toBe(true);

    state = displayModeReducer(state, {
      type: 'SET_FULLSCREEN',
      fullscreen: true,
    });
    expect(state.calibration.fullscreen).toBe(true);
  });

  it('recognizes keyboard H shortcut only when unmodified and outside text inputs', () => {
    expect(
      isCalibrationShortcutKey({
        key: 'h',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        targetTagName: 'DIV',
      })
    ).toBe(true);
    expect(
      isCalibrationShortcutKey({
        key: 'H',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        targetTagName: 'BODY',
      })
    ).toBe(true);
    expect(
      isCalibrationShortcutKey({
        key: 'h',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        targetTagName: 'BODY',
      })
    ).toBe(false);
    expect(
      isCalibrationShortcutKey({
        key: 'h',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        targetTagName: 'INPUT',
      })
    ).toBe(false);
  });
});
