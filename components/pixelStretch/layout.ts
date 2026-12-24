export type Edge = 'left' | 'right' | 'top' | 'bottom';
export type Mode = 'full' | 'side' | 'blocks' | 'abstract';
export interface Point { x: number; y: number }
export interface Box extends Point { w: number; h: number }
export interface StretchRect extends Box {
  id: string;
  edge: Edge;
  enabled: boolean;
  groupId?: string;
}

export const edges: Edge[] = ['left', 'right', 'top', 'bottom'];
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const horizontal = (edge: Edge) => edge === 'left' || edge === 'right';
export const makeSeed = () => Math.random().toString(36).slice(2, 10);
export const boxBetween = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y),
});
export const intersects = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// Geometry uses the source image dimensions, independent of the on-screen canvas.
export function sampleRegion(width: number, height: number, edge: Edge, position: number, band: number, full: boolean) {
  const across = horizontal(edge);
  const span = across ? width : height;
  const line = clamp(Math.round((span - 1) * position / 100), 0, span - 1);
  const start = full || edge === 'left' || edge === 'top' ? 0 : line;
  const end = full || edge === 'right' || edge === 'bottom' ? span : line + 1;
  const size = clamp(Math.round(band), 1, end - start);
  const from = clamp(line - Math.floor(size / 2), start, end - size);
  const box = (offset: number, length: number): Box => across
    ? { x: offset, y: 0, w: length, h: height }
    : { x: 0, y: offset, w: width, h: length };
  return { source: box(from, size), target: box(start, end - start), line };
}

function randomSequence(seed: string) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function split(box: Box, alongX: boolean, cut: number): [Box, Box] {
  const { x, y, w, h } = box;
  return alongX
    ? [{ x, y, w: cut, h }, { x: x + cut, y, w: w - cut, h }]
    : [{ x, y, w, h: cut }, { x, y: y + cut, w, h: h - cut }];
}

export function generateRects(width: number, height: number, average: number, seed: string, striped: boolean) {
  const random = randomSequence(seed);
  const count = clamp(Math.round(width * height / average ** 2), 1, 1600);
  const min = Math.max(2, Math.round(average * (striped ? .14 : .3)));
  const boxes: Box[] = [{ x: 0, y: 0, w: width, h: height }];
  // Vary the split priority to leave some long unbroken bands beside narrow columns.
  const weight = (box: Box) => box.w * box.h * (striped ? .2 + random() ** 2 * 3 : 1);
  const weights = [weight(boxes[0])];
  while (boxes.length < count) {
    let index = -1;
    for (let i = 0; i < boxes.length; i++) {
      if (Math.max(boxes[i].w, boxes[i].h) >= min * 2 && (index < 0 || weights[i] > weights[index])) index = i;
    }
    if (index < 0) break;
    const box = boxes[index];
    const ratio = striped ? .4 + random() * 1.8 : .85 + random() * .33;
    const alongX = box.h < min * 2 || (box.w >= min * 2 && box.w > box.h * ratio);
    const span = alongX ? box.w : box.h;
    const cut = clamp(Math.round(span * (.5 + (random() - .5) * (striped ? .68 : .3))), min, span - min);
    const [a, b] = split(box, alongX, cut);
    boxes[index] = a;
    boxes.push(b);
    weights[index] = weight(a);
    weights.push(weight(b));
  }
  return boxes.map((box, i): StretchRect => ({
    ...box, id: String(i), enabled: true, edge: edges[Math.floor(random() * (striped ? 2 : 4))],
  }));
}

export function editRects(rects: StretchRect[], ids: Set<string>, action: 'split' | 'merge') {
  const selected = rects.filter(rect => ids.has(rect.id));
  if (!selected.length) return rects;
  if (action === 'split') {
    return rects.flatMap(rect => {
      const span = Math.max(rect.w, rect.h);
      if (!ids.has(rect.id) || span < 2) return [rect];
      return split(rect, rect.w >= rect.h, Math.floor(span / 2)).map((box, i) => ({
        ...rect, ...box, groupId: undefined, id: rect.id + '-' + i,
      }));
    });
  }
  const x = Math.min(...selected.map(r => r.x));
  const y = Math.min(...selected.map(r => r.y));
  const w = Math.max(...selected.map(r => r.x + r.w)) - x;
  const h = Math.max(...selected.map(r => r.y + r.h)) - y;
  const id = makeSeed();
  if (selected.reduce((area, r) => area + r.w * r.h, 0) !== w * h) {
    return rects.map(r => ids.has(r.id) ? { ...r, groupId: id } : r);
  }
  return [...rects.filter(r => !ids.has(r.id)), {
    x, y, w, h, id, edge: selected[0].edge, enabled: selected.every(r => r.enabled),
  }];
}

// Round shared boundaries once so adjacent blocks still meet on the original.
export function scaleRect(rect: StretchRect, sx: number, sy: number): StretchRect {
  const x = Math.round(rect.x * sx);
  const y = Math.round(rect.y * sy);
  return {
    ...rect, x, y,
    w: Math.round((rect.x + rect.w) * sx) - x,
    h: Math.round((rect.y + rect.h) * sy) - y,
  };
}
