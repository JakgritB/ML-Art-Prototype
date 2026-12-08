import { describe, expect, it, vi } from 'vitest';
import {
  AVATAR_STYLES,
  createIdleAvatarSkeleton,
  type AvatarStyleId,
} from './pose-retargeting';
import {
  createAvatarPuppetRenderer,
  type GlowSpriteResource,
  type PuppetCanvas2DContext,
} from './puppet-renderer';

function createRecordingCanvasContext() {
  const ops: Array<{ op: string; args: unknown[] }> = [];
  let shadowBlurAssignments = 0;
  let globalCompositeOperation: GlobalCompositeOperation = 'source-over';
  let globalAlpha = 1;
  let fillStyle: string | CanvasGradient | CanvasPattern = '#000000';
  let strokeStyle: string | CanvasGradient | CanvasPattern = '#000000';
  let lineWidth = 1;
  let lineCap: CanvasLineCap = 'butt';
  let lineJoin: CanvasLineJoin = 'miter';

  const makeGradient = () =>
    ({
      addColorStop: vi.fn(),
    }) as unknown as CanvasGradient;

  const ctx = {
    get globalCompositeOperation() {
      return globalCompositeOperation;
    },
    set globalCompositeOperation(v: GlobalCompositeOperation) {
      globalCompositeOperation = v;
      ops.push({ op: 'set:globalCompositeOperation', args: [v] });
    },
    get globalAlpha() {
      return globalAlpha;
    },
    set globalAlpha(v: number) {
      globalAlpha = v;
    },
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: string | CanvasGradient | CanvasPattern) {
      fillStyle = v;
      ops.push({ op: 'set:fillStyle', args: [typeof v === 'string' ? v : 'gradient'] });
    },
    get strokeStyle() {
      return strokeStyle;
    },
    set strokeStyle(v: string | CanvasGradient | CanvasPattern) {
      strokeStyle = v;
    },
    get lineWidth() {
      return lineWidth;
    },
    set lineWidth(v: number) {
      lineWidth = v;
    },
    get lineCap() {
      return lineCap;
    },
    set lineCap(v: CanvasLineCap) {
      lineCap = v;
    },
    get lineJoin() {
      return lineJoin;
    },
    set lineJoin(v: CanvasLineJoin) {
      lineJoin = v;
    },
    get shadowBlur() {
      return 0;
    },
    set shadowBlur(_v: number) {
      shadowBlurAssignments += 1;
    },
    save: vi.fn(() => ops.push({ op: 'save', args: [] })),
    restore: vi.fn(() => {
      globalCompositeOperation = 'source-over';
      globalAlpha = 1;
      ops.push({ op: 'restore', args: [] });
    }),
    clearRect: vi.fn((...args: unknown[]) => ops.push({ op: 'clearRect', args })),
    fillRect: vi.fn((...args: unknown[]) =>
      ops.push({ op: 'fillRect', args: [...args, typeof fillStyle === 'string' ? fillStyle : 'gradient'] })
    ),
    beginPath: vi.fn(() => ops.push({ op: 'beginPath', args: [] })),
    closePath: vi.fn(() => ops.push({ op: 'closePath', args: [] })),
    moveTo: vi.fn((...args: unknown[]) => ops.push({ op: 'moveTo', args })),
    lineTo: vi.fn((...args: unknown[]) => ops.push({ op: 'lineTo', args })),
    quadraticCurveTo: vi.fn((...args: unknown[]) =>
      ops.push({ op: 'quadraticCurveTo', args })
    ),
    arc: vi.fn((...args: unknown[]) => ops.push({ op: 'arc', args })),
    ellipse: vi.fn((...args: unknown[]) => ops.push({ op: 'ellipse', args })),
    roundRect: vi.fn((...args: unknown[]) => ops.push({ op: 'roundRect', args })),
    fill: vi.fn(() => ops.push({ op: 'fill', args: [] })),
    stroke: vi.fn(() => ops.push({ op: 'stroke', args: [] })),
    translate: vi.fn((...args: unknown[]) => ops.push({ op: 'translate', args })),
    rotate: vi.fn((...args: unknown[]) => ops.push({ op: 'rotate', args })),
    scale: vi.fn((...args: unknown[]) => ops.push({ op: 'scale', args })),
    setLineDash: vi.fn((...args: unknown[]) => ops.push({ op: 'setLineDash', args })),
    drawImage: vi.fn((...args: unknown[]) => ops.push({ op: 'drawImage', args })),
    createRadialGradient: vi.fn(() => makeGradient()),
    createLinearGradient: vi.fn(() => makeGradient()),
  } as unknown as PuppetCanvas2DContext;

  return {
    ctx,
    ops,
    getShadowBlurAssignments: () => shadowBlurAssignments,
  };
}

describe('Avatar 2D Puppet Renderer — Hardware Sensor Seam', () => {
  it('renders all three styles (cyber, puppet, mascot) with pure Canvas 2D and zero ctx.shadowBlur', () => {
    const createdSprites: Array<{ color: string; dispose: ReturnType<typeof vi.fn> }> = [];
    const renderer = createAvatarPuppetRenderer({
      createGlowSprite: (color): GlowSpriteResource => {
        const dispose = vi.fn();
        createdSprites.push({ color, dispose });
        return {
          source: { color } as unknown as CanvasImageSource,
          size: 64,
          dispose,
        };
      },
    });

    const skeleton = createIdleAvatarSkeleton(0.5);

    for (const preset of AVATAR_STYLES) {
      const style: AvatarStyleId = preset.id;
      const rec = createRecordingCanvasContext();

      renderer.render(rec.ctx, skeleton, {
        style,
        displayMode: 'ipad',
        canvasWidth: 1280,
        canvasHeight: 720,
        timeSec: 0.5,
      });

      // Strictly forbidden on Safari Canvas 2D
      expect(rec.getShadowBlurAssignments()).toBe(0);
      // Must actually draw geometry & strokes for each articulated character
      expect(rec.ops.filter((o) => o.op === 'fill').length).toBeGreaterThan(5);
      expect(rec.ops.filter((o) => o.op === 'stroke').length).toBeGreaterThan(5);
      // Must restore composite operation back to source-over
      expect(rec.ctx.globalCompositeOperation).toBe('source-over');
    }

    // Re-rendering the same styles reuses cached offscreen glow sprites (no per-frame allocation)
    const spriteCountAfterFirstPass = createdSprites.length;
    expect(spriteCountAfterFirstPass).toBeGreaterThan(0);

    const recRepeat = createRecordingCanvasContext();
    renderer.render(recRepeat.ctx, skeleton, {
      style: 'cyber',
      displayMode: 'ipad',
      canvasWidth: 1280,
      canvasHeight: 720,
      timeSec: 1.0,
    });
    expect(createdSprites.length).toBe(spriteCountAfterFirstPass);
    expect(recRepeat.ops.filter((o) => o.op === 'drawImage').length).toBeGreaterThan(0);

    // Disposing cleans up every cached glow sprite canvas
    renderer.dispose();
    for (const sprite of createdSprites) {
      expect(sprite.dispose).toHaveBeenCalledTimes(1);
    }
  });

  it('uses pure #000000 backdrop with zero studio spotlight gradients in Projector Mode', () => {
    const renderer = createAvatarPuppetRenderer({
      createGlowSprite: (color) => ({
        source: { color } as unknown as CanvasImageSource,
        size: 64,
        dispose: vi.fn(),
      }),
    });
    const skeleton = createIdleAvatarSkeleton(1.2, { xOffset: 0.25, scale: 1.2 });

    const ipadRec = createRecordingCanvasContext();
    renderer.render(ipadRec.ctx, skeleton, {
      style: 'puppet',
      displayMode: 'ipad',
      canvasWidth: 1280,
      canvasHeight: 720,
      timeSec: 1.2,
    });

    const projectorRec = createRecordingCanvasContext();
    renderer.render(projectorRec.ctx, skeleton, {
      style: 'puppet',
      displayMode: 'projector',
      canvasWidth: 1280,
      canvasHeight: 720,
      timeSec: 1.2,
    });

    // Projector mode fills entire canvas with exact pure #000000 first
    const firstProjectorFillRect = projectorRec.ops.find((o) => o.op === 'fillRect');
    expect(firstProjectorFillRect?.args).toEqual([0, 0, 1280, 720, '#000000']);
    // Projector mode skips the studio backdrop radial spotlight gradient used in iPad Mode
    expect(
      (ipadRec.ctx.createRadialGradient as ReturnType<typeof vi.fn>).mock.calls.length
    ).toBeGreaterThan(0);
    expect(
      (projectorRec.ctx.createRadialGradient as ReturnType<typeof vi.fn>).mock.calls.length
    ).toBe(0);
    expect(projectorRec.getShadowBlurAssignments()).toBe(0);

    renderer.dispose();
  });
});
