import { describe, expect, it, vi } from 'vitest';
import {
  createSuperpowerRenderer,
  type GlowSpriteSurface,
  type SuperpowerRenderContext2D,
} from './renderer';
import type { SuperpowerVfxState } from './vfx-engine';

interface RecordedDrawImage {
  source: unknown;
  x: number;
  y: number;
  w: number;
  h: number;
  compositeOp: GlobalCompositeOperation;
}

function createStrictMockCanvas2D() {
  const drawImages: RecordedDrawImage[] = [];
  const compositeOpsUsed = new Set<GlobalCompositeOperation>();
  const fillRects: Array<{ fillStyle: unknown; x: number; y: number; w: number; h: number }> = [];
  let shadowBlurTouched = false;

  const ctx: SuperpowerRenderContext2D & {
    shadowBlur?: number;
  } = {
    fillStyle: '#000000',
    strokeStyle: '#ffffff',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    save: vi.fn(),
    restore: vi.fn(() => {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      fillRects.push({ fillStyle: ctx.fillStyle, x, y, w, h });
    }),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    drawImage: vi.fn(
      (
        image: CanvasImageSource,
        dx: number,
        dy: number,
        dw: number,
        dh: number
      ) => {
        compositeOpsUsed.add(ctx.globalCompositeOperation);
        drawImages.push({
          source: image,
          x: dx,
          y: dy,
          w: dw,
          h: dh,
          compositeOp: ctx.globalCompositeOperation,
        });
      }
    ),
  };

  Object.defineProperty(ctx, 'shadowBlur', {
    configurable: true,
    get() {
      return 0;
    },
    set() {
      shadowBlurTouched = true;
      throw new Error('Forbidden ctx.shadowBlur usage on Safari Canvas 2D');
    },
  });

  return {
    ctx,
    drawImages,
    compositeOpsUsed,
    fillRects,
    wasShadowBlurTouched: () => shadowBlurTouched,
  };
}

function createFakeSpriteFactory() {
  const created: Array<{
    palette: string;
    size: number;
    dispose: ReturnType<typeof vi.fn>;
    source: CanvasImageSource;
  }> = [];

  const createSprite = (palette: string, size: number): GlowSpriteSurface => {
    const dispose = vi.fn();
    const source = { kind: 'glow-sprite', palette, size } as unknown as CanvasImageSource;
    created.push({ palette, size, dispose, source });
    return {
      source,
      size,
      dispose,
    };
  };

  return { createSprite, created };
}

function makeRichVfxState(): SuperpowerVfxState {
  return {
    activeGesture: 'open-palm',
    primaryPalm: { x: 320.4, y: 240.7 },
    secondaryPalm: { x: 680.6, y: 250.3 },
    indexTip: { x: 410.2, y: 180.9 },
    orb: {
      intensity: 1,
      rotation: 1.2,
      pulsePhase: 0.7,
      baseRadius: 56,
    },
    charge: {
      intensity: 0.9,
      chargeLevel: 0.8,
      rotation: 2.1,
    },
    trail: [
      { x: 300.2, y: 200.4, ageMs: 300, maxAgeMs: 650, width: 10 },
      { x: 350.6, y: 190.1, ageMs: 150, maxAgeMs: 650, width: 10 },
      { x: 410.2, y: 180.9, ageMs: 10, maxAgeMs: 650, width: 10 },
    ],
    shockwaves: [
      {
        x: 320.4,
        y: 240.7,
        radius: 180,
        maxRadius: 900,
        thickness: 16,
        ageMs: 120,
        maxAgeMs: 760,
        palette: 'amber',
      },
    ],
    lightningBolts: [
      {
        points: [
          { x: 320.4, y: 240.7 },
          { x: 500.2, y: 222.8 },
          { x: 680.6, y: 250.3 },
        ],
        thickness: 3.4,
        alpha: 0.95,
        palette: 'cyan',
      },
    ],
    particles: [
      {
        x: 345.6,
        y: 210.3,
        vx: 10,
        vy: -20,
        size: 16.4,
        ageMs: 50,
        maxAgeMs: 400,
        palette: 'cyan',
        kind: 'orb-spark',
      },
      {
        x: 415.7,
        y: 175.2,
        vx: -10,
        vy: 15,
        size: 12.8,
        ageMs: 40,
        maxAgeMs: 350,
        palette: 'violet',
        kind: 'trail-spark',
      },
    ],
    screenFlash: 0.5,
    burstHighlightMs: 400,
  };
}

describe('Superpower Safari-Optimized Canvas 2D Renderer — Hardware Sensor Seam', () => {
  it('pre-renders offscreen glow sprites once, uses lighter blending with integer coordinates, and NEVER touches ctx.shadowBlur', () => {
    const sprites = createFakeSpriteFactory();
    const renderer = createSuperpowerRenderer({
      createSprite: sprites.createSprite,
    });

    // Atlas built once at initialization for all 4 palettes
    expect(sprites.created.length).toBe(4);

    const mock = createStrictMockCanvas2D();
    const videoStub = { kind: 'camera-video' } as unknown as CanvasImageSource;
    const state = makeRichVfxState();

    // Render multiple frames — must NOT recreate offscreen glow sprites per frame
    renderer.render(mock.ctx, state, {
      displayMode: 'ipad',
      width: 1000,
      height: 600,
      drawRect: { x: 0, y: 0, width: 1000, height: 600 },
      mirror: true,
      videoSource: videoStub,
    });
    renderer.render(mock.ctx, state, {
      displayMode: 'ipad',
      width: 1000,
      height: 600,
      drawRect: { x: 0, y: 0, width: 1000, height: 600 },
      mirror: true,
      videoSource: videoStub,
    });

    expect(sprites.created.length).toBe(4);
    expect(mock.wasShadowBlurTouched()).toBe(false);
    expect(mock.compositeOpsUsed.has('lighter')).toBe(true);
    // Restores composite mode cleanly after additive glow pass
    expect(mock.ctx.globalCompositeOperation).toBe('source-over');

    const spriteDraws = mock.drawImages.filter((d) => d.source !== videoStub);
    expect(spriteDraws.length).toBeGreaterThan(0);

    // Every pre-rendered glow sprite blit uses 'lighter' and integer coordinates
    for (const draw of spriteDraws) {
      expect(draw.compositeOp).toBe('lighter');
      expect(Number.isInteger(draw.x)).toBe(true);
      expect(Number.isInteger(draw.y)).toBe(true);
      expect(Number.isInteger(draw.w)).toBe(true);
      expect(Number.isInteger(draw.h)).toBe(true);
    }

    // Disposing frees all offscreen glow sprite canvases
    renderer.dispose();
    for (const s of sprites.created) {
      expect(s.dispose).toHaveBeenCalledTimes(1);
    }
  });

  it('draws raw video in iPad Mode and renders strictly over pure #000000 without raw video in Projector Mode', () => {
    const sprites = createFakeSpriteFactory();
    const renderer = createSuperpowerRenderer({
      createSprite: sprites.createSprite,
    });
    const videoStub = { kind: 'camera-video' } as unknown as CanvasImageSource;
    const state = makeRichVfxState();

    // iPad Mode: draws live mirrored camera video underneath VFX
    const ipadMock = createStrictMockCanvas2D();
    renderer.render(ipadMock.ctx, state, {
      displayMode: 'ipad',
      width: 800,
      height: 600,
      drawRect: { x: 0, y: 0, width: 800, height: 600 },
      mirror: true,
      videoSource: videoStub,
    });
    expect(ipadMock.drawImages.some((d) => d.source === videoStub)).toBe(true);
    expect(ipadMock.ctx.scale).toHaveBeenCalledWith(-1, 1);

    // Projector Mode: fills pure #000000 and NEVER draws the raw camera video feed
    const projectorMock = createStrictMockCanvas2D();
    renderer.render(projectorMock.ctx, state, {
      displayMode: 'projector',
      width: 1280,
      height: 720,
      drawRect: { x: 0, y: -120, width: 1280, height: 960 },
      mirror: false,
      videoSource: videoStub,
    });
    expect(projectorMock.fillRects[0]).toEqual({
      fillStyle: '#000000',
      x: 0,
      y: 0,
      w: 1280,
      h: 720,
    });
    expect(projectorMock.drawImages.some((d) => d.source === videoStub)).toBe(false);
    // Still renders glowing superpower sprites over pure black
    expect(projectorMock.drawImages.length).toBeGreaterThan(0);

    renderer.dispose();
  });
});
