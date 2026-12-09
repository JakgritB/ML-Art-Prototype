import { describe, expect, it, vi } from 'vitest';
import type { ActorBlackoutCompositor } from '@/lib/vision/actor-blackout-mask';
import type { ConfidenceMaskFrame } from '@/lib/vision/mediapipe';
import {
  buildFeatheredAlphaMaskRgba,
  computeCoverDrawRect,
  createRebelShadowCompositor,
  type Compositor2DContextLike,
  type DrawableCloseableBitmap,
  type Offscreen2DSurface,
} from './compositor';
import { resolveShadowRenderPlan } from './shadow-controller';

function createFakeContext(name: string) {
  const ops: string[] = [];
  let shadowBlurValue = 0;
  let maxShadowBlurSeen = 0;

  const ctx: Compositor2DContextLike & {
    ops: string[];
    getMaxShadowBlurSeen(): number;
  } = {
    ops,
    getMaxShadowBlurSeen: () => maxShadowBlurSeen,
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '#000000',
    get shadowBlur() {
      return shadowBlurValue;
    },
    set shadowBlur(val: number) {
      shadowBlurValue = val;
      if (val > maxShadowBlurSeen) maxShadowBlurSeen = val;
    },
    save: vi.fn(() => ops.push(`${name}:save`)),
    restore: vi.fn(() => ops.push(`${name}:restore`)),
    clearRect: vi.fn((x: number, y: number, w: number, h: number) =>
      ops.push(`${name}:clearRect(${x},${y},${w},${h})`)
    ),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) =>
      ops.push(`${name}:fillRect(${String(ctx.fillStyle)},${x},${y},${w},${h})`)
    ),
    translate: vi.fn((x: number, y: number) =>
      ops.push(`${name}:translate(${x},${y})`)
    ),
    scale: vi.fn((x: number, y: number) => ops.push(`${name}:scale(${x},${y})`)),
    drawImage: vi.fn(
      (image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number) => {
        const tag =
          typeof image === 'object' && image !== null && 'kind' in image
            ? String((image as { kind: string }).kind)
            : 'image';
        ops.push(
          `${name}:drawImage(${tag},${ctx.globalCompositeOperation},${dx},${dy},${dw},${dh})`
        );
      }
    ),
    createRadialGradient: vi.fn(() => {
      ops.push(`${name}:createRadialGradient`);
      return {
        addColorStop: vi.fn(),
      } as unknown as CanvasGradient;
    }),
  };

  return ctx;
}

function createFakeOffscreenSurface(name: string): Offscreen2DSurface & {
  ctx: ReturnType<typeof createFakeContext>;
} {
  const ctx = createFakeContext(name);
  return {
    width: 0,
    height: 0,
    ctx,
    source: { kind: name } as unknown as CanvasImageSource,
    putRgba: vi.fn(),
    dispose: vi.fn(),
  };
}

function makeMask(width = 8, height = 6, fill = 0.9): ConfidenceMaskFrame {
  return {
    width,
    height,
    data: new Float32Array(width * height).fill(fill),
  };
}

describe('RebelShadowCompositor — Hardware Sensor Seam', () => {
  it('builds smoothstep-feathered alpha RGBA from confidence masks and computes aspect-preserving cover draw rects', () => {
    const mask: ConfidenceMaskFrame = {
      width: 4,
      height: 1,
      data: new Float32Array([0.0, 0.34, 0.53, 0.95]),
    };

    const rgba = buildFeatheredAlphaMaskRgba(mask);
    expect(rgba.length).toBe(16);
    // Low confidence -> transparent
    expect(rgba[3]).toBe(0);
    expect(rgba[7]).toBe(0);
    // Mid confidence -> partial smoothstep alpha
    expect(rgba[11]).toBeGreaterThan(80);
    expect(rgba[11]).toBeLessThan(180);
    // High confidence -> solid opaque white alpha
    expect(rgba[12]).toBe(255);
    expect(rgba[13]).toBe(255);
    expect(rgba[14]).toBe(255);
    expect(rgba[15]).toBe(255);

    // 16:9 video covering 4:3 stage crops horizontally, centered
    expect(computeCoverDrawRect(1280, 720, 800, 600)).toEqual({
      x: -133,
      y: 0,
      width: 1067,
      height: 600,
    });
    // Matching aspect ratio fills exact stage
    expect(computeCoverDrawRect(640, 360, 1280, 720)).toEqual({
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
    });
  });

  it('in iPad Mode, draws camera backdrop + horizontally flipped Opposite Silhouette without Actor Blackout Mask or ctx.shadowBlur', () => {
    const createdSurfaces: Record<
      string,
      ReturnType<typeof createFakeOffscreenSurface>
    > = {};
    const blackoutCompositor: ActorBlackoutCompositor = {
      composite: vi.fn(() => true),
      dispose: vi.fn(),
    };

    const compositor = createRebelShadowCompositor({
      createSurface: (role) => {
        const s = createFakeOffscreenSurface(role);
        createdSurfaces[role] = s;
        return s;
      },
      blackoutCompositor,
    });

    const targetCtx = createFakeContext('stage');
    const video = { kind: 'live-video' } as unknown as CanvasImageSource;
    const plan = resolveShadowRenderPlan({
      displayMode: 'ipad',
      appearance: 'silhouette',
      behavior: 'opposite',
      calibration: { blackoutMaskEnabled: true },
    });

    const result = compositor.renderFrame({
      targetCtx,
      video,
      videoWidth: 1280,
      videoHeight: 720,
      mask: makeMask(8, 6, 0.9),
      targetWidth: 960,
      targetHeight: 540,
      plan,
      transform: {
        behavior: 'opposite',
        source: 'live',
        bitmap: null,
        flipHorizontal: true,
        shadowCentroidX: 0.25,
        shadowCentroidY: 0.5,
        offsetXNormalized: 0,
        offsetYNormalized: 0,
        opacityMultiplier: 1,
        isFrozen: false,
        actualDelayMs: 0,
        delaySatisfied: true,
      },
      calibration: {
        blackoutMaskEnabled: true,
        blackoutPaddingPx: 12,
        mirror: true,
        fullscreen: false,
      },
      mirrorVideo: true,
    });

    expect(result.rendered).toBe(true);
    // Downscaled cutout buffer stays <= 480x270
    expect(createdSurfaces.cutout.width).toBe(480);
    expect(createdSurfaces.cutout.height).toBe(270);
    // Cutout masked using destination-in
    expect(
      createdSurfaces.cutout.ctx.ops.some((op) =>
        op.includes('drawImage(mask,destination-in')
      )
    ).toBe(true);
    // Stage drew live camera AND silhouette flipped horizontally
    expect(
      targetCtx.ops.some((op) => op.includes('drawImage(live-video'))
    ).toBe(true);
    expect(
      targetCtx.ops.some((op) => op.includes('drawImage(silhouette,source-over'))
    ).toBe(true);
    expect(targetCtx.ops).toContain('stage:scale(-1,1)');
    // iPad Mode must NEVER invoke Actor Blackout Mask or radial spotlight
    expect(blackoutCompositor.composite).not.toHaveBeenCalled();
    expect(targetCtx.createRadialGradient).not.toHaveBeenCalled();
    // Never uses ctx.shadowBlur anywhere
    expect(targetCtx.getMaxShadowBlurSeen()).toBe(0);

    compositor.dispose();
    expect(blackoutCompositor.dispose).toHaveBeenCalledTimes(1);
    expect(createdSurfaces.cutout.dispose).toHaveBeenCalledTimes(1);
    expect(createdSurfaces.mask.dispose).toHaveBeenCalledTimes(1);
    expect(createdSurfaces.silhouette.dispose).toHaveBeenCalledTimes(1);
  });

  it('in Projector Mode with Silhouette, renders pure #000000 backdrop (no raw camera), spotlight halo + luminous rim (without shadowBlur), and Actor Blackout Mask last', () => {
    const createdSurfaces: Record<
      string,
      ReturnType<typeof createFakeOffscreenSurface>
    > = {};
    const stageEvents: string[] = [];

    const blackoutCompositor: ActorBlackoutCompositor = {
      composite: vi.fn(() => {
        stageEvents.push('actor-blackout');
        return true;
      }),
      dispose: vi.fn(),
    };

    const compositor = createRebelShadowCompositor({
      createSurface: (role) => {
        const s = createFakeOffscreenSurface(role);
        createdSurfaces[role] = s;
        return s;
      },
      blackoutCompositor,
    });

    const targetCtx = createFakeContext('stage');
    const origFillRect = targetCtx.fillRect;
    targetCtx.fillRect = vi.fn((x: number, y: number, w: number, h: number) => {
      if (targetCtx.fillStyle === '#000000') {
        stageEvents.push('backdrop:#000000');
      } else {
        stageEvents.push('spotlight-halo');
      }
      origFillRect(x, y, w, h);
    });
    const origDrawImage = targetCtx.drawImage;
    targetCtx.drawImage = vi.fn(
      (img: CanvasImageSource, dx: number, dy: number, dw: number, dh: number) => {
        const tag =
          typeof img === 'object' && img !== null && 'kind' in img
            ? String((img as { kind: string }).kind)
            : 'image';
        stageEvents.push(`draw:${tag}`);
        origDrawImage(img, dx, dy, dw, dh);
      }
    );

    const video = { kind: 'live-video' } as unknown as CanvasImageSource;
    const plan = resolveShadowRenderPlan({
      displayMode: 'projector',
      appearance: 'silhouette',
      behavior: 'opposite',
      calibration: { blackoutMaskEnabled: true },
    });

    compositor.renderFrame({
      targetCtx,
      video,
      videoWidth: 640,
      videoHeight: 360,
      mask: makeMask(8, 6, 0.9),
      targetWidth: 1280,
      targetHeight: 720,
      plan,
      transform: {
        behavior: 'opposite',
        source: 'live',
        bitmap: null,
        flipHorizontal: true,
        shadowCentroidX: 0.75,
        shadowCentroidY: 0.5,
        offsetXNormalized: 0,
        offsetYNormalized: 0,
        opacityMultiplier: 1,
        isFrozen: false,
        actualDelayMs: 0,
        delaySatisfied: true,
      },
      calibration: {
        blackoutMaskEnabled: true,
        blackoutPaddingPx: 16,
        mirror: false,
        fullscreen: false,
      },
      mirrorVideo: false,
    });

    // Strict Projector Mode layer ordering: pure #000000 -> spotlight halo -> luminous rimmed silhouette -> Actor Blackout Mask
    expect(stageEvents).toEqual([
      'backdrop:#000000',
      'spotlight-halo',
      'draw:rimComposite',
      'actor-blackout',
    ]);
    // Raw camera feed MUST NOT be drawn in Projector Mode
    expect(stageEvents).not.toContain('draw:live-video');
    expect(targetCtx.createRadialGradient).toHaveBeenCalledTimes(1);
    expect(blackoutCompositor.composite).toHaveBeenCalledTimes(1);

    // Verify luminous rim outline stamped offscreen WITHOUT shadowBlur
    const rimDrawCount = createdSurfaces.rimComposite.ctx.ops.filter((op) =>
      op.includes('drawImage(rimTint')
    ).length;
    expect(rimDrawCount).toBeGreaterThanOrEqual(8);
    expect(createdSurfaces.rimComposite.ctx.getMaxShadowBlurSeen()).toBe(0);
    expect(targetCtx.getMaxShadowBlurSeen()).toBe(0);

    compositor.dispose();
    expect(createdSurfaces.rimComposite.dispose).toHaveBeenCalledTimes(1);
    expect(createdSurfaces.rimTint.dispose).toHaveBeenCalledTimes(1);
  });

  it('in Projector Mode with Live Cutout, projects delayed/frozen cutout bitmap directly on pure #000000 and masks actor with Actor Blackout Mask', () => {
    const blackoutCompositor: ActorBlackoutCompositor = {
      composite: vi.fn(() => true),
      dispose: vi.fn(),
    };

    const compositor = createRebelShadowCompositor({
      createSurface: (role) => createFakeOffscreenSurface(role),
      blackoutCompositor,
    });

    const targetCtx = createFakeContext('stage');
    const delayedBitmap = {
      kind: 'delayed-cutout-bitmap',
      width: 480,
      height: 270,
      close: vi.fn<() => void>(),
    } as unknown as DrawableCloseableBitmap;

    const plan = resolveShadowRenderPlan({
      displayMode: 'projector',
      appearance: 'live-cutout',
      behavior: 'delayed-rebel',
      calibration: { blackoutMaskEnabled: true },
    });

    compositor.renderFrame({
      targetCtx,
      video: { kind: 'live-video' } as unknown as CanvasImageSource,
      videoWidth: 640,
      videoHeight: 360,
      mask: makeMask(8, 6, 0.9),
      targetWidth: 1280,
      targetHeight: 720,
      plan,
      transform: {
        behavior: 'delayed-rebel',
        source: 'delayed',
        bitmap: delayedBitmap,
        flipHorizontal: false,
        shadowCentroidX: 0.3,
        shadowCentroidY: 0.5,
        offsetXNormalized: 0,
        offsetYNormalized: 0,
        opacityMultiplier: 1,
        isFrozen: false,
        actualDelayMs: 1750,
        delaySatisfied: true,
      },
      calibration: {
        blackoutMaskEnabled: true,
        blackoutPaddingPx: 12,
        mirror: false,
        fullscreen: false,
      },
      mirrorVideo: false,
    });

    expect(
      targetCtx.ops.some((op) =>
        op.includes('drawImage(delayed-cutout-bitmap,source-over')
      )
    ).toBe(true);
    expect(
      targetCtx.ops.some((op) => op.includes('drawImage(live-video'))
    ).toBe(false);
    expect(targetCtx.createRadialGradient).not.toHaveBeenCalled();
    expect(blackoutCompositor.composite).toHaveBeenCalledTimes(1);

    compositor.dispose();
  });
});
