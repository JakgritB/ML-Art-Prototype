import { computeRmsLevel } from '@/lib/diagnostics/mic-meter';

export interface PitchEstimate {
  readonly frequencyHz: number | null;
  readonly clarity: number;
}

export interface PitchEstimateOptions {
  readonly minHz?: number;
  readonly maxHz?: number;
  readonly threshold?: number;
  readonly minRms?: number;
  readonly scratch?: Float32Array;
}

export const VOICE_MIC_GAIN_MIN = 0.3;
export const VOICE_MIC_GAIN_MAX = 20.0;
export const VOICE_MIC_GAIN_DEFAULT = 2.2;

export interface VoiceSignalAnalyzerConfig {
  readonly inputGain?: number;
  readonly initialNoiseFloorRms?: number;
  readonly minNoiseFloorRms?: number;
  readonly noiseGateMultiplier?: number;
  readonly defaultCalibrationDurationMs?: number;
  readonly minPitchHz?: number;
  readonly maxPitchHz?: number;
  readonly shoutMinRms?: number;
  readonly shoutFloorMultiplier?: number;
  readonly shoutCooldownMs?: number;
  readonly clapMinRms?: number;
  readonly clapOnsetRatio?: number;
  readonly clapMinHighFreqRatio?: number;
  readonly clapMinCrestFactor?: number;
  readonly clapCooldownMs?: number;
}

export interface VoiceAnalysisFrame {
  readonly timestampMs: number;
  readonly rawRms: number;
  readonly excessRms: number;
  readonly smoothedLevel: number;
  readonly noiseFloorRms: number;
  readonly adaptiveFloorRms: number;
  readonly highFreqRatio: number;
  readonly crestFactor: number;
  readonly isCalibrating: boolean;
  readonly calibrationProgress: number;
  readonly whisperIntensity: number;
  readonly pitchHz: number | null;
  readonly pitchClarity: number;
  readonly normalizedPitch: number;
  readonly auroraHue: number;
  readonly auroraElevation: number;
  readonly auroraIntensity: number;
  readonly shoutTriggered: boolean;
  readonly shoutIntensity: number;
  readonly clapTriggered: boolean;
  readonly clapIntensity: number;
}

export interface VoiceSignalAnalyzer {
  startCalibration(nowMs: number, durationMs?: number): void;
  getNoiseFloorRms(): number;
  setInputGain(gain: number): void;
  getInputGain(): number;
  analyzeFrame(
    samples: ArrayLike<number>,
    sampleRate: number,
    timestampMs: number
  ): VoiceAnalysisFrame;
  reset(): void;
}

const DEFAULT_INITIAL_NOISE_FLOOR = 0.008;
const DEFAULT_MIN_NOISE_FLOOR = 0.0025;
const MAX_CALIBRATED_NOISE_FLOOR = 0.08;
const AUTO_GAIN_TARGET_FLOOR = 0.015;
const AUTO_GAIN_MIN = 0.3;
const AUTO_GAIN_MAX = 14.0;
const AUTO_GAIN_SILENT_DEFAULT = 8.0;
const DEFAULT_NOISE_GATE_MULTIPLIER = 1.4;
const DEFAULT_CALIBRATION_DURATION_MS = 1000;
const DEFAULT_MIN_PITCH_HZ = 80;
const DEFAULT_MAX_PITCH_HZ = 1000;
const DEFAULT_YIN_THRESHOLD = 0.18;
const PITCH_NORM_MIN_HZ = 90;
const PITCH_NORM_MAX_HZ = 720;
const DEFAULT_SHOUT_MIN_RMS = 0.14;
const DEFAULT_SHOUT_FLOOR_MULTIPLIER = 4.0;
const DEFAULT_SHOUT_COOLDOWN_MS = 450;
const DEFAULT_CLAP_MIN_RMS = 0.025;
const DEFAULT_CLAP_ONSET_RATIO = 2.4;
const DEFAULT_CLAP_MIN_HIGH_FREQ_RATIO = 0.25;
const DEFAULT_CLAP_MIN_CREST_FACTOR = 2.4;
const DEFAULT_CLAP_COOLDOWN_MS = 260;
const CLAP_HIGHPASS_CUTOFF_HZ = 1800;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function computeHighFrequencyRatio(
  samples: ArrayLike<number>,
  sampleRate: number,
  cutoffHz = CLAP_HIGHPASS_CUTOFF_HZ
): number {
  const length = samples.length;
  if (length < 4 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return 0;
  }

  // 2-pole cascaded RC high-pass filter cleanly separates >1.8kHz clap snap from speech/vowel fundamentals
  const dt = 1 / sampleRate;
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const alpha = rc / (rc + dt);

  let totalEnergy = 0;
  let highEnergy = 0;

  let prevIn1 = samples[0];
  let prevOut1 = 0;
  let prevIn2 = 0;
  let prevOut2 = 0;

  for (let i = 0; i < length; i += 1) {
    const x = samples[i];
    totalEnergy += x * x;

    const y1 = alpha * (prevOut1 + x - prevIn1);
    prevIn1 = x;
    prevOut1 = y1;

    const y2 = alpha * (prevOut2 + y1 - prevIn2);
    prevIn2 = y1;
    prevOut2 = y2;

    highEnergy += y2 * y2;
  }

  if (totalEnergy <= 1e-12) return 0;
  return clamp(highEnergy / totalEnergy, 0, 1);
}

export function computeCrestFactor(
  samples: ArrayLike<number>,
  rms: number
): number {
  const length = samples.length;
  if (length === 0 || !Number.isFinite(rms) || rms <= 1e-9) {
    return 0;
  }
  let peak = 0;
  for (let i = 0; i < length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  return peak / rms;
}

export function estimatePitchHz(
  samples: ArrayLike<number>,
  sampleRate: number,
  options: PitchEstimateOptions = {}
): PitchEstimate {
  const length = samples.length;
  if (length < 32 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return { frequencyHz: null, clarity: 0 };
  }

  const minRms = options.minRms ?? 0.01;
  const rms = computeRmsLevel(samples);
  if (rms < minRms) {
    return { frequencyHz: null, clarity: 0 };
  }

  const minHz = options.minHz ?? DEFAULT_MIN_PITCH_HZ;
  const maxHz = options.maxHz ?? DEFAULT_MAX_PITCH_HZ;
  const threshold = options.threshold ?? DEFAULT_YIN_THRESHOLD;

  const halfLength = Math.floor(length / 2);
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(halfLength - 1, Math.ceil(sampleRate / minHz));

  if (maxLag <= minLag) {
    return { frequencyHz: null, clarity: 0 };
  }

  const windowSize = halfLength;
  const cmndf =
    options.scratch && options.scratch.length > maxLag
      ? options.scratch
      : new Float32Array(maxLag + 1);

  cmndf[0] = 1;
  let runningSum = 0;

  for (let tau = 1; tau <= maxLag; tau += 1) {
    let diffSum = 0;
    for (let j = 0; j < windowSize; j += 1) {
      const delta = samples[j] - samples[j + tau];
      diffSum += delta * delta;
    }
    runningSum += diffSum;
    cmndf[tau] = runningSum > 0 ? (diffSum * tau) / runningSum : 1;
  }

  let bestTau = -1;
  for (let tau = minLag; tau <= maxLag; tau += 1) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxLag && cmndf[tau + 1] < cmndf[tau]) {
        tau += 1;
      }
      bestTau = tau;
      break;
    }
  }

  if (bestTau < minLag) {
    return { frequencyHz: null, clarity: 0 };
  }

  // Parabolic interpolation around bestTau for sub-sample frequency precision
  let betterTau = bestTau;
  if (bestTau > 1 && bestTau < maxLag) {
    const s0 = cmndf[bestTau - 1];
    const s1 = cmndf[bestTau];
    const s2 = cmndf[bestTau + 1];
    const denom = 2 * (s0 - 2 * s1 + s2);
    if (Math.abs(denom) > 1e-9) {
      const shift = clamp((s0 - s2) / denom, -0.5, 0.5);
      betterTau = bestTau + shift;
    }
  }

  const frequencyHz = sampleRate / betterTau;
  const clarity = clamp(1 - cmndf[bestTau], 0, 1);

  if (
    !Number.isFinite(frequencyHz) ||
    frequencyHz < minHz ||
    frequencyHz > maxHz
  ) {
    return { frequencyHz: null, clarity: 0 };
  }

  return { frequencyHz, clarity };
}

export function mapPitchToNormalized(
  frequencyHz: number,
  minHz = PITCH_NORM_MIN_HZ,
  maxHz = PITCH_NORM_MAX_HZ
): number {
  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) return 0;
  const logMin = Math.log2(minHz);
  const logMax = Math.log2(maxHz);
  return clamp((Math.log2(frequencyHz) - logMin) / (logMax - logMin), 0, 1);
}

/**
 * Maps normalized pitch (0 = deep low voice, 1 = high singing pitch)
 * smoothly from deep blue/indigo (235 deg) -> violet (280 deg) -> magenta (330 deg) -> warm gold (42 deg).
 */
export function mapPitchToAuroraHue(normalizedPitch: number): number {
  const t = clamp(normalizedPitch, 0, 1);
  return (235 + t * 167) % 360;
}

function computeWhisperIntensity(excessRms: number): number {
  const start = 0.006;
  const peak = 0.055;
  const upperFadeEnd = 0.24;

  if (excessRms <= start) return 0;
  if (excessRms <= peak) {
    return clamp((excessRms - start) / (peak - start), 0, 1);
  }
  if (excessRms >= upperFadeEnd) return 0.15;
  const fadeT = (excessRms - peak) / (upperFadeEnd - peak);
  return clamp(1 - fadeT * 0.85, 0.15, 1);
}

export function createVoiceSignalAnalyzer(
  config: VoiceSignalAnalyzerConfig = {}
): VoiceSignalAnalyzer {
  const initialNoiseFloorRms =
    config.initialNoiseFloorRms ?? DEFAULT_INITIAL_NOISE_FLOOR;
  const minNoiseFloorRms = config.minNoiseFloorRms ?? DEFAULT_MIN_NOISE_FLOOR;
  const noiseGateMultiplier =
    config.noiseGateMultiplier ?? DEFAULT_NOISE_GATE_MULTIPLIER;
  const defaultCalibrationDurationMs =
    config.defaultCalibrationDurationMs ?? DEFAULT_CALIBRATION_DURATION_MS;
  const minPitchHz = config.minPitchHz ?? DEFAULT_MIN_PITCH_HZ;
  const maxPitchHz = config.maxPitchHz ?? DEFAULT_MAX_PITCH_HZ;
  const shoutMinRms = config.shoutMinRms ?? DEFAULT_SHOUT_MIN_RMS;
  const shoutFloorMultiplier =
    config.shoutFloorMultiplier ?? DEFAULT_SHOUT_FLOOR_MULTIPLIER;
  const shoutCooldownMs = config.shoutCooldownMs ?? DEFAULT_SHOUT_COOLDOWN_MS;
  const clapMinRms = config.clapMinRms ?? DEFAULT_CLAP_MIN_RMS;
  const clapOnsetRatio = config.clapOnsetRatio ?? DEFAULT_CLAP_ONSET_RATIO;
  const clapMinHighFreqRatio =
    config.clapMinHighFreqRatio ?? DEFAULT_CLAP_MIN_HIGH_FREQ_RATIO;
  const clapMinCrestFactor =
    config.clapMinCrestFactor ?? DEFAULT_CLAP_MIN_CREST_FACTOR;
  const clapCooldownMs = config.clapCooldownMs ?? DEFAULT_CLAP_COOLDOWN_MS;

  let inputGain = clamp(config.inputGain ?? 1, VOICE_MIC_GAIN_MIN, VOICE_MIC_GAIN_MAX);
  let noiseFloorRms = Math.max(minNoiseFloorRms, initialNoiseFloorRms);
  let adaptiveFloorRms = noiseFloorRms;
  let smoothedRms = 0;
  let smoothedNormalizedPitch = 0.35;
  let yinScratch = new Float32Array(1025);
  let scaledScratch = new Float32Array(2048);
  let lastShoutMs = -Infinity;
  let lastClapMs = -Infinity;

  let calibrating = false;
  let calibrationStartMs = 0;
  let calibrationDurationMs = defaultCalibrationDurationMs;
  let calibrationRmsSum = 0;
  let calibrationRmsPeak = 0;
  let calibrationFrameCount = 0;

  return {
    startCalibration(nowMs: number, durationMs = defaultCalibrationDurationMs) {
      calibrating = true;
      calibrationStartMs = nowMs;
      calibrationDurationMs = Math.max(100, durationMs);
      calibrationRmsSum = 0;
      calibrationRmsPeak = 0;
      calibrationFrameCount = 0;
    },

    getNoiseFloorRms(): number {
      return noiseFloorRms;
    },

    setInputGain(gain: number) {
      const nextGain = clamp(gain, VOICE_MIC_GAIN_MIN, VOICE_MIC_GAIN_MAX);
      if (inputGain > 0 && nextGain !== inputGain) {
        const ratio = nextGain / inputGain;
        noiseFloorRms = clamp(
          noiseFloorRms * ratio,
          minNoiseFloorRms,
          MAX_CALIBRATED_NOISE_FLOOR
        );
        adaptiveFloorRms = clamp(
          adaptiveFloorRms * ratio,
          minNoiseFloorRms,
          MAX_CALIBRATED_NOISE_FLOOR
        );
      }
      inputGain = nextGain;
    },

    getInputGain(): number {
      return inputGain;
    },

    reset() {
      noiseFloorRms = Math.max(minNoiseFloorRms, initialNoiseFloorRms);
      adaptiveFloorRms = noiseFloorRms;
      smoothedRms = 0;
      smoothedNormalizedPitch = 0.35;
      lastShoutMs = -Infinity;
      lastClapMs = -Infinity;
      calibrating = false;
      calibrationRmsSum = 0;
      calibrationRmsPeak = 0;
      calibrationFrameCount = 0;
    },

    analyzeFrame(
      rawSamples: ArrayLike<number>,
      sampleRate: number,
      timestampMs: number
    ): VoiceAnalysisFrame {
      let samples: ArrayLike<number> = rawSamples;
      if (inputGain !== 1 && rawSamples.length > 0) {
        if (scaledScratch.length < rawSamples.length) {
          scaledScratch = new Float32Array(rawSamples.length);
        }
        const view = scaledScratch.subarray(0, rawSamples.length);
        for (let i = 0; i < rawSamples.length; i += 1) {
          view[i] = clamp(rawSamples[i] * inputGain, -1, 1);
        }
        samples = view;
      }

      const rawRms = computeRmsLevel(samples);
      const highFreqRatio = computeHighFrequencyRatio(samples, sampleRate);
      const crestFactor = computeCrestFactor(samples, rawRms);

      let calibrationProgress = 0;
      if (calibrating) {
        const unGainedRms = computeRmsLevel(rawSamples);
        calibrationRmsSum += unGainedRms;
        if (unGainedRms > calibrationRmsPeak) {
          calibrationRmsPeak = unGainedRms;
        }
        calibrationFrameCount += 1;
        const elapsed = Math.max(0, timestampMs - calibrationStartMs);
        calibrationProgress = clamp(elapsed / calibrationDurationMs, 0, 1);

        if (elapsed >= calibrationDurationMs) {
          const avgUnGainedFloor =
            calibrationFrameCount > 0
              ? calibrationRmsSum / calibrationFrameCount
              : noiseFloorRms / Math.max(0.1, inputGain);
          const effectiveUnGainedFloor = Math.max(
            avgUnGainedFloor * 1.25,
            calibrationRmsPeak * 0.95
          );

          // Auto-tune Mic Gain across both hot Windows AGC mics (0.3x–0.8x)
          // and quiet iPad Safari MEMS mics (6x–14x) so ambient room noise sits
          // cleanly below the gate while speech/claps/shouts have full dynamic range.
          const rawAutoGain =
            avgUnGainedFloor < 0.0006
              ? AUTO_GAIN_SILENT_DEFAULT
              : AUTO_GAIN_TARGET_FLOOR / avgUnGainedFloor;
          inputGain =
            Math.round(clamp(rawAutoGain, AUTO_GAIN_MIN, AUTO_GAIN_MAX) * 10) / 10;

          noiseFloorRms = clamp(
            effectiveUnGainedFloor * inputGain,
            minNoiseFloorRms,
            MAX_CALIBRATED_NOISE_FLOOR
          );
          adaptiveFloorRms = noiseFloorRms;
          smoothedRms = 0;
          calibrating = false;
          calibrationProgress = 1;
        }

        return {
          timestampMs,
          rawRms,
          excessRms: 0,
          smoothedLevel: 0,
          noiseFloorRms,
          adaptiveFloorRms,
          highFreqRatio,
          crestFactor,
          isCalibrating: calibrating,
          calibrationProgress,
          whisperIntensity: 0,
          pitchHz: null,
          pitchClarity: 0,
          normalizedPitch: smoothedNormalizedPitch,
          auroraHue: mapPitchToAuroraHue(smoothedNormalizedPitch),
          auroraElevation: smoothedNormalizedPitch,
          auroraIntensity: 0,
          shoutTriggered: false,
          shoutIntensity: 0,
          clapTriggered: false,
          clapIntensity: 0,
        };
      }

      const gate = noiseFloorRms * noiseGateMultiplier;
      const excessRms =
        rawRms > gate ? Math.sqrt(Math.max(0, rawRms * rawRms - gate * gate)) : 0;

      const alpha = excessRms > smoothedRms ? 0.5 : 0.2;
      smoothedRms = smoothedRms + alpha * (excessRms - smoothedRms);

      const smoothedLevel = clamp(smoothedRms / 0.12, 0, 1);
      const whisperIntensity = computeWhisperIntensity(smoothedRms);

      let pitchHz: number | null = null;
      let pitchClarity = 0;

      if (excessRms > 0.004) {
        const neededScratch = Math.ceil(sampleRate / minPitchHz) + 2;
        if (yinScratch.length < neededScratch) {
          yinScratch = new Float32Array(neededScratch);
        }
        const pitch = estimatePitchHz(samples, sampleRate, {
          minHz: minPitchHz,
          maxHz: maxPitchHz,
          minRms: gate,
          scratch: yinScratch,
        });
        pitchHz = pitch.frequencyHz;
        pitchClarity = pitch.clarity;

        if (pitchHz !== null && pitchClarity >= 0.72) {
          const targetNorm = mapPitchToNormalized(pitchHz);
          smoothedNormalizedPitch =
            smoothedNormalizedPitch +
            0.35 * (targetNorm - smoothedNormalizedPitch);
        }
      }

      // Clap transient detection: adaptive EMA baseline + sharp onset + high-frequency snap + impulsive crest
      const clapBaseline = Math.max(adaptiveFloorRms, noiseFloorRms, 0.004);
      const onsetRatio = rawRms / clapBaseline;
      const clapEnergyThreshold = Math.max(clapMinRms, noiseFloorRms * 2.5);
      const isImpulsiveClapShape =
        rawRms >= clapEnergyThreshold &&
        onsetRatio >= clapOnsetRatio &&
        highFreqRatio >= clapMinHighFreqRatio &&
        crestFactor >= clapMinCrestFactor;

      let clapTriggered = false;
      let clapIntensity = 0;
      if (
        isImpulsiveClapShape &&
        timestampMs - lastClapMs >= clapCooldownMs
      ) {
        clapTriggered = true;
        clapIntensity = clamp(
          (onsetRatio / 7) * 0.6 + highFreqRatio * 0.4,
          0.45,
          1
        );
        lastClapMs = timestampMs;
      }

      // Update adaptive EMA floor only on non-impulsive frames so a single clap doesn't mask rhythmic claps,
      // while sustained loud vowels quickly pull adaptiveFloorRms up to suppress false clap triggers.
      if (!isImpulsiveClapShape) {
        const emaAlpha = rawRms > adaptiveFloorRms ? 0.22 : 0.08;
        adaptiveFloorRms = Math.max(
          minNoiseFloorRms,
          adaptiveFloorRms + emaAlpha * (rawRms - adaptiveFloorRms)
        );
      }

      // Shout peak detection (suppressed on pure impulsive clap spikes so claps and shouts stay visually distinct)
      const shoutThreshold = Math.max(
        shoutMinRms,
        noiseFloorRms * shoutFloorMultiplier
      );
      let shoutTriggered = false;
      let shoutIntensity = 0;
      if (
        !isImpulsiveClapShape &&
        rawRms >= shoutThreshold &&
        timestampMs - lastShoutMs >= shoutCooldownMs
      ) {
        shoutTriggered = true;
        shoutIntensity = clamp(
          (rawRms - shoutThreshold * 0.7) / (0.65 - shoutThreshold * 0.7),
          0.35,
          1
        );
        lastShoutMs = timestampMs;
      }

      return {
        timestampMs,
        rawRms,
        excessRms,
        smoothedLevel,
        noiseFloorRms,
        adaptiveFloorRms,
        highFreqRatio,
        crestFactor,
        isCalibrating: false,
        calibrationProgress: 0,
        whisperIntensity,
        pitchHz,
        pitchClarity,
        normalizedPitch: smoothedNormalizedPitch,
        auroraHue: mapPitchToAuroraHue(smoothedNormalizedPitch),
        auroraElevation: smoothedNormalizedPitch,
        auroraIntensity: smoothedLevel,
        shoutTriggered,
        shoutIntensity,
        clapTriggered,
        clapIntensity,
      };
    },
  };
}
