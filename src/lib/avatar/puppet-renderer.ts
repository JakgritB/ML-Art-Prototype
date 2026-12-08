import type { DisplayMode } from '@/lib/display-mode/display-mode';
import {
  computeStageProjectionRect,
  getAvatarStylePreset,
  type AvatarJointId,
  type AvatarSkeletonFrame,
  type AvatarStyleId,
  type Point2D,
  type StageProjectionRect,
} from './pose-retargeting';

export interface PuppetCanvas2DContext {
  globalCompositeOperation: GlobalCompositeOperation;
  globalAlpha: number;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  save(): void;
  restore(): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void;
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void;
  fill(): void;
  stroke(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  setLineDash(segments: number[]): void;
  drawImage(
    image: CanvasImageSource,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number
  ): CanvasGradient;
  createLinearGradient(
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): CanvasGradient;
}

export interface GlowSpriteResource {
  readonly source: CanvasImageSource;
  readonly size: number;
  dispose(): void;
}

export interface AvatarPuppetRendererOptions {
  readonly createGlowSprite?: (hexColor: string) => GlowSpriteResource | null;
}

export interface RenderAvatarPuppetParams {
  readonly style: AvatarStyleId;
  readonly displayMode: DisplayMode;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly stageRect?: StageProjectionRect;
  readonly timeSec: number;
  readonly transparentBackground?: boolean;
}

export interface AvatarPuppetRenderer {
  render(
    ctx: PuppetCanvas2DContext,
    skeleton: AvatarSkeletonFrame,
    params: RenderAvatarPuppetParams
  ): void;
  dispose(): void;
}

interface ProjectedPose {
  readonly joints: Record<AvatarJointId, Point2D>;
  readonly neck: Point2D;
  readonly pelvis: Point2D;
  readonly torsoCenter: Point2D;
  readonly headCenter: Point2D;
  readonly headRadius: number;
  readonly unit: number;
  readonly torsoQuad: readonly [Point2D, Point2D, Point2D, Point2D];
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) {
    return { r: 255, g: 255, b: 255 };
  }
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function createDomGlowSprite(hexColor: string): GlowSpriteResource | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const { r, g, b } = hexToRgb(hexColor);
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.9)`);
  grad.addColorStop(0.32, `rgba(${r}, ${g}, ${b}, 0.42)`);
  grad.addColorStop(0.7, `rgba(${r}, ${g}, ${b}, 0.1)`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return {
    source: canvas,
    size,
    dispose() {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

function projectPoint(pt: Point2D, rect: StageProjectionRect): Point2D {
  return {
    x: rect.x + pt.x * rect.width,
    y: rect.y + pt.y * rect.height,
  };
}

function projectSkeleton(
  skeleton: AvatarSkeletonFrame,
  rect: StageProjectionRect
): ProjectedPose {
  const joints = {} as Record<AvatarJointId, Point2D>;
  for (const id of Object.keys(skeleton.joints) as AvatarJointId[]) {
    joints[id] = projectPoint(skeleton.joints[id], rect);
  }

  const neck = projectPoint(skeleton.neck, rect);
  const pelvis = projectPoint(skeleton.pelvis, rect);
  const torsoCenter = projectPoint(skeleton.torsoCenter, rect);
  const headCenter = projectPoint(skeleton.headCenter, rect);

  const shoulderPx = Math.hypot(
    joints.leftShoulder.x - joints.rightShoulder.x,
    joints.leftShoulder.y - joints.rightShoulder.y
  );
  const torsoPx = Math.hypot(neck.x - pelvis.x, neck.y - pelvis.y);
  const unit = Math.max(14, Math.min(180, Math.max(torsoPx * 0.18, shoulderPx * 0.22)));
  const headRadius = Math.max(16, skeleton.headRadius * Math.min(rect.width, rect.height));

  return {
    joints,
    neck,
    pelvis,
    torsoCenter,
    headCenter,
    headRadius,
    unit,
    torsoQuad: [
      joints.leftShoulder,
      joints.rightShoulder,
      joints.rightHip,
      joints.leftHip,
    ],
  };
}

function traceRoundedRect(
  ctx: PuppetCanvas2DContext,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width * 0.5, height * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function traceTaperedSegment(
  ctx: PuppetCanvas2DContext,
  from: Point2D,
  to: Point2D,
  startHalfWidth: number,
  endHalfWidth: number,
  bevel = 0.14
): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const midStart = len * bevel;
  const midEnd = len * (1 - bevel);

  const p0 = { x: from.x + nx * startHalfWidth * 0.65, y: from.y + ny * startHalfWidth * 0.65 };
  const p1 = { x: from.x + ux * midStart + nx * startHalfWidth, y: from.y + uy * midStart + ny * startHalfWidth };
  const p2 = { x: from.x + ux * midEnd + nx * endHalfWidth, y: from.y + uy * midEnd + ny * endHalfWidth };
  const p3 = { x: to.x + nx * endHalfWidth * 0.6, y: to.y + ny * endHalfWidth * 0.6 };
  const p4 = { x: to.x - nx * endHalfWidth * 0.6, y: to.y - ny * endHalfWidth * 0.6 };
  const p5 = { x: from.x + ux * midEnd - nx * endHalfWidth, y: from.y + uy * midEnd - ny * endHalfWidth };
  const p6 = { x: from.x + ux * midStart - nx * startHalfWidth, y: from.y + uy * midStart - ny * startHalfWidth };
  const p7 = { x: from.x - nx * startHalfWidth * 0.65, y: from.y - ny * startHalfWidth * 0.65 };

  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.lineTo(p4.x, p4.y);
  ctx.lineTo(p5.x, p5.y);
  ctx.lineTo(p6.x, p6.y);
  ctx.lineTo(p7.x, p7.y);
  ctx.closePath();
}

function drawPolygon(
  ctx: PuppetCanvas2DContext,
  points: readonly Point2D[]
): void {
  if (points.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.closePath();
}

function lerpPt(a: Point2D, b: Point2D, t: number): Point2D {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

export function createAvatarPuppetRenderer(
  options: AvatarPuppetRendererOptions = {}
): AvatarPuppetRenderer {
  const spriteFactory = options.createGlowSprite ?? createDomGlowSprite;
  const spriteCache = new Map<string, GlowSpriteResource | null>();

  const getGlowSprite = (hexColor: string): GlowSpriteResource | null => {
    if (!spriteCache.has(hexColor)) {
      spriteCache.set(hexColor, spriteFactory(hexColor));
    }
    return spriteCache.get(hexColor) ?? null;
  };

  const stampGlow = (
    ctx: PuppetCanvas2DContext,
    hexColor: string,
    x: number,
    y: number,
    radius: number,
    alpha: number
  ) => {
    const sprite = getGlowSprite(hexColor);
    if (!sprite || radius <= 1 || alpha <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    const d = Math.round(radius * 2);
    ctx.drawImage(sprite.source, Math.round(x - radius), Math.round(y - radius), d, d);
    ctx.restore();
  };

  const drawStudioBackdrop = (
    ctx: PuppetCanvas2DContext,
    pose: ProjectedPose,
    style: AvatarStyleId,
    width: number,
    height: number
  ) => {
    const preset = getAvatarStylePreset(style);
    ctx.fillStyle = '#08090d';
    ctx.fillRect(0, 0, width, height);

    const { r, g, b } = hexToRgb(preset.glowHex);
    const spotRadius = Math.max(width, height) * 0.52;
    const grad = ctx.createRadialGradient(
      pose.torsoCenter.x,
      pose.torsoCenter.y - pose.unit * 1.4,
      pose.unit * 0.6,
      pose.torsoCenter.x,
      pose.torsoCenter.y,
      spotRadius
    );
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.16)`);
    grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.05)`);
    grad.addColorStop(1, 'rgba(8, 9, 13, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle theatrical stage floor ellipse beneath feet
    const floorY = Math.min(
      height * 0.94,
      Math.max(pose.joints.leftAnkle.y, pose.joints.rightAnkle.y) + pose.unit * 0.45
    );
    const floorRx = Math.max(pose.unit * 3.8, width * 0.18);
    const floorRy = Math.max(12, pose.unit * 0.55);

    ctx.save();
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.24)`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(pose.pelvis.x, floorY, floorRx, floorRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.11)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(pose.pelvis.x, floorY, floorRx * 1.38, floorRy * 1.38, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };

  const renderCyber = (
    ctx: PuppetCanvas2DContext,
    skeleton: AvatarSkeletonFrame,
    pose: ProjectedPose,
    timeSec: number
  ) => {
    const preset = getAvatarStylePreset('cyber');
    const u = pose.unit;
    const pulse = 0.8 + 0.2 * Math.sin(timeSec * 4.2);

    const drawCyberLimb = (
      from: Point2D,
      to: Point2D,
      wStart: number,
      wEnd: number,
      accent: string
    ) => {
      traceTaperedSegment(ctx, from, to, wStart, wEnd, 0.16);
      ctx.fillStyle = preset.fillHex;
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(2, u * 0.085);
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Inner neon circuit line
      const innerA = lerpPt(from, to, 0.18);
      const innerB = lerpPt(from, to, 0.82);
      ctx.beginPath();
      ctx.moveTo(innerA.x, innerA.y);
      ctx.lineTo(innerB.x, innerB.y);
      ctx.strokeStyle = '#ecfeff';
      ctx.lineWidth = Math.max(1.2, u * 0.04);
      ctx.lineCap = 'round';
      ctx.stroke();
    };

    const drawCyberJoint = (pt: Point2D, radius: number, color: string) => {
      stampGlow(ctx, color, pt.x, pt.y, radius * 2.7, 0.42 * pulse);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#04101a';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.8, radius * 0.28);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = '#ecfeff';
      ctx.fill();
    };

    // Depth-sorted legs
    const leftLegZ = (skeleton.joints.leftKnee.z + skeleton.joints.leftAnkle.z) * 0.5;
    const rightLegZ = (skeleton.joints.rightKnee.z + skeleton.joints.rightAnkle.z) * 0.5;
    const legOrder: Array<'left' | 'right'> =
      leftLegZ >= rightLegZ ? ['left', 'right'] : ['right', 'left'];

    for (const side of legOrder) {
      const hip = side === 'left' ? pose.joints.leftHip : pose.joints.rightHip;
      const knee = side === 'left' ? pose.joints.leftKnee : pose.joints.rightKnee;
      const ankle = side === 'left' ? pose.joints.leftAnkle : pose.joints.rightAnkle;
      drawCyberLimb(hip, knee, u * 0.36, u * 0.26, preset.primaryHex);
      drawCyberLimb(knee, ankle, u * 0.25, u * 0.18, preset.secondaryHex);
      drawCyberJoint(knee, u * 0.22, preset.primaryHex);
      drawCyberJoint(ankle, u * 0.18, preset.secondaryHex);
    }

    // Neck strut
    drawCyberLimb(pose.neck, pose.headCenter, u * 0.18, u * 0.14, preset.secondaryHex);

    // Segmented Cyber Torso Armor Trapezoid
    const [ls, rs, rh, lh] = pose.torsoQuad;
    const chestPoly: Point2D[] = [
      ls,
      lerpPt(ls, rs, 0.5),
      rs,
      lerpPt(rs, rh, 0.48),
      rh,
      lh,
      lerpPt(ls, lh, 0.48),
    ];
    drawPolygon(ctx, chestPoly);
    ctx.fillStyle = '#071826';
    ctx.fill();
    ctx.strokeStyle = preset.primaryHex;
    ctx.lineWidth = Math.max(2.4, u * 0.095);
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Energy spine nodes along neck -> pelvis
    for (let i = 0; i < 4; i += 1) {
      const t = 0.2 + i * 0.2;
      const node = lerpPt(pose.neck, pose.pelvis, t);
      const nodeW = u * (0.28 - i * 0.03);
      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.rotate(skeleton.torsoAngleRad);
      traceRoundedRect(ctx, -nodeW, -u * 0.075, nodeW * 2, u * 0.15, u * 0.05);
      ctx.fillStyle = i === 1 ? preset.accentHex : preset.secondaryHex;
      ctx.fill();
      ctx.restore();
    }

    // Chest reactor core diamond
    const core = lerpPt(pose.neck, pose.pelvis, 0.34);
    stampGlow(ctx, preset.primaryHex, core.x, core.y, u * 1.45, 0.52 * pulse);
    ctx.save();
    ctx.translate(core.x, core.y);
    ctx.rotate(skeleton.torsoAngleRad);
    drawPolygon(ctx, [
      { x: 0, y: -u * 0.34 },
      { x: u * 0.3, y: 0 },
      { x: 0, y: u * 0.34 },
      { x: -u * 0.3, y: 0 },
    ]);
    ctx.fillStyle = '#ecfeff';
    ctx.fill();
    ctx.strokeStyle = preset.primaryHex;
    ctx.lineWidth = Math.max(1.8, u * 0.07);
    ctx.stroke();
    ctx.restore();

    // Depth-sorted arms
    const leftArmZ = (skeleton.joints.leftElbow.z + skeleton.joints.leftWrist.z) * 0.5;
    const rightArmZ = (skeleton.joints.rightElbow.z + skeleton.joints.rightWrist.z) * 0.5;
    const armOrder: Array<'left' | 'right'> =
      leftArmZ >= rightArmZ ? ['left', 'right'] : ['right', 'left'];

    for (const side of armOrder) {
      const shoulder =
        side === 'left' ? pose.joints.leftShoulder : pose.joints.rightShoulder;
      const elbow = side === 'left' ? pose.joints.leftElbow : pose.joints.rightElbow;
      const wrist = side === 'left' ? pose.joints.leftWrist : pose.joints.rightWrist;
      drawCyberLimb(shoulder, elbow, u * 0.28, u * 0.22, preset.primaryHex);
      drawCyberLimb(elbow, wrist, u * 0.21, u * 0.15, preset.accentHex);
      drawCyberJoint(shoulder, u * 0.24, preset.primaryHex);
      drawCyberJoint(elbow, u * 0.2, preset.secondaryHex);
      drawCyberJoint(wrist, u * 0.21, preset.accentHex);
    }

    // Cyber Helmet with luminous neon visor
    const hr = pose.headRadius * preset.headScale;
    stampGlow(ctx, preset.primaryHex, pose.headCenter.x, pose.headCenter.y, hr * 1.9, 0.36 * pulse);

    ctx.save();
    ctx.translate(pose.headCenter.x, pose.headCenter.y);
    ctx.rotate(skeleton.headTiltRad);

    // Side cyber ear fins
    for (const dir of [-1, 1]) {
      drawPolygon(ctx, [
        { x: dir * hr * 0.85, y: -hr * 0.25 },
        { x: dir * hr * 1.24, y: -hr * 0.62 },
        { x: dir * hr * 1.12, y: hr * 0.14 },
        { x: dir * hr * 0.82, y: hr * 0.22 },
      ]);
      ctx.fillStyle = '#071a29';
      ctx.fill();
      ctx.strokeStyle = preset.secondaryHex;
      ctx.lineWidth = Math.max(1.5, hr * 0.06);
      ctx.stroke();
    }

    // Hexagonal helmet shell
    drawPolygon(ctx, [
      { x: 0, y: -hr * 1.08 },
      { x: hr * 0.84, y: -hr * 0.62 },
      { x: hr * 0.92, y: hr * 0.15 },
      { x: hr * 0.48, y: hr * 0.92 },
      { x: -hr * 0.48, y: hr * 0.92 },
      { x: -hr * 0.92, y: hr * 0.15 },
      { x: -hr * 0.84, y: -hr * 0.62 },
    ]);
    ctx.fillStyle = '#061524';
    ctx.fill();
    ctx.strokeStyle = preset.primaryHex;
    ctx.lineWidth = Math.max(2.4, hr * 0.085);
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Luminous cyber visor band
    traceRoundedRect(ctx, -hr * 0.72, -hr * 0.22, hr * 1.44, hr * 0.38, hr * 0.16);
    ctx.fillStyle = preset.primaryHex;
    ctx.fill();

    // Bright visor inner core + scan glint
    traceRoundedRect(ctx, -hr * 0.58, -hr * 0.1, hr * 1.16, hr * 0.14, hr * 0.07);
    ctx.fillStyle = '#ecfeff';
    ctx.fill();

    const scanX = Math.sin(timeSec * 3.1) * hr * 0.36;
    ctx.beginPath();
    ctx.arc(scanX, -hr * 0.03, hr * 0.09, 0, Math.PI * 2);
    ctx.fillStyle = preset.accentHex;
    ctx.fill();

    ctx.restore();
  };

  const renderPuppet = (
    ctx: PuppetCanvas2DContext,
    skeleton: AvatarSkeletonFrame,
    pose: ProjectedPose,
    timeSec: number
  ) => {
    const preset = getAvatarStylePreset('puppet');
    const u = pose.unit;
    const shimmer = 0.85 + 0.15 * Math.sin(timeSec * 2.4);

    // Subtle theatrical marionette control threads rising to the fly bar (top edge)
    const threadAnchors: Point2D[] = [
      { x: pose.headCenter.x, y: pose.headCenter.y - pose.headRadius * 1.4 },
      pose.joints.leftShoulder,
      pose.joints.rightShoulder,
      pose.joints.leftElbow,
      pose.joints.rightElbow,
      pose.joints.leftWrist,
      pose.joints.rightWrist,
    ];
    ctx.save();
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.34)';
    ctx.lineWidth = 1.15;
    for (const anchor of threadAnchors) {
      const sway = Math.sin(timeSec * 2 + anchor.x * 0.02) * 3;
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.quadraticCurveTo(anchor.x + sway, anchor.y * 0.5, anchor.x, 0);
      ctx.stroke();
    }
    ctx.restore();

    const drawPuppetLimb = (
      from: Point2D,
      to: Point2D,
      wStart: number,
      wEnd: number
    ) => {
      traceTaperedSegment(ctx, from, to, wStart, wEnd, 0.22);
      ctx.fillStyle = preset.fillHex;
      ctx.fill();
      // Crisp warm theatrical rim-light stroke
      ctx.strokeStyle = preset.primaryHex;
      ctx.lineWidth = Math.max(2.2, u * 0.085);
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Delicate inner filigree accent line
      const midA = lerpPt(from, to, 0.26);
      const midB = lerpPt(from, to, 0.74);
      ctx.beginPath();
      ctx.moveTo(midA.x, midA.y);
      ctx.lineTo(midB.x, midB.y);
      ctx.strokeStyle = 'rgba(253, 230, 138, 0.55)';
      ctx.lineWidth = Math.max(1, u * 0.035);
      ctx.stroke();
    };

    const drawBrassJoint = (pt: Point2D, radius: number) => {
      stampGlow(ctx, preset.glowHex, pt.x, pt.y, radius * 2.3, 0.28 * shimmer);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#1a1106';
      ctx.fill();
      ctx.strokeStyle = preset.secondaryHex;
      ctx.lineWidth = Math.max(1.8, radius * 0.3);
      ctx.stroke();

      // Brass rivet center pin
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius * 0.38, 0, Math.PI * 2);
      ctx.fillStyle = preset.primaryHex;
      ctx.fill();
    };

    const drawMarionetteHand = (elbow: Point2D, wrist: Point2D) => {
      const ang = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x);
      ctx.save();
      ctx.translate(wrist.x, wrist.y);
      ctx.rotate(ang);
      // Graceful elongated theatrical shadow-puppet hand
      drawPolygon(ctx, [
        { x: 0, y: -u * 0.14 },
        { x: u * 0.44, y: -u * 0.18 },
        { x: u * 0.68, y: -u * 0.04 },
        { x: u * 0.46, y: u * 0.15 },
        { x: 0, y: u * 0.14 },
      ]);
      ctx.fillStyle = preset.fillHex;
      ctx.fill();
      ctx.strokeStyle = preset.secondaryHex;
      ctx.lineWidth = Math.max(1.8, u * 0.065);
      ctx.stroke();
      ctx.restore();
    };

    // Depth-sorted legs
    const leftLegZ = (skeleton.joints.leftKnee.z + skeleton.joints.leftAnkle.z) * 0.5;
    const rightLegZ = (skeleton.joints.rightKnee.z + skeleton.joints.rightAnkle.z) * 0.5;
    const legOrder: Array<'left' | 'right'> =
      leftLegZ >= rightLegZ ? ['left', 'right'] : ['right', 'left'];

    for (const side of legOrder) {
      const hip = side === 'left' ? pose.joints.leftHip : pose.joints.rightHip;
      const knee = side === 'left' ? pose.joints.leftKnee : pose.joints.rightKnee;
      const ankle = side === 'left' ? pose.joints.leftAnkle : pose.joints.rightAnkle;
      drawPuppetLimb(hip, knee, u * 0.34, u * 0.24);
      drawPuppetLimb(knee, ankle, u * 0.22, u * 0.14);
      drawBrassJoint(knee, u * 0.19);
      drawBrassJoint(ankle, u * 0.16);
    }

    // Neck spindle
    drawPuppetLimb(pose.neck, pose.headCenter, u * 0.16, u * 0.13);

    // Waist-cinched Theatrical Shadow-Puppet Torso
    const [ls, rs, rh, lh] = pose.torsoQuad;
    const waistL = lerpPt(lerpPt(ls, lh, 0.58), pose.torsoCenter, 0.36);
    const waistR = lerpPt(lerpPt(rs, rh, 0.58), pose.torsoCenter, 0.36);
    const skirtFlareL = lerpPt(pose.pelvis, lh, 1.38);
    const skirtFlareR = lerpPt(pose.pelvis, rh, 1.38);

    drawPolygon(ctx, [
      ls,
      rs,
      waistR,
      skirtFlareR,
      lerpPt(skirtFlareR, skirtFlareL, 0.5),
      skirtFlareL,
      waistL,
    ]);
    ctx.fillStyle = preset.fillHex;
    ctx.fill();
    ctx.strokeStyle = preset.primaryHex;
    ctx.lineWidth = Math.max(2.4, u * 0.09);
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Ornate golden collar chevron & filigree sash
    ctx.beginPath();
    ctx.moveTo(lerpPt(ls, pose.neck, 0.2).x, lerpPt(ls, pose.neck, 0.2).y);
    ctx.lineTo(lerpPt(pose.neck, pose.pelvis, 0.32).x, lerpPt(pose.neck, pose.pelvis, 0.32).y);
    ctx.lineTo(lerpPt(rs, pose.neck, 0.2).x, lerpPt(rs, pose.neck, 0.2).y);
    ctx.strokeStyle = preset.secondaryHex;
    ctx.lineWidth = Math.max(1.8, u * 0.065);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(waistL.x, waistL.y);
    ctx.lineTo(waistR.x, waistR.y);
    ctx.strokeStyle = preset.accentHex;
    ctx.lineWidth = Math.max(2, u * 0.08);
    ctx.stroke();

    // Depth-sorted arms
    const leftArmZ = (skeleton.joints.leftElbow.z + skeleton.joints.leftWrist.z) * 0.5;
    const rightArmZ = (skeleton.joints.rightElbow.z + skeleton.joints.rightWrist.z) * 0.5;
    const armOrder: Array<'left' | 'right'> =
      leftArmZ >= rightArmZ ? ['left', 'right'] : ['right', 'left'];

    for (const side of armOrder) {
      const shoulder =
        side === 'left' ? pose.joints.leftShoulder : pose.joints.rightShoulder;
      const elbow = side === 'left' ? pose.joints.leftElbow : pose.joints.rightElbow;
      const wrist = side === 'left' ? pose.joints.leftWrist : pose.joints.rightWrist;
      drawPuppetLimb(shoulder, elbow, u * 0.24, u * 0.18);
      drawPuppetLimb(elbow, wrist, u * 0.18, u * 0.12);
      drawMarionetteHand(elbow, wrist);
      drawBrassJoint(shoulder, u * 0.21);
      drawBrassJoint(elbow, u * 0.18);
      drawBrassJoint(wrist, u * 0.14);
    }

    // Ornate Theatrical Puppet Head + Stylized Chada Spire Crown
    const hr = pose.headRadius * preset.headScale;
    stampGlow(ctx, preset.glowHex, pose.headCenter.x, pose.headCenter.y - hr * 0.3, hr * 1.9, 0.34 * shimmer);

    ctx.save();
    ctx.translate(pose.headCenter.x, pose.headCenter.y);
    ctx.rotate(skeleton.headTiltRad);

    // Ornate geometric spire headdress (inspired by Thai shadow puppetry)
    drawPolygon(ctx, [
      { x: 0, y: -hr * 2.05 },
      { x: hr * 0.28, y: -hr * 1.28 },
      { x: hr * 0.62, y: -hr * 0.96 },
      { x: hr * 0.94, y: -hr * 0.42 },
      { x: hr * 0.72, y: hr * 0.45 },
      { x: 0, y: hr * 0.94 },
      { x: -hr * 0.72, y: hr * 0.45 },
      { x: -hr * 0.94, y: -hr * 0.42 },
      { x: -hr * 0.62, y: -hr * 0.96 },
      { x: -hr * 0.28, y: -hr * 1.28 },
    ]);
    ctx.fillStyle = preset.fillHex;
    ctx.fill();
    ctx.strokeStyle = preset.secondaryHex;
    ctx.lineWidth = Math.max(2.4, hr * 0.085);
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Inner gold brow diadem band
    ctx.beginPath();
    ctx.moveTo(-hr * 0.68, -hr * 0.38);
    ctx.quadraticCurveTo(0, -hr * 0.66, hr * 0.68, -hr * 0.38);
    ctx.strokeStyle = preset.primaryHex;
    ctx.lineWidth = Math.max(2, hr * 0.08);
    ctx.stroke();

    // Luminous almond shadow-puppet eyes
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * hr * 0.16, -hr * 0.04);
      ctx.quadraticCurveTo(dir * hr * 0.38, -hr * 0.19, dir * hr * 0.56, -hr * 0.03);
      ctx.quadraticCurveTo(dir * hr * 0.36, hr * 0.1, dir * hr * 0.16, -hr * 0.04);
      ctx.closePath();
      ctx.fillStyle = preset.secondaryHex;
      ctx.fill();
    }

    ctx.restore();
  };

  const renderMascot = (
    ctx: PuppetCanvas2DContext,
    skeleton: AvatarSkeletonFrame,
    pose: ProjectedPose,
    timeSec: number
  ) => {
    const preset = getAvatarStylePreset('mascot');
    const u = pose.unit;
    const limbW = Math.max(12, u * 0.58);

    const drawChunkyLimb = (from: Point2D, to: Point2D, width: number, color: string) => {
      // Crisp bright stage outline for theater readability
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = width + Math.max(4, u * 0.14);
      ctx.lineCap = 'round';
      ctx.stroke();

      // Bold solid color fill
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.stroke();
    };

    // Depth-sorted chunky legs
    const leftLegZ = (skeleton.joints.leftKnee.z + skeleton.joints.leftAnkle.z) * 0.5;
    const rightLegZ = (skeleton.joints.rightKnee.z + skeleton.joints.rightAnkle.z) * 0.5;
    const legOrder: Array<'left' | 'right'> =
      leftLegZ >= rightLegZ ? ['left', 'right'] : ['right', 'left'];

    for (const side of legOrder) {
      const hip = side === 'left' ? pose.joints.leftHip : pose.joints.rightHip;
      const knee = side === 'left' ? pose.joints.leftKnee : pose.joints.rightKnee;
      const ankle = side === 'left' ? pose.joints.leftAnkle : pose.joints.rightAnkle;
      drawChunkyLimb(hip, knee, limbW * 1.1, '#10b981');
      drawChunkyLimb(knee, ankle, limbW * 0.96, preset.primaryHex);

      // Chunky contrasting boot
      ctx.beginPath();
      ctx.arc(ankle.x, ankle.y + u * 0.12, u * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = preset.accentHex;
      ctx.fill();
      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = Math.max(2.4, u * 0.08);
      ctx.stroke();
    }

    // Bold Chunky Rounded Mascot Torso
    const [ls, rs, rh, lh] = pose.torsoQuad;
    const topW = Math.max(u * 2.2, Math.hypot(ls.x - rs.x, ls.y - rs.y) * 1.24);
    const botW = Math.max(u * 1.9, Math.hypot(lh.x - rh.x, lh.y - rh.y) * 1.32);
    const bodyH = Math.max(u * 2.6, Math.hypot(pose.neck.x - pose.pelvis.x, pose.neck.y - pose.pelvis.y) * 1.18);

    ctx.save();
    ctx.translate(pose.torsoCenter.x, pose.torsoCenter.y);
    ctx.rotate(skeleton.torsoAngleRad);

    const avgW = (topW + botW) * 0.5;
    traceRoundedRect(ctx, -avgW * 0.5, -bodyH * 0.5, avgW, bodyH, avgW * 0.34);
    ctx.fillStyle = preset.primaryHex;
    ctx.fill();
    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = Math.max(3, u * 0.11);
    ctx.stroke();

    // Cheerful golden belly / chest emblem
    ctx.beginPath();
    ctx.ellipse(0, bodyH * 0.04, avgW * 0.3, bodyH * 0.26, 0, 0, Math.PI * 2);
    ctx.fillStyle = preset.secondaryHex;
    ctx.fill();

    // Coral stage collar bow / scarf stripe
    traceRoundedRect(ctx, -avgW * 0.36, -bodyH * 0.44, avgW * 0.72, bodyH * 0.14, bodyH * 0.07);
    ctx.fillStyle = preset.accentHex;
    ctx.fill();
    ctx.restore();

    // Depth-sorted chunky arms
    const leftArmZ = (skeleton.joints.leftElbow.z + skeleton.joints.leftWrist.z) * 0.5;
    const rightArmZ = (skeleton.joints.rightElbow.z + skeleton.joints.rightWrist.z) * 0.5;
    const armOrder: Array<'left' | 'right'> =
      leftArmZ >= rightArmZ ? ['left', 'right'] : ['right', 'left'];

    for (const side of armOrder) {
      const shoulder =
        side === 'left' ? pose.joints.leftShoulder : pose.joints.rightShoulder;
      const elbow = side === 'left' ? pose.joints.leftElbow : pose.joints.rightElbow;
      const wrist = side === 'left' ? pose.joints.leftWrist : pose.joints.rightWrist;
      drawChunkyLimb(shoulder, elbow, limbW * 0.92, preset.primaryHex);
      drawChunkyLimb(elbow, wrist, limbW * 0.84, preset.primaryHex);

      // Golden wrist cuff & rounded coral mitten
      ctx.beginPath();
      ctx.arc(wrist.x, wrist.y, u * 0.38, 0, Math.PI * 2);
      ctx.fillStyle = preset.secondaryHex;
      ctx.fill();
      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = Math.max(2.4, u * 0.08);
      ctx.stroke();
    }

    // Oversized Expressive Geometric Mascot Head
    const hr = pose.headRadius * preset.headScale;
    stampGlow(ctx, preset.glowHex, pose.headCenter.x, pose.headCenter.y, hr * 1.55, 0.22);

    ctx.save();
    ctx.translate(pose.headCenter.x, pose.headCenter.y);
    ctx.rotate(skeleton.headTiltRad);

    // Expressive rounded ears
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(dir * hr * 0.78, -hr * 0.68, hr * 0.32, 0, Math.PI * 2);
      ctx.fillStyle = preset.primaryHex;
      ctx.fill();
      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = Math.max(2.8, hr * 0.075);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(dir * hr * 0.78, -hr * 0.68, hr * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = preset.accentHex;
      ctx.fill();
    }

    // Main rounded-square geometric mascot head
    traceRoundedRect(ctx, -hr * 1.02, -hr * 0.86, hr * 2.04, hr * 1.72, hr * 0.68);
    ctx.fillStyle = preset.primaryHex;
    ctx.fill();
    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = Math.max(3.2, hr * 0.085);
    ctx.stroke();

    // Inner bright face plate
    traceRoundedRect(ctx, -hr * 0.78, -hr * 0.56, hr * 1.56, hr * 1.18, hr * 0.48);
    ctx.fillStyle = '#064e3b';
    ctx.fill();

    // Periodic natural blink (140ms every 3.8s)
    const blinkCycle = timeSec % 3.8;
    const isBlinking = blinkCycle > 3.66;
    const pupilShiftX = Math.max(-hr * 0.07, Math.min(hr * 0.07, skeleton.headTiltRad * hr * 0.16));

    for (const dir of [-1, 1]) {
      const ex = dir * hr * 0.34;
      const ey = -hr * 0.06;
      if (isBlinking) {
        ctx.beginPath();
        ctx.moveTo(ex - hr * 0.18, ey);
        ctx.quadraticCurveTo(ex, ey + hr * 0.12, ex + hr * 0.18, ey);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(2.5, hr * 0.08);
        ctx.lineCap = 'round';
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(ex, ey, hr * 0.2, hr * 0.24, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(ex + pupilShiftX, ey + hr * 0.02, hr * 0.11, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(ex + pupilShiftX - hr * 0.04, ey - hr * 0.05, hr * 0.045, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }

      // Rosy coral cheek dot
      ctx.beginPath();
      ctx.ellipse(dir * hr * 0.54, hr * 0.22, hr * 0.13, hr * 0.08, 0, 0, Math.PI * 2);
      ctx.fillStyle = preset.accentHex;
      ctx.fill();
    }

    // Expressive cheerful geometric smile arc
    ctx.beginPath();
    ctx.arc(0, hr * 0.18, hr * 0.22, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.strokeStyle = preset.secondaryHex;
    ctx.lineWidth = Math.max(2.6, hr * 0.085);
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.restore();
  };

  return {
    render(ctx, skeleton, params) {
      const { style, displayMode, canvasWidth, canvasHeight, timeSec } = params;
      if (canvasWidth <= 0 || canvasHeight <= 0) return;

      const stageRect =
        params.stageRect ?? computeStageProjectionRect(canvasWidth, canvasHeight);
      const pose = projectSkeleton(skeleton, stageRect);

      if (params.transparentBackground) {
        ctx.clearRect(0, 0, canvasWidth, canvasHeight);
      } else if (displayMode === 'projector') {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, canvasWidth, canvasHeight);
      } else {
        drawStudioBackdrop(ctx, pose, style, canvasWidth, canvasHeight);
      }

      if (!skeleton.hasPose) return;

      const alpha = Math.max(0.15, Math.min(1, skeleton.poseConfidence * 1.15));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = 'source-over';

      switch (style) {
        case 'cyber':
          renderCyber(ctx, skeleton, pose, timeSec);
          break;
        case 'puppet':
          renderPuppet(ctx, skeleton, pose, timeSec);
          break;
        case 'mascot':
          renderMascot(ctx, skeleton, pose, timeSec);
          break;
      }

      ctx.restore();
    },

    dispose() {
      for (const sprite of spriteCache.values()) {
        sprite?.dispose();
      }
      spriteCache.clear();
    },
  };
}
