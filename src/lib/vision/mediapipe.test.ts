import { describe, expect, it, vi } from 'vitest';
import {
  StationCoordinator,
  StationLifecycleController,
} from '@/lib/lifecycle/station-lifecycle';
import {
  MEDIAPIPE_MODEL_URLS,
  createHandLandmarker,
  createImageSegmenter,
  createMonotonicTimestamp,
  createPoseLandmarker,
  resolvePersonConfidenceMaskIndex,
  runSegmenterFrameSafely,
  type ImageSegmenterLike,
  type MPMaskLike,
  type PoseLandmarkerLike,
  type VisionRuntimeBackend,
  type VisionWasmFileset,
} from './mediapipe';

function createFakeBackend(
  overrides: Partial<VisionRuntimeBackend> = {}
): {
  backend: VisionRuntimeBackend;
  resolveVisionFileset: ReturnType<typeof vi.fn>;
  createImageSegmenter: ReturnType<typeof vi.fn>;
  createHandLandmarker: ReturnType<typeof vi.fn>;
  createPoseLandmarker: ReturnType<typeof vi.fn>;
} {
  const fakeFileset = {
    wasmLoaderPath: 'fake/vision_wasm_internal.js',
    wasmBinaryPath: 'fake/vision_wasm_internal.wasm',
  } as VisionWasmFileset;

  const resolveVisionFileset = vi.fn().mockResolvedValue(fakeFileset);
  const createImageSegmenterMock = vi.fn().mockResolvedValue({
    segmentForVideo: vi.fn(),
    getLabels: () => ['background', 'person'],
    close: vi.fn(),
  });
  const createHandLandmarkerMock = vi.fn().mockResolvedValue({
    detectForVideo: vi.fn(),
    close: vi.fn(),
  });
  const createPoseLandmarkerMock = vi.fn().mockResolvedValue({
    detectForVideo: vi.fn(),
    close: vi.fn(),
  });

  const backend: VisionRuntimeBackend = {
    resolveVisionFileset: overrides.resolveVisionFileset ?? resolveVisionFileset,
    createImageSegmenter:
      overrides.createImageSegmenter ?? createImageSegmenterMock,
    createHandLandmarker:
      overrides.createHandLandmarker ?? createHandLandmarkerMock,
    createPoseLandmarker:
      overrides.createPoseLandmarker ?? createPoseLandmarkerMock,
  };

  return {
    backend,
    resolveVisionFileset,
    createImageSegmenter: createImageSegmenterMock,
    createHandLandmarker: createHandLandmarkerMock,
    createPoseLandmarker: createPoseLandmarkerMock,
  };
}

describe('MediaPipe Vision Loader — Hardware Sensor Seam', () => {
  it('loads ImageSegmenter with selfie_segmenter_landscape, VIDEO mode, confidence masks only, rejects selfie_multiclass, and closes on Station teardown', async () => {
    const fakeClose = vi.fn();
    const { backend, createImageSegmenter: createSegMock } = createFakeBackend({
      createImageSegmenter: vi.fn().mockResolvedValue({
        segmentForVideo: vi.fn(),
        getLabels: () => [],
        close: fakeClose,
      }),
    });

    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('rebel-shadow', {
      coordinator,
    });

    await controller.start(async (session) => {
      const managed = await createImageSegmenter({ backend, session });
      expect(managed.delegate).toBe('GPU');
      expect(managed.fallbackOccurred).toBe(false);
    });

    expect(backend.createImageSegmenter).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        runningMode: 'VIDEO',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
        baseOptions: expect.objectContaining({
          modelAssetPath: MEDIAPIPE_MODEL_URLS.selfieSegmenterLandscape,
          delegate: 'GPU',
        }),
      })
    );
    expect(MEDIAPIPE_MODEL_URLS.selfieSegmenterLandscape).toContain(
      'selfie_segmenter_landscape.tflite'
    );
    expect(MEDIAPIPE_MODEL_URLS.selfieSegmenterLandscape).not.toContain(
      'selfie_multiclass'
    );
    expect(createSegMock).not.toHaveBeenCalled();

    // Closing on Station exit guarantees WASM/WebGL heap release
    controller.stop();
    expect(fakeClose).toHaveBeenCalledTimes(1);

    // Must explicitly reject selfie_multiclass (#6142 iOS Safari GPU bug)
    await expect(
      createImageSegmenter({
        backend,
        modelAssetPath:
          'https://example.com/selfie_multiclass_256x256.tflite',
      })
    ).rejects.toThrow(/selfie_multiclass/i);
  });

  it('automatically falls back from GPU to CPU delegate when GPU initialization fails across Segmenter, HandLandmarker, and PoseLandmarker Lite', async () => {
    const gpuFailure = new Error("null is not an object (evaluating 't.alpha')");
    const segTask = { segmentForVideo: vi.fn(), close: vi.fn() };
    const handTask = { detectForVideo: vi.fn(), close: vi.fn() };
    const poseTask = { detectForVideo: vi.fn(), close: vi.fn() };

    const createSeg = vi
      .fn()
      .mockRejectedValueOnce(gpuFailure)
      .mockResolvedValueOnce(segTask);
    const createHand = vi
      .fn()
      .mockRejectedValueOnce(gpuFailure)
      .mockResolvedValueOnce(handTask);
    const createPose = vi
      .fn()
      .mockRejectedValueOnce(gpuFailure)
      .mockResolvedValueOnce(poseTask);

    const { backend } = createFakeBackend({
      createImageSegmenter: createSeg,
      createHandLandmarker: createHand,
      createPoseLandmarker: createPose,
    });

    const seg = await createImageSegmenter({ backend });
    expect(seg.delegate).toBe('CPU');
    expect(seg.fallbackOccurred).toBe(true);
    expect(seg.gpuError).toBe(gpuFailure);
    expect(createSeg).toHaveBeenCalledTimes(2);
    expect(createSeg.mock.calls[0][1].baseOptions.delegate).toBe('GPU');
    expect(createSeg.mock.calls[1][1].baseOptions.delegate).toBe('CPU');

    const hand = await createHandLandmarker({ backend, numHands: 2 });
    expect(hand.delegate).toBe('CPU');
    expect(hand.fallbackOccurred).toBe(true);
    expect(createHand.mock.calls[1][1]).toMatchObject({
      runningMode: 'VIDEO',
      numHands: 2,
      baseOptions: {
        modelAssetPath: MEDIAPIPE_MODEL_URLS.handLandmarker,
        delegate: 'CPU',
      },
    });

    const pose = await createPoseLandmarker({ backend });
    expect(pose.delegate).toBe('CPU');
    expect(pose.fallbackOccurred).toBe(true);
    expect(createPose.mock.calls[1][1]).toMatchObject({
      runningMode: 'VIDEO',
      numPoses: 1,
      outputSegmentationMasks: false,
      baseOptions: {
        modelAssetPath: MEDIAPIPE_MODEL_URLS.poseLandmarkerLite,
        delegate: 'CPU',
      },
    });

    seg.close();
    seg.close(); // idempotent
    expect(segTask.close).toHaveBeenCalledTimes(1);
  });

  it('closes every per-frame MPMask in finally even when rendering throws (#6193) and resolves person mask index for 1-mask and 2-mask models', () => {
    expect(resolvePersonConfidenceMaskIndex(1, [])).toBe(0);
    expect(resolvePersonConfidenceMaskIndex(2, [])).toBe(1);
    expect(resolvePersonConfidenceMaskIndex(2, ['background', 'person'])).toBe(
      1
    );
    expect(resolvePersonConfidenceMaskIndex(2, ['selfie', 'background'])).toBe(
      0
    );

    const bgMask: MPMaskLike = {
      width: 4,
      height: 2,
      getAsFloat32Array: () => new Float32Array(8).fill(0.9),
      close: vi.fn(),
    };
    const personData = new Float32Array([0, 0.2, 0.8, 1, 0, 0.4, 0.9, 1]);
    const personMask: MPMaskLike = {
      width: 4,
      height: 2,
      getAsFloat32Array: () => personData,
      close: vi.fn(),
    };

    const segmenter: ImageSegmenterLike = {
      getLabels: () => ['background', 'person'],
      segmentForVideo: (_frame, _ts, callback) => {
        callback({
          confidenceMasks: [bgMask, personMask],
        });
      },
      close: vi.fn(),
    };

    const observedFrames: Array<{ width: number; height: number; first: number }> = [];
    const stats = runSegmenterFrameSafely(
      segmenter,
      {} as TexImageSource,
      100,
      (mask) => {
        expect(mask).not.toBeNull();
        observedFrames.push({
          width: mask!.width,
          height: mask!.height,
          first: mask!.data[2],
        });
      }
    );

    expect(observedFrames).toHaveLength(1);
    expect(observedFrames[0].width).toBe(4);
    expect(observedFrames[0].height).toBe(2);
    expect(observedFrames[0].first).toBeCloseTo(0.8, 5);
    expect(stats).toEqual({ masksClosed: 2, hadMask: true });
    expect(bgMask.close).toHaveBeenCalledTimes(1);
    expect(personMask.close).toHaveBeenCalledTimes(1);

    // Must STILL close every mask when the render callback throws!
    const throwingMaskA: MPMaskLike = {
      width: 2,
      height: 2,
      getAsFloat32Array: () => new Float32Array(4).fill(1),
      close: vi.fn(),
    };
    const throwingMaskB: MPMaskLike = {
      width: 2,
      height: 2,
      getAsFloat32Array: () => new Float32Array(4).fill(0.5),
      close: vi.fn(),
    };
    const throwingSegmenter: ImageSegmenterLike = {
      segmentForVideo: (_frame, _ts, callback) => {
        callback({
          confidenceMasks: [throwingMaskA, throwingMaskB],
        });
      },
      close: vi.fn(),
    };

    let closedFromHook = 0;
    expect(() =>
      runSegmenterFrameSafely(
        throwingSegmenter,
        {} as TexImageSource,
        200,
        () => {
          throw new Error('Canvas render exploded');
        },
        {
          onMasksClosed: (count) => {
            closedFromHook += count;
          },
        }
      )
    ).toThrow('Canvas render exploded');

    expect(throwingMaskA.close).toHaveBeenCalledTimes(1);
    expect(throwingMaskB.close).toHaveBeenCalledTimes(1);
    expect(closedFromHook).toBe(2);
  });

  it('closes a newly loaded task immediately if the Station session aborted while loading and generates strictly monotonic timestamps', async () => {
    const lateTask: PoseLandmarkerLike = {
      detectForVideo: vi.fn(),
      close: vi.fn(),
    };
    let resolveLoad: ((task: PoseLandmarkerLike) => void) | null = null;
    const { backend } = createFakeBackend({
      createPoseLandmarker: vi.fn(
        () =>
          new Promise<PoseLandmarkerLike>((resolve) => {
            resolveLoad = resolve;
          })
      ),
    });

    const coordinator = new StationCoordinator();
    const controller = new StationLifecycleController('avatar', {
      coordinator,
    });

    const startPromise = controller.start(async (session) => {
      await createPoseLandmarker({ backend, session });
    });

    await vi.waitFor(() => {
      expect(resolveLoad).not.toBeNull();
    });
    controller.stop();
    resolveLoad!(lateTask);
    await startPromise;

    expect(lateTask.close).toHaveBeenCalledTimes(1);

    const nextTs = createMonotonicTimestamp();
    expect(nextTs(100)).toBe(100);
    expect(nextTs(100)).toBe(101);
    expect(nextTs(95)).toBe(102);
    expect(nextTs(250)).toBe(250);
  });
});
