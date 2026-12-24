import { horizontal, sampleRegion } from './layout';
import type { Box, Edge, Mode, Point, StretchRect } from './layout';

export type MaskEdit =
  | { type: 'auto'; mask: HTMLCanvasElement }
  | { type: 'polygon'; points: Point[] }
  | { type: 'add' | 'erase'; points: Point[]; width: number };
export interface Stroke { start: Point; end: Point; width: number; twist: number }
export interface Settings {
  mode: Mode;
  edge: Edge;
  position: number;
  band: number;
  strength: number;
  fade: number;
  rects: StretchRect[];
  strokes: Stroke[];
  samplingMask: ReturnType<typeof readSamplingMask>;
}

export const canvasOf = (width: number, height: number) =>
  Object.assign(document.createElement('canvas'), { width, height });

export function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画布尺寸超出浏览器限制，请尝试较小的照片。');
  return ctx;
}

export function previewSize(image: HTMLImageElement, limit = 1800) {
  const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
  return {
    width: Math.max(1, Math.round(image.naturalWidth * scale)),
    height: Math.max(1, Math.round(image.naturalHeight * scale)),
  };
}

export function trace(ctx: CanvasRenderingContext2D, points: Point[]) {
  ctx.beginPath();
  points.forEach(({ x, y }, index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
}

export function drawMaskEdit(ctx: CanvasRenderingContext2D, edit: MaskEdit, image: HTMLImageElement) {
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = '#29edb5';
  if (edit.type === 'auto') {
    ctx.drawImage(edit.mask, 0, 0, image.naturalWidth, image.naturalHeight);
  } else if (edit.type === 'polygon') {
    trace(ctx, edit.points);
    ctx.fill();
  } else {
    if (edit.type === 'erase') ctx.globalCompositeOperation = 'destination-out';
    ctx.lineWidth = edit.width;
    ctx.lineCap = ctx.lineJoin = 'round';
    trace(ctx, edit.points);
    if (edit.points.length === 1) {
      const { x, y } = edit.points[0];
      ctx.arc(x, y, edit.width / 2, 0, Math.PI * 2);
      ctx.fill();
    } else ctx.stroke();
  }
  ctx.restore();
}

export function makeMask(image: HTMLImageElement, width: number, height: number, edits: MaskEdit[]) {
  if (!edits.length) return null;
  const mask = canvasOf(width, height);
  const ctx = context(mask);
  ctx.scale(width / image.naturalWidth, height / image.naturalHeight);
  edits.forEach(edit => drawMaskEdit(ctx, edit, image));
  return mask;
}

// Share the same small coverage map between the preview and full-size export.
// Sampling the first clear pixel outside the mask avoids dragging a face or roof
// across the background. Keep the user's line when no clear pixel can be found.
export function readSamplingMask(mask: HTMLCanvasElement | null, image: HTMLImageElement) {
  if (!mask) return null;
  const { width, height } = previewSize(image, 640);
  const ctx = context(canvasOf(width, height));
  ctx.drawImage(mask, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  return { pixels, width, height, sx: width / image.naturalWidth, sy: height / image.naturalHeight };
}

function sampleOutsideMask(
  target: CanvasRenderingContext2D, image: HTMLImageElement, mask: Settings['samplingMask'],
  edge: Edge, source: Box, dest: Box,
) {
  const across = horizontal(edge);
  const size = across ? source.w : source.h;
  const draw = (offset: number, length: number, shift: number) => {
    if (across) target.drawImage(image, source.x + shift, source.y + offset, size, length, dest.x, dest.y + offset, dest.w, length);
    else target.drawImage(image, source.x + offset, source.y + shift, length, size, dest.x + offset, dest.y, length, dest.h);
  };
  const span = across ? source.h : source.w;
  if (!mask) return draw(0, span, 0);
  const axis = across ? mask.sx : mask.sy;
  const cross = across ? mask.sy : mask.sx;
  const start = across ? source.x : source.y;
  const room = (across ? image.naturalWidth : image.naturalHeight) - size;
  const forward = edge === 'left' || edge === 'top' ? -1 : 1;
  const step = Math.ceil(1 / axis);
  let first = 0;
  let shift = 0;
  for (let offset = 0; offset < span; offset++) {
    const row = Math.floor(((across ? source.y : source.x) + offset) * cross);
    const covered = (pos: number) => {
      const col = Math.floor((pos + size / 2) * axis);
      const i = across ? row * mask.width + col : col * mask.width + row;
      return mask.pixels[4 * i + 3] > 32;
    };
    let delta = 0;
    if (covered(start)) {
      for (let distance = step; distance <= room; distance += step) {
        const a = start + distance * forward;
        const b = start - distance * forward;
        if (a >= 0 && a <= room && !covered(a)) { delta = a - start; break; }
        if (b >= 0 && b <= room && !covered(b)) { delta = b - start; break; }
        if ((a < 0 && b > room) || (b < 0 && a > room)) break;
      }
    }
    if (delta !== shift) {
      if (offset > first) draw(first, offset - first, shift);
      first = offset;
      shift = delta;
    }
  }
  draw(first, span - first, shift);
}

function drawBlock(ctx: CanvasRenderingContext2D, image: HTMLImageElement, rect: StretchRect, mask: Settings['samplingMask']) {
  const { x, y, w, h, edge } = rect;
  if (!rect.enabled) return;
  const sx = edge === 'right' ? x + w - 1 : x;
  const sy = edge === 'bottom' ? y + h - 1 : y;
  sampleOutsideMask(ctx, image, mask, edge, {
    x: sx, y: sy, w: horizontal(edge) ? 1 : w, h: horizontal(edge) ? h : 1,
  }, rect);
}

// Isolate the strip before scaling so interpolation cannot pull in neighboring columns.
function drawBand(ctx: CanvasRenderingContext2D, image: HTMLImageElement, settings: Settings) {
  const { mode, edge, position, band, fade } = settings;
  const { source: s, target: t } = sampleRegion(image.naturalWidth, image.naturalHeight, edge, position, band, mode === 'full');
  const strip = canvasOf(s.w, s.h);
  sampleOutsideMask(context(strip), image, settings.samplingMask, edge, s, { ...s, x: 0, y: 0 });
  ctx.drawImage(strip, t.x, t.y, t.w, t.h);
  if (mode === 'side' && fade) {
    const x = edge === 'right' ? t.x + t.w : t.x;
    const y = edge === 'bottom' ? t.y + t.h : t.y;
    const gradient = ctx.createLinearGradient(x, y, edge === 'left' ? t.w : t.x, edge === 'top' ? t.h : t.y);
    gradient.addColorStop(1 - fade / 100, 'transparent');
    gradient.addColorStop(1, 'black');
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = gradient;
    ctx.fillRect(t.x, t.y, t.w, t.h);
    ctx.restore();
  }
}

function drawStroke(ctx: CanvasRenderingContext2D, image: HTMLImageElement, stroke: Stroke) {
  const { start, end, width, twist } = stroke;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return;
  const angle = Math.atan2(dy, dx) + twist;
  const strip = canvasOf(1, width);
  const sample = context(strip);
  sample.translate(.5, width / 2);
  sample.rotate(-angle);
  sample.drawImage(image, -start.x, -start.y);
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(angle);
  ctx.drawImage(strip, 0, -width / 2, distance, width);
  ctx.restore();
}

export function renderEffect(canvas: HTMLCanvasElement, image: HTMLImageElement, settings: Settings, mask: HTMLCanvasElement | null) {
  const { width, height } = canvas;
  const ctx = context(canvas);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.scale(width / image.naturalWidth, height / image.naturalHeight);
  if (settings.mode === 'blocks' || settings.mode === 'abstract') {
    ctx.imageSmoothingEnabled = false;
    settings.rects.forEach(rect => drawBlock(ctx, image, rect, settings.samplingMask));
  } else {
    drawBand(ctx, image, settings);
    settings.strokes.forEach(stroke => drawStroke(ctx, image, stroke));
  }
  ctx.restore();
  // Cut through the effect, then fill all unpainted and protected areas from the original.
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  if (settings.strength < 100) {
    ctx.globalAlpha = 1 - settings.strength / 100;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
  }
  if (mask) ctx.drawImage(mask, 0, 0, width, height);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.drawImage(image, 0, 0, width, height);
  ctx.restore();
}
