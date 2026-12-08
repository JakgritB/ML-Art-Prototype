import { describe, expect, it } from 'vitest';
import {
  createVoiceSignalAnalyzer,
  estimatePitchHz,
  mapPitchToAuroraHue,
  VOICE_MIC_GAIN_DEFAULT,
} from './signal-analyzer';

const SAMPLE_RATE = 48_000;
const FRAME_SIZE = 2048;

function makeSineBuffer(
  frequencyHz: number,
  amplitude: number,
  sampleRate = SAMPLE_RATE,
  length = FRAME_SIZE,
  phaseOffset = 0
): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] =
      amplitude *
      Math.sin((2 * Math.PI * frequencyHz * i) / sampleRate + phaseOffset);
  }
  return out;
}

function makePseudoNoiseBuffer(
  amplitude: number,
  seed = 12345,
  length = FRAME_SIZE
): Float32Array {
  const out = new Float32Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i += 1) {
    state = (1664525 * state + 1013904223) >>> 0;
    const uniform = (state / 0xffffffff) * 2 - 1;
    out[i] = uniform * amplitude;
  }
  return out;
}

function makeClapTransientBuffer(
  peakAmplitude = 0.85,
  sampleRate = SAMPLE_RATE,
  length = FRAME_SIZE,
  seed = 98765
): Float32Array {
  const out = new Float32Array(length);
  const onsetSample = Math.floor(length * 0.25);
  const decaySamples = Math.floor(sampleRate * 0.008); // ~8 ms sharp hand-clap decay
  let state = seed >>> 0;
  let prev = 0;
  for (let i = 0; i < length; i += 1) {
    state = (1664525 * state + 1013904223) >>> 0;
    const white = (state / 0xffffffff) * 2 - 1;
    // Emphasize crisp high-frequency snap component
    const bright = 0.65 * (white - prev);
    prev = white;
    if (i >= onsetSample) {
      const env = Math.exp(-(i - onsetSample) / decaySamples);
      out[i] = Math.max(-1, Math.min(1, bright * peakAmplitude * env));
    } else {
      out[i] = white * 0.005;
    }
  }
  return out;
}

function makeSustainedVowelBuffer(
  fundamentalHz: number,
  amplitude: number,
  sampleRate = SAMPLE_RATE,
  length = FRAME_SIZE
): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    const raw =
      0.6 * Math.sin(2 * Math.PI * fundamentalHz * t) +
      0.28 * Math.sin(2 * Math.PI * fundamentalHz * 2 * t) +
      0.12 * Math.sin(2 * Math.PI * fundamentalHz * 3 * t);
    out[i] = raw * amplitude;
  }
  return out;
}

describe('Voice Signal Analyzer — Hardware Sensor Seam', () => {
  it('calibrates ambient room noise over ~1s and activates whisper firefly intensity only above the calibrated noise floor', () => {
    const analyzer = createVoiceSignalAnalyzer();
    const roomHum = makePseudoNoiseBuffer(0.04, 101); // RMS ~0.023

    analyzer.startCalibration(0, 1000);

    // Feed ambient room noise across 1 second of calibration
    let lastCalFrame = analyzer.analyzeFrame(roomHum, SAMPLE_RATE, 200);
    expect(lastCalFrame.isCalibrating).toBe(true);
    expect(lastCalFrame.calibrationProgress).toBeCloseTo(0.2, 2);
    expect(lastCalFrame.whisperIntensity).toBe(0);
    expect(lastCalFrame.shoutTriggered).toBe(false);
    expect(lastCalFrame.clapTriggered).toBe(false);

    analyzer.analyzeFrame(roomHum, SAMPLE_RATE, 600);
    lastCalFrame = analyzer.analyzeFrame(roomHum, SAMPLE_RATE, 1000);

    expect(lastCalFrame.isCalibrating).toBe(false);
    expect(lastCalFrame.calibrationProgress).toBe(1);
    expect(lastCalFrame.noiseFloorRms).toBeGreaterThan(0.018);
    expect(lastCalFrame.noiseFloorRms).toBeLessThan(0.032);

    // Ambient noise alone after calibration stays quiet (no false whisper)
    const afterRoom = analyzer.analyzeFrame(roomHum, SAMPLE_RATE, 1050);
    expect(afterRoom.whisperIntensity).toBe(0);
    expect(afterRoom.shoutTriggered).toBe(false);
    expect(afterRoom.clapTriggered).toBe(false);

    // Soft whisper clearly above the room noise floor triggers gentle firefly intensity
    const softWhisper = makeSineBuffer(220, 0.085); // RMS ~0.060, well above ~0.023 floor but well below shout
    let whisperFrame = analyzer.analyzeFrame(softWhisper, SAMPLE_RATE, 1100);
    whisperFrame = analyzer.analyzeFrame(softWhisper, SAMPLE_RATE, 1150);

    expect(whisperFrame.whisperIntensity).toBeGreaterThan(0.35);
    expect(whisperFrame.whisperIntensity).toBeLessThanOrEqual(1);
    expect(whisperFrame.shoutTriggered).toBe(false);
    expect(whisperFrame.clapTriggered).toBe(false);
  });

  it('estimates fundamental pitch accurately via YIN across low-to-high vocal range and shifts aurora hue and elevation smoothly', () => {
    const lowVoice = makeSineBuffer(110, 0.2); // A2 (deep speaking/singing)
    const midVoice = makeSineBuffer(261.63, 0.2); // C4
    const highVoice = makeSineBuffer(659.25, 0.2); // E5
    const unpitchedNoise = makePseudoNoiseBuffer(0.2, 42);

    const lowPitch = estimatePitchHz(lowVoice, SAMPLE_RATE);
    const midPitch = estimatePitchHz(midVoice, SAMPLE_RATE);
    const highPitch = estimatePitchHz(highVoice, SAMPLE_RATE);
    const noisePitch = estimatePitchHz(unpitchedNoise, SAMPLE_RATE);

    expect(lowPitch.frequencyHz).not.toBeNull();
    expect(Math.abs(lowPitch.frequencyHz! - 110)).toBeLessThan(2);
    expect(lowPitch.clarity).toBeGreaterThan(0.9);

    expect(midPitch.frequencyHz).not.toBeNull();
    expect(Math.abs(midPitch.frequencyHz! - 261.63)).toBeLessThan(3);

    expect(highPitch.frequencyHz).not.toBeNull();
    expect(Math.abs(highPitch.frequencyHz! - 659.25)).toBeLessThan(6);

    expect(noisePitch.frequencyHz).toBeNull();

    // Hue mapping: low pitch -> deep blue/violet (220..280 deg), high pitch -> warm gold/magenta (320..60 deg)
    const lowHue = mapPitchToAuroraHue(0);
    const highHue = mapPitchToAuroraHue(1);
    expect(lowHue).toBeGreaterThanOrEqual(220);
    expect(lowHue).toBeLessThanOrEqual(275);
    expect(highHue >= 315 || highHue <= 55).toBe(true);

    // Feed low voice then high voice into analyzer and observe smooth normalized pitch & elevation increase
    const analyzer = createVoiceSignalAnalyzer({ initialNoiseFloorRms: 0.01 });
    let lowFrame = analyzer.analyzeFrame(lowVoice, SAMPLE_RATE, 100);
    for (let i = 1; i <= 6; i += 1) {
      lowFrame = analyzer.analyzeFrame(lowVoice, SAMPLE_RATE, 100 + i * 33);
    }

    let highFrame = analyzer.analyzeFrame(highVoice, SAMPLE_RATE, 400);
    for (let i = 1; i <= 8; i += 1) {
      highFrame = analyzer.analyzeFrame(highVoice, SAMPLE_RATE, 400 + i * 33);
    }

    expect(lowFrame.pitchHz).not.toBeNull();
    expect(highFrame.pitchHz).not.toBeNull();
    expect(lowFrame.normalizedPitch).toBeLessThan(0.25);
    expect(highFrame.normalizedPitch).toBeGreaterThan(0.75);
    expect(highFrame.auroraElevation).toBeGreaterThan(
      lowFrame.auroraElevation + 0.4
    );
    expect(lowFrame.auroraHue).toBeGreaterThanOrEqual(220);
    expect(lowFrame.auroraHue).toBeLessThanOrEqual(285);
    expect(highFrame.auroraHue >= 315 || highFrame.auroraHue <= 60).toBe(true);
  });

  it('triggers a shout shockwave on loud vocal peaks with cooldown suppression and never false-triggers on normal speaking', () => {
    const analyzer = createVoiceSignalAnalyzer({
      initialNoiseFloorRms: 0.015,
      shoutCooldownMs: 450,
    });

    // Normal speaking does not trigger shout
    const normalSpeech = makeSineBuffer(190, 0.14); // RMS ~0.099
    const speechFrame = analyzer.analyzeFrame(normalSpeech, SAMPLE_RATE, 100);
    expect(speechFrame.shoutTriggered).toBe(false);

    // Loud vocal shout triggers shockwave immediately
    const loudShout = makeSineBuffer(240, 0.65); // RMS ~0.46
    const firstShout = analyzer.analyzeFrame(loudShout, SAMPLE_RATE, 200);
    expect(firstShout.shoutTriggered).toBe(true);
    expect(firstShout.shoutIntensity).toBeGreaterThan(0.5);
    expect(firstShout.clapTriggered).toBe(false);

    // Within cooldown (200ms later), sustained shout does not re-trigger
    const duringCooldown = analyzer.analyzeFrame(loudShout, SAMPLE_RATE, 400);
    expect(duringCooldown.shoutTriggered).toBe(false);

    // After cooldown expires (500ms after first shout), another loud peak can trigger again
    const afterCooldown = analyzer.analyzeFrame(loudShout, SAMPLE_RATE, 700);
    expect(afterCooldown.shoutTriggered).toBe(true);
  });

  it('detects sharp high-frequency clap transients via adaptive EMA floor with cooldown, without false-triggering on sustained loud vowels or high whistles', () => {
    const analyzer = createVoiceSignalAnalyzer({
      initialNoiseFloorRms: 0.012,
      clapCooldownMs: 260,
    });

    const quietRoom = makePseudoNoiseBuffer(0.015, 7);
    const clap = makeClapTransientBuffer(0.9);
    const loudVowel = makeSustainedVowelBuffer(220, 0.72);
    const highWhistle = makeSineBuffer(2400, 0.35);

    // Prime adaptive EMA floor with quiet room frames
    for (let i = 0; i < 6; i += 1) {
      const f = analyzer.analyzeFrame(quietRoom, SAMPLE_RATE, i * 33);
      expect(f.clapTriggered).toBe(false);
    }

    // Sharp clap triggers clap spark explosion (and does not falsely trigger shout)
    const clapFrame = analyzer.analyzeFrame(clap, SAMPLE_RATE, 300);
    expect(clapFrame.clapTriggered).toBe(true);
    expect(clapFrame.clapIntensity).toBeGreaterThan(0.4);
    expect(clapFrame.highFreqRatio).toBeGreaterThan(0.3);
    expect(clapFrame.shoutTriggered).toBe(false);

    // Room echo 90ms later is suppressed by cooldown
    const echoFrame = analyzer.analyzeFrame(clap, SAMPLE_RATE, 390);
    expect(echoFrame.clapTriggered).toBe(false);

    // Second distinct clap after cooldown triggers cleanly (EMA was not poisoned by first clap)
    analyzer.analyzeFrame(quietRoom, SAMPLE_RATE, 500);
    const secondClap = analyzer.analyzeFrame(clap, SAMPLE_RATE, 620);
    expect(secondClap.clapTriggered).toBe(true);

    // Sustained loud vowels across multiple frames must NEVER trigger clap
    for (let i = 0; i < 10; i += 1) {
      const vowelFrame = analyzer.analyzeFrame(
        loudVowel,
        SAMPLE_RATE,
        1000 + i * 33
      );
      expect(vowelFrame.clapTriggered).toBe(false);
    }

    // Sustained high-frequency whistle (tonal, low crest factor) must NEVER trigger clap
    for (let i = 0; i < 6; i += 1) {
      const whistleFrame = analyzer.analyzeFrame(
        highWhistle,
        SAMPLE_RATE,
        2000 + i * 33
      );
      expect(whistleFrame.clapTriggered).toBe(false);
    }
  });

  it('responds cleanly to quiet built-in laptop/iPad microphones via default Mic Gain and caps noisy calibration', () => {
    const analyzer = createVoiceSignalAnalyzer();
    analyzer.setInputGain(VOICE_MIC_GAIN_DEFAULT);
    expect(analyzer.getInputGain()).toBeGreaterThanOrEqual(2.0);

    // Typical quiet laptop mic speaking amplitude (~0.025 raw RMS)
    const quietSpeech = makeSineBuffer(220, 0.036);
    let speechFrame = analyzer.analyzeFrame(quietSpeech, SAMPLE_RATE, 100);
    for (let i = 1; i <= 5; i += 1) {
      speechFrame = analyzer.analyzeFrame(quietSpeech, SAMPLE_RATE, 100 + i * 33);
    }
    expect(speechFrame.smoothedLevel).toBeGreaterThan(0.2);
    expect(speechFrame.pitchHz).not.toBeNull();

    // Calibration in a noisy room auto-lowers Mic Gain and caps noiseFloorRms so louder voices still register
    analyzer.startCalibration(500, 100);
    const loudRoom = makePseudoNoiseBuffer(0.18, 19);
    analyzer.analyzeFrame(loudRoom, SAMPLE_RATE, 540);
    const calibrated = analyzer.analyzeFrame(loudRoom, SAMPLE_RATE, 620);
    expect(calibrated.noiseFloorRms).toBeLessThanOrEqual(0.08);
    expect(analyzer.getInputGain()).toBeLessThan(1.0);

    // Calibration on a very quiet iPad-like mic (~0.0017 RMS) auto-boosts Mic Gain strongly (6x–14x)
    analyzer.startCalibration(700, 100);
    const veryQuietIpadMic = makePseudoNoiseBuffer(0.003, 31);
    analyzer.analyzeFrame(veryQuietIpadMic, SAMPLE_RATE, 740);
    analyzer.analyzeFrame(veryQuietIpadMic, SAMPLE_RATE, 820);
    expect(analyzer.getInputGain()).toBeGreaterThanOrEqual(6.0);
    // And soft iPad speech (~0.008 raw RMS) now clearly registers after calibration
    const softIpadSpeech = makeSineBuffer(220, 0.012);
    let ipadFrame = analyzer.analyzeFrame(softIpadSpeech, SAMPLE_RATE, 900);
    for (let i = 1; i <= 5; i += 1) {
      ipadFrame = analyzer.analyzeFrame(softIpadSpeech, SAMPLE_RATE, 900 + i * 33);
    }
    expect(ipadFrame.smoothedLevel).toBeGreaterThan(0.35);

    // Lowering Mic Gain manually rescales noiseFloorRms proportionally instead of trapping speech below the old floor
    const floorBefore = analyzer.getNoiseFloorRms();
    analyzer.setInputGain(1.0);
    expect(analyzer.getNoiseFloorRms()).toBeLessThan(floorBefore);
  });
});
