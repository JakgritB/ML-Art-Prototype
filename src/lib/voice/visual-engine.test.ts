import { describe, expect, it, vi } from 'vitest';
import type { VoiceAnalysisFrame } from './signal-analyzer';
import { createVoiceCanvasRenderer } from './renderer';
import { createVoiceVisualEngine } from './visual-engine';

function makeFrame(
  overrides: Partial<VoiceAnalysisFrame> = {}
): VoiceAnalysisFrame {
  return {
    timestampMs: 0,
    rawRms: 0.01,
    excessRms: 0,
    smoothedLevel: 0,
    noiseFloorRms: 0.01,
    adaptiveFloorRms: 0.01,
    highFreqRatio: 0,
    crestFactor: 1,
    isCalibrating: false,
    calibrationProgress: 0,
    whisperIntensity: 0,
    pitchHz: null,
    pitchClarity: 0,
    normalizedPitch: 0.35,
    auroraHue: 293,
    auroraElevation: 0.35,
    auroraIntensity: 0,
    shoutTriggered: false,
    shoutIntensity: 0,
    clapTriggered: false,
    clapIntensity: 0,
    ...overrides,
  };
}

describe('Voice Visual Engine — Hardware Sensor Seam', () => {
  it('simultaneously drives fireflies (whisper), aurora waves (pitch), expanding shockwaves (shout), and center spark bursts (clap) while respecting particle caps', () => {
    let seed = 42;
    const rng = () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    const engine = createVoiceVisualEngine({ rng });
    const viewport = { width: 1024, height: 768 };

    // 1. Whisper grows floating firefly particles
    let state = engine.step(
      makeFrame({ whisperIntensity: 0.85, smoothedLevel: 0.2 }),
      16,
      viewport
    );
    for (let i = 0; i < 15; i += 1) {
      state = engine.step(
        makeFrame({
          timestampMs: (i + 1) * 16,
          whisperIntensity: 0.85,
          smoothedLevel: 0.2,
        }),
        16,
        viewport
      );
    }
    expect(state.fireflies.length).toBeGreaterThan(15);
    expect(state.fireflies.length).toBeLessThanOrEqual(110);

    // 2. Pitch shifts aurora hue and elevation smoothly
    const beforeElev = state.aurora.elevation;
    for (let i = 0; i < 20; i += 1) {
      state = engine.step(
        makeFrame({
          timestampMs: 300 + i * 16,
          normalizedPitch: 0.9,
          auroraHue: 25,
          auroraElevation: 0.9,
          auroraIntensity: 0.75,
          smoothedLevel: 0.75,
        }),
        16,
        viewport
      );
    }
    expect(state.aurora.elevation).toBeGreaterThan(beforeElev + 0.3);
    expect(state.aurora.intensity).toBeGreaterThan(0.5);

    // 3. Shout triggers expanding shockwave + outward burst particles
    state = engine.step(
      makeFrame({
        timestampMs: 700,
        shoutTriggered: true,
        shoutIntensity: 0.9,
        auroraHue: 340,
        auroraIntensity: 0.95,
        smoothedLevel: 0.95,
      }),
      16,
      viewport
    );
    expect(state.shockwaves.length).toBe(1);
    expect(state.burstParticles.length).toBeGreaterThan(16);
    const initialRadius = state.shockwaves[0].radius;

    // 4. Clap triggers center spark explosion simultaneously while shockwave is expanding
    state = engine.step(
      makeFrame({
        timestampMs: 732,
        clapTriggered: true,
        clapIntensity: 0.85,
      }),
      32,
      viewport
    );
    expect(state.shockwaves[0].radius).toBeGreaterThan(initialRadius);
    expect(state.clapSparks.length).toBeGreaterThan(20);
    expect(state.clapFlash).toBeGreaterThan(0.4);

    // Advance 2.5 seconds of silence: shockwaves, sparks, and bursts cleanly decay to empty
    for (let i = 0; i < 80; i += 1) {
      state = engine.step(
        makeFrame({ timestampMs: 800 + i * 33 }),
        33,
        viewport
      );
    }
    expect(state.shockwaves.length).toBe(0);
    expect(state.clapSparks.length).toBe(0);
    expect(state.burstParticles.length).toBe(0);
    expect(state.clapFlash).toBeLessThan(0.02);
  });

  it('renders all four vocal layers on pure #000000 black with lighter blending and zero shadowBlur', () => {
    const engine = createVoiceVisualEngine({ rng: () => 0.5 });
    const renderer = createVoiceCanvasRenderer();
    const viewport = { width: 800, height: 600 };

    const state = engine.step(
      makeFrame({
        timestampMs: 100,
        whisperIntensity: 0.9,
        auroraHue: 280,
        auroraElevation: 0.6,
        auroraIntensity: 0.8,
        smoothedLevel: 0.8,
        shoutTriggered: true,
        shoutIntensity: 0.9,
        clapTriggered: true,
        clapIntensity: 0.9,
      }),
      32,
      viewport
    );

    const compositeOps: string[] = [];
    const fillStyles: unknown[] = [];
    let shadowBlurSet = false;

    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      arc: vi.fn(),
      drawImage: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      globalAlpha: 1,
      lineWidth: 1,
      lineCap: 'butt',
      strokeStyle: '#ffffff',
      set fillStyle(val: unknown) {
        fillStyles.push(val);
      },
      set globalCompositeOperation(op: GlobalCompositeOperation) {
        compositeOps.push(op);
      },
      set shadowBlur(val: number) {
        if (val > 0) shadowBlurSet = true;
      },
    } as unknown as CanvasRenderingContext2D;

    renderer.render(fakeCtx, state, 800, 600, { mirror: false, dpr: 1 });

    expect(fillStyles[0]).toBe('#000000');
    expect(fakeCtx.fillRect).toHaveBeenCalledWith(0, 0, 800, 600);
    expect(compositeOps).toContain('lighter');
    expect(shadowBlurSet).toBe(false);
    expect(fakeCtx.save).toHaveBeenCalledTimes(1);
    expect(fakeCtx.restore).toHaveBeenCalledTimes(1);

    renderer.dispose();
  });
});
