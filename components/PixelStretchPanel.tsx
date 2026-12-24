import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignJustify, ArrowLeftToLine, Brush, Download, Eraser, Eye, EyeOff, Grid2X2,
  Hand, Loader2, Minus, MousePointer2, Pentagon, Plus, Redo2, Scan, Shuffle, Undo2, UserRoundCheck, X,
} from 'lucide-react';
import type { Photo } from '../types';
import {
  boxBetween, clamp, editRects, edges, generateRects, horizontal, intersects, makeSeed, sampleRegion, scaleRect,
  type Edge, type Mode, type Point, type StretchRect,
} from './pixelStretch/layout';
import {
  canvasOf, context, makeMask, previewSize, readSamplingMask, renderEffect, trace,
  type MaskEdit, type Settings, type Stroke,
} from './pixelStretch/render';
import { loadEditorImage, loadImage, originalSource } from './pixelStretch/images';
import { subjectMask } from './pixelStretch/subject';
import './pixelStretch/panel.css';

interface Props { photos: Photo[]; initialPhotoId?: string; onClose: () => void }
type Tool = 'sample' | 'select' | 'stroke' | 'add' | 'erase' | 'polygon' | 'pan';
type View = 'effect' | 'original' | 'mask';
type Drag =
  | { type: 'sample' }
  | { type: 'pan'; x: number; y: number }
  | { type: 'select'; start: Point; end: Point }
  | { type: 'stroke'; stroke: Stroke }
  | { type: 'brush'; edit: Extract<MaskEdit, { width: number }> };

const styles = [
  ['side', '单侧拉伸', ArrowLeftToLine],
  ['full', '全幅条纹', AlignJustify],
  ['blocks', '错落色块', Grid2X2],
  ['abstract', '自由分块', Shuffle],
] as const;
const edgeLabels = { left: '向左', right: '向右', top: '向上', bottom: '向下' };
const sourceLabels = { left: '左边', right: '右边', top: '上边', bottom: '下边' };
const tips: Record<Tool, string> = {
  sample: '在照片上拖动取样线，松开查看效果。切到原图可对准取色位置。',
  select: '点选或框选色块，按住 Shift 可多选。右键可更改取样边。',
  stroke: '从取样点拖出直线，拖动时滚动滚轮可旋转。',
  add: '涂过的绿色区域会保留原图。切到「效果」检查边缘。',
  erase: '擦掉多余的绿色区域，让背景条纹透出来。',
  polygon: '沿主体轮廓依次点选，点回起点或按「闭合」完成。',
  pan: '拖动画面查看局部，点放大倍数可复位。',
};
const isBlocks = (mode: Mode) => mode === 'blocks' || mode === 'abstract';
const isMaskTool = (tool: Tool) => tool === 'add' || tool === 'erase' || tool === 'polygon';
const safeFilename = (name: string) => name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 80) || 'photo';
function slider(label: string, value: number, change: (n: number) => void, min = 0, max = 100, unit = '%', step = 1) {
  return <label className="ps-slider"><span>{label}<output>{value}{unit}</output></span>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
      onChange={event => change(event.target.valueAsNumber)} />
  </label>;
}

const Editor: React.FC<{ photo: Photo; picker: React.ReactNode; onClose: () => void }> = ({ photo, picker, onClose }) => {
  const [image, setImage] = useState<HTMLImageElement>();
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const requests = useRef<AbortController | null>(null);
  const [exporting, setExporting] = useState(false);
  const [segmenting, setSegmenting] = useState<'person' | 'subject' | null>(null);
  const [mode, setMode] = useState<Mode>('side');
  const [edge, setEdge] = useState<Edge>('left');
  const [position, setPosition] = useState(45);
  const [band, setBand] = useState(1);
  const [strength, setStrength] = useState(100);
  const [fade, setFade] = useState(0);
  const [tool, setTool] = useState<Tool>('sample');
  const [view, setView] = useState<View>('effect');
  const [zoom, setZoom] = useState(1);
  const [brush, setBrush] = useState(4);
  const [protect, setProtect] = useState(true);
  const [skipSubject, setSkipSubject] = useState(true);
  const [edits, setEdits] = useState<MaskEdit[]>([]);
  const [redo, setRedo] = useState<MaskEdit[]>([]);
  const [polygon, setPolygon] = useState<Point[]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [size, setSize] = useState(22);
  const [seed, setSeed] = useState(makeSeed);
  const [grid, setGrid] = useState(false);
  const [customRects, setCustomRects] = useState<StretchRect[]>();
  const [selection, setSelection] = useState(new Set<string>());
  const [menu, setMenu] = useState<Point | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const busy = exporting || !!segmenting;
  const blocks = isBlocks(mode);
  const width = image?.naturalWidth ?? 0;
  const height = image?.naturalHeight ?? 0;
  const short = Math.min(width, height);
  const brushWidth = Math.max(1, Math.round(short * brush / 100));
  const preview = image ? previewSize(image) : { width: 1, height: 1 };
  const generated = useMemo(() => blocks && width
    ? generateRects(width, height, Math.max(2, short * size / 100), seed, mode === 'blocks') : [],
  [blocks, width, height, short, size, seed, mode]);
  const rects = customRects ?? generated;
  const mask = useMemo(() => image && makeMask(image, preview.width, preview.height, edits),
    [image, preview.width, preview.height, edits]);
  const samplingMask = useMemo(() => image && protect && skipSubject ? readSamplingMask(mask, image) : null,
    [image, mask, protect, skipSubject]);
  const settings: Settings = { mode, edge, position, band, strength, fade, rects, strokes, samplingMask };
  const source = originalSource(photo);

  useEffect(() => {
    const controller = new AbortController();
    requests.current = controller;
    setLoadError('');
    loadEditorImage(photo, controller.signal).then(img => {
      if (!controller.signal.aborted) setImage(img);
    }).catch(cause => {
      if (!controller.signal.aborted) setLoadError(cause.message);
    });
    return () => controller.abort();
  }, [photo, attempt]);

  function chooseTool(next: Tool) {
    setDrag(null);
    setTool(next);
    setMenu(null);
    setError('');
    if (next === 'pan') return;
    if (isMaskTool(next)) setProtect(true);
    setView(isMaskTool(next) ? 'mask' : 'effect');
    if (next !== 'polygon') setPolygon([]);
    if (next !== 'select') setSelection(new Set());
  }

  function resetLayout() {
    setCustomRects(undefined);
    setSelection(new Set());
    setMenu(null);
  }

  function chooseMode(next: Mode) {
    if (next !== mode) {
      if (isBlocks(next)) {
        setSize(next === 'blocks' ? 22 : 10);
        setGrid(false);
        resetLayout();
      }
      if (next === 'full' && mode !== 'side') setPosition(22);
      setMode(next);
    }
    chooseTool(isBlocks(next) ? 'select' : 'sample');
  }

  function commitEdit(edit: MaskEdit) {
    setEdits(previous => [...previous, edit]);
    setRedo([]);
    setProtect(true);
  }

  function finishPolygon() {
    if (polygon.length < 3) return;
    commitEdit({ type: 'polygon', points: polygon });
    setPolygon([]);
    setView('effect');
  }

  function undoMask() {
    if (polygon.length) return setPolygon(polygon.slice(0, -1));
    if (!edits.length) return;
    setRedo([...redo, edits[edits.length - 1]]);
    setEdits(edits.slice(0, -1));
  }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      // The lightbox underneath also has global navigation and deletion shortcuts.
      event.stopPropagation();
      if (event.target instanceof HTMLInputElement && event.target.type === 'text') return;
      if (event.key === 'Escape') {
        if (menu) setMenu(null);
        else if (polygon.length) setPolygon([]);
        else if (!busy) onClose();
      }
      if (event.key === 'Enter' && polygon.length >= 3) {
        event.preventDefault();
        finishPolygon();
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'z') {
        event.preventDefault();
        undoMask();
      }
    };
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  });

  // Coalesce high-frequency pointer moves, and never draw editor guides into the export.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!image || !canvas) return;
    const frame = requestAnimationFrame(() => {
      const ctx = context(canvas);
      const activeMask = drag?.type === 'brush'
        ? makeMask(image, canvas.width, canvas.height, [...edits, drag.edit]) : mask;
      if (view === 'effect') {
        const current = drag?.type === 'stroke' ? { ...settings, strokes: [...strokes, drag.stroke] } : settings;
        renderEffect(canvas, image, current, protect ? activeMask : null);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        if (view === 'mask' && activeMask) {
          ctx.globalAlpha = .55;
          ctx.drawImage(activeMask, 0, 0);
          ctx.globalAlpha = 1;
        }
      }
      ctx.save();
      ctx.scale(canvas.width / width, canvas.height / height);
      const unit = width / canvas.getBoundingClientRect().width;
      ctx.lineWidth = unit;
      ctx.strokeStyle = '#f9d673';
      if (view === 'effect' && blocks && tool === 'select') {
        for (const r of rects) {
          const selected = selection.has(r.id);
          if (selected) {
            ctx.fillStyle = 'rgba(255,206,85,.18)';
            ctx.fillRect(r.x, r.y, r.w, r.h);
          }
          ctx.strokeStyle = selected ? '#ffdb6a' : 'rgba(255,255,255,.4)';
          if (selected || grid) ctx.strokeRect(r.x, r.y, r.w, r.h);
        }
        if (drag?.type === 'select') {
          const b = boxBetween(drag.start, drag.end);
          ctx.strokeStyle = 'white';
          ctx.strokeRect(b.x, b.y, b.w, b.h);
        }
      }
      if (tool === 'sample' && (view === 'original' || drag?.type === 'sample')) {
        const { line } = sampleRegion(width, height, edge, position, band, mode === 'full');
        trace(ctx, horizontal(edge) ? [{ x: line, y: 0 }, { x: line, y: height }] : [{ x: 0, y: line }, { x: width, y: line }]);
        ctx.shadowColor = 'black';
        ctx.shadowBlur = 3;
        ctx.lineWidth = 2 * unit;
        ctx.stroke();
      }
      if (polygon.length && view === 'mask') {
        trace(ctx, polygon);
        ctx.fillStyle = 'rgba(41,237,181,.35)';
        ctx.fill();
        ctx.stroke();
        polygon.forEach(({ x, y }, i) => {
          ctx.beginPath();
          ctx.fillStyle = i ? 'white' : '#f9d673';
          ctx.arc(x, y, unit * (i ? 3 : 5), 0, Math.PI * 2);
          ctx.fill();
        });
      }
      ctx.restore();
    });
    return () => cancelAnimationFrame(frame);
  });

  function pointAt(event: React.MouseEvent<HTMLCanvasElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width * width, 0, width - 1),
      y: clamp((event.clientY - bounds.top) / bounds.height * height, 0, height - 1),
    };
  }

  function sample(point: Point) {
    const ratio = horizontal(edge) ? point.x / Math.max(1, width - 1) : point.y / Math.max(1, height - 1);
    setPosition(Math.round(1000 * ratio) / 10);
  }

  function selectBlocks(start: Point, end: Point, additive: boolean, rightClick = false) {
    const box = boxBetween(start, end);
    const hits = rects.filter(r => box.w < 1 || box.h < 1
      ? end.x >= r.x && end.x < r.x + r.w && end.y >= r.y && end.y < r.y + r.h
      : intersects(r, box));
    const groups = new Set(hits.map(r => r.groupId).filter(Boolean));
    const ids = rects.filter(r => hits.includes(r) || (r.groupId && groups.has(r.groupId))).map(r => r.id);
    if (rightClick && ids.every(id => selection.has(id))) return;
    setSelection(new Set(additive ? [...selection, ...ids] : ids));
  }

  function pointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || event.button !== 0 || busy) return;
    const point = pointAt(event);
    const stage = stageRef.current!;
    setMenu(null);
    setError('');
    event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === 'pan') {
      setDrag({ type: 'pan', x: stage.scrollLeft + event.clientX, y: stage.scrollTop + event.clientY });
    } else if (tool === 'sample') {
      setDrag({ type: 'sample' });
      sample(point);
    } else if (tool === 'select') {
      setView('effect');
      setDrag({ type: 'select', start: point, end: point });
    } else if (tool === 'stroke') {
      setView('effect');
      setDrag({ type: 'stroke', stroke: { start: point, end: point, width: brushWidth, twist: 0 } });
    } else {
      setProtect(true);
      setView('mask');
      if (tool === 'polygon') {
        const radius = 12 * width / event.currentTarget.getBoundingClientRect().width;
        if (polygon.length >= 3 && Math.hypot(polygon[0].x - point.x, polygon[0].y - point.y) <= radius) finishPolygon();
        else setPolygon([...polygon, point]);
      } else {
        setDrag({ type: 'brush', edit: { type: tool, width: brushWidth, points: [point] } });
      }
    }
  }

  function pointerUpdate(event: React.PointerEvent<HTMLCanvasElement>, done: boolean) {
    if (!event.isPrimary || !drag) return;
    const point = pointAt(event);
    if (drag.type === 'sample') {
      sample(point);
      if (done) setView('effect');
    } else if (drag.type === 'pan') {
      stageRef.current?.scrollTo(drag.x - event.clientX, drag.y - event.clientY);
    } else if (drag.type === 'select') {
      if (done) selectBlocks(drag.start, point, event.shiftKey);
      else setDrag({ ...drag, end: point });
    } else if (drag.type === 'stroke') {
      const stroke = { ...drag.stroke, end: point };
      if (!done) setDrag({ type: 'stroke', stroke });
      else if (Math.hypot(point.x - stroke.start.x, point.y - stroke.start.y) >= 1) setStrokes([...strokes, stroke]);
    } else {
      const { points } = drag.edit;
      const last = points[points.length - 1];
      const edit = point.x === last.x && point.y === last.y ? drag.edit : { ...drag.edit, points: [...points, point] };
      if (done) commitEdit(edit);
      else setDrag({ type: 'brush', edit });
    }
    if (done) setDrag(null);
  }

  async function detect(kind: 'person' | 'subject') {
    if (!image) return;
    setSegmenting(kind);
    setError('');
    try {
      const result = kind === 'subject'
        ? await subjectMask(photo.id, source)
        : await (await import('./pixelStretch/portrait')).portraitMask(image);
      if (!result) return setError(kind === 'subject'
        ? '没有识别出明显的前景。试试人像识别或多边形选取。'
        : '没找到清晰人像。远处人物可以放大后用保护笔涂选。');
      commitEdit({ type: 'auto', mask: result });
      chooseTool('add');
      setView('effect');
    } catch (cause) {
      setError(kind === 'subject' && cause instanceof Error ? cause.message : '识别失败，可用保护笔或多边形手动选取。');
    } finally {
      setSegmenting(null);
    }
  }

  async function exportPng() {
    if (!image) return;
    setExporting(true);
    setError('');
    try {
      // Download the original only for export. Never silently save a small thumbnail.
      const original = image.src === new URL(source, document.baseURI).href
        ? image : await loadImage(source, requests.current!.signal, 120000).catch(() => {
          throw new Error('原图加载失败，编辑内容已保留，请重试导出。');
        });
      const w = original.naturalWidth;
      const h = original.naturalHeight;
      const sx = w / width;
      const sy = h / height;
      const point = (p: Point) => ({ x: p.x * sx, y: p.y * sy });
      const output = canvasOf(w, h);
      const fullMask = protect ? makeMask(image, w, h, edits) : null;
      renderEffect(output, original, {
        ...settings,
        band: band === 1 ? 1 : Math.round(band * (horizontal(edge) ? sx : sy)),
        rects: rects.map(r => scaleRect(r, sx, sy)).filter(r => r.w > 0 && r.h > 0),
        strokes: strokes.map(s => ({
          ...s, start: point(s.start), end: point(s.end), width: Math.max(1, Math.round(s.width * Math.min(sx, sy))),
        })),
        samplingMask: samplingMask && { ...samplingMask, sx: samplingMask.width / w, sy: samplingMask.height / h },
      }, fullMask);
      if (fullMask) fullMask.width = 0;
      const blob = await new Promise<Blob | null>(resolve => output.toBlob(resolve, 'image/png'));
      output.width = 0;
      if (!blob) throw new Error('无法生成 PNG，请检查浏览器可用内存。');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'pixel-stretch-' + safeFilename(photo.title || photo.id) + '.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setExporting(false);
    }
  }

  function updateSelection(changes: Partial<StretchRect>) {
    setCustomRects(rects.map(r => selection.has(r.id) ? { ...r, ...changes } : r));
    setMenu(null);
  }
  const edgeOptions = edges.map(side => <button key={side} onClick={() => updateSelection({ edge: side })}>{sourceLabels[side]}</button>);
  const toolButton = (id: Tool, label: string, icon: React.ReactNode) =>
    <button aria-pressed={tool === id} onClick={() => chooseTool(id)}>{icon}{label}</button>;
  const changeZoom = (next: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const ratio = next / zoom;
    const x = (stage.scrollLeft + stage.clientWidth / 2) * ratio - stage.clientWidth / 2;
    const y = (stage.scrollTop + stage.clientHeight / 2) * ratio - stage.clientHeight / 2;
    setZoom(next);
    requestAnimationFrame(() => stage.scrollTo(x, y));
    if (next === 1 && tool === 'pan') chooseTool(blocks ? 'select' : 'sample');
  };

  return <>
    <header>
      <h2>像素拉伸</h2>{picker}
      <button className="ps-export" onClick={exportPng} disabled={!image || busy || !!polygon.length}>
        {exporting ? <Loader2 className="ps-spin"/> : <Download/>} 导出 PNG
      </button>
      <button aria-label="关闭" onClick={onClose}><X/></button>
    </header>
    <div className="ps-body">
      <div className="ps-work">
        <div className="ps-bar">
          <div className="ps-row">
            {(['effect', 'original', 'mask'] as const).map((v, i) =>
              <button key={v} aria-pressed={v === view} onClick={() => setView(v)}>{['效果', '原图', '蒙版'][i]}</button>)}
          </div>
          <div className="ps-row">
            {zoom > 1 && <button aria-label="移动画面" aria-pressed={tool === 'pan'} onClick={() => chooseTool('pan')}><Hand/></button>}
            <button aria-label="缩小" disabled={zoom === 1} onClick={() => changeZoom(zoom / 2)}><Minus/></button>
            <button title="适应窗口" onClick={() => changeZoom(1)}>{zoom === 1 ? '适应' : zoom + '×'}</button>
            <button aria-label="放大" disabled={zoom === 8} onClick={() => changeZoom(zoom * 2)}><Plus/></button>
          </div>
        </div>
        <div className="ps-stage" ref={stageRef}>
          {image ? <canvas ref={canvasRef} width={preview.width} height={preview.height}
            style={{ width: 'min(' + zoom * 100 + 'cqw, ' + zoom * 100 * width / height + 'cqh)', cursor: tool === 'pan' ? 'grab' : 'crosshair' }}
            onPointerDown={pointerDown} onPointerMove={event => pointerUpdate(event, false)}
            onPointerUp={event => pointerUpdate(event, true)} onPointerCancel={() => setDrag(null)}
            onWheel={event => {
              if (drag?.type !== 'stroke') return;
              setDrag({ type: 'stroke', stroke: { ...drag.stroke, twist: drag.stroke.twist + Math.sign(event.deltaY) * .05 } });
            }}
            onContextMenu={event => {
              event.preventDefault();
              if (tool !== 'select') return;
              const point = pointAt(event);
              selectBlocks(point, point, false, true);
              setMenu({ x: clamp(event.clientX, 8, window.innerWidth - 190), y: clamp(event.clientY, 8, window.innerHeight - 115) });
            }} /> : loadError
              ? <button style={{ margin: 'auto', flex: 'none' }} onClick={() => setAttempt(n => n + 1)}>重新加载</button>
              : <Loader2 className="ps-spin" />}
        </div>
        <div className="ps-tip" role="status">{loadError || error || (!image ? '正在加载照片预览…'
          : exporting ? '正在加载原图并导出 PNG…' : segmenting ? '正在生成主体蒙版，首次使用可能需要一些时间…' : tips[tool])}</div>
      </div>
      <aside>
        <section>
          <div className="ps-label">拉伸方式 {image && <small>预览 {width} × {height}</small>}</div>
          <div className="ps-grid">{styles.map(([key, name, Icon]) =>
            <button key={key} aria-pressed={mode === key} onClick={() => chooseMode(key)}><Icon/>{name}</button>
          )}</div>
          {blocks ? <>
            {slider('色块大小', size, n => { setSize(n); resetLayout(); chooseTool('select'); }, 2, 40)}
            <div className="ps-row">
              <button onClick={() => { resetLayout(); setSeed(makeSeed()); chooseTool('select'); }}><Shuffle/>换一组</button>
              <button aria-pressed={grid} onClick={() => { setGrid(!grid); chooseTool('select'); }}>辅助线</button>
              {toolButton('select', '框选', <MousePointer2/>)}
            </div>
          </> : <>
            <div className="ps-row">
              {mode === 'side' ? edges.map(side =>
                <button key={side} aria-pressed={edge === side} onClick={() => { setEdge(side); chooseTool('sample'); }}>{edgeLabels[side]}</button>
              ) : (['left', 'top'] as const).map(side =>
                <button key={side} aria-pressed={horizontal(edge) === horizontal(side)} onClick={() => { setEdge(side); chooseTool('sample'); }}>{side === 'left' ? '横向' : '纵向'}</button>
              )}
            </div>
            {slider(horizontal(edge) ? '取样线 · 距左' : '取样线 · 距顶', position, n => {
              setPosition(n); chooseTool('sample');
            }, 0, 100, '%', .1)}
          </>}
          {slider('拉伸强度', strength, n => { setStrength(n); setView('effect'); })}
        </section>
        <section>
          <div className="ps-label">保护主体
            <button disabled={!edits.length} aria-pressed={protect && !!edits.length} onClick={() => { setProtect(!protect); setView('effect'); }}>
              {protect && edits.length ? <Eye/> : <EyeOff/>}{!edits.length ? '未选取' : protect ? '已开启' : '已关闭'}
            </button>
          </div>
          <div className="ps-row">
            <button disabled={busy || !image || !!polygon.length} onClick={() => detect('subject')}>
              {segmenting === 'subject' ? <Loader2 className="ps-spin"/> : <Scan/>}
              {segmenting === 'subject' ? '提取中…' : '自动提取主体'}
            </button>
            <button disabled={busy || !image || !!polygon.length} onClick={() => detect('person')}>
              {segmenting === 'person' ? <Loader2 className="ps-spin"/> : <UserRoundCheck/>}
              {segmenting === 'person' ? '识别中…' : '自动识别人像'}
            </button>
          </div>
          <div className="ps-row">
            {toolButton('add', '保护笔', <Brush/>)}
            {toolButton('erase', '擦除', <Eraser/>)}
            {toolButton('polygon', '多边形', <Pentagon/>)}
          </div>
          <div className="ps-row">
            <button aria-label="撤销保护" onClick={undoMask} disabled={!edits.length && !polygon.length}><Undo2/>撤销</button>
            <button aria-label="重做保护" disabled={!redo.length || !!polygon.length} onClick={() => {
              setEdits([...edits, redo[redo.length - 1]]); setRedo(redo.slice(0, -1)); setProtect(true);
            }}><Redo2/>重做</button>
          </div>
          {polygon.length > 0 && <div className="ps-row">
            <button onClick={() => setPolygon([])}>取消选点</button>
            <button disabled={polygon.length < 3} onClick={finishPolygon}>闭合（{polygon.length} 点）</button>
          </div>}
          {(tool === 'add' || tool === 'erase' || tool === 'stroke') && slider('笔宽 · 短边占比', brush, setBrush, .2, 30, '%', .2)}
          {edits.length > 0 && protect && <label className="ps-skip">
            <input type="checkbox" checked={skipSubject} onChange={e => { setSkipSubject(e.target.checked); setView('effect'); }}/>
            背景取样避开主体
          </label>}
          {edits.length > 0 && <button className="ps-clear" onClick={() => {
            setEdits([]); setRedo([]); setPolygon([]); setView('effect');
          }}>清空保护</button>}
        </section>
        {blocks ? <section>
          <div className="ps-label">已选 {selection.size} 块<button onClick={() => setSelection(new Set())}>取消选择</button></div>
          <fieldset disabled={!selection.size}>
            <div className="ps-row">{edgeOptions}</div>
            <div className="ps-row">
              <button onClick={() => updateSelection({ enabled: false })}>保留原图</button>
              <button onClick={() => updateSelection({ enabled: true })}>拉伸</button>
              {(['split', 'merge'] as const).map(action =>
                <button key={action} disabled={action === 'merge' && selection.size < 2} onClick={() => {
                  setCustomRects(editRects(rects, selection, action)); setSelection(new Set());
                }}>{action === 'split' ? '拆分' : '合并'}</button>
              )}
            </div>
          </fieldset>
          <label className="ps-seed">随机种子<input type="text" value={seed} onChange={e => { resetLayout(); setSeed(e.target.value); }} /></label>
        </section> : <section>
          <div className="ps-row">
            {toolButton('sample', '取样线', <MousePointer2/>)}
            {toolButton('stroke', '直线拉伸', <Minus/>)}
          </div>
          {strokes.length > 0 && <div className="ps-row">
            <button onClick={() => setStrokes(strokes.slice(0, -1))}>撤销直线</button>
            <button onClick={() => setStrokes([])}>清空直线</button>
          </div>}
          {slider('取样宽度', band, n => { setBand(n); setView('effect'); }, 1, 80, ' px')}
          {mode === 'side' && slider('边界渐隐', fade, n => { setFade(n); setView('effect'); })}
        </section>}
      </aside>
    </div>
    {menu && <div className="ps-menu" style={{ left: menu.x, top: menu.y }}>取样边<div className="ps-grid">{edgeOptions}</div></div>}
  </>;
}

export default function PixelStretchPanel({ photos, initialPhotoId, onClose }: Props) {
  const [id, setId] = useState(initialPhotoId);
  const photo = photos.find(item => item.id === id) ?? photos[0];
  const picker = useMemo(() =>
    <select aria-label="照片" value={photo?.id} onChange={event => setId(event.target.value)}>
      {photos.map(item => <option key={item.id} value={item.id}>{item.title || item.id}</option>)}
    </select>, [photos, photo?.id]);
  return <div className="ps-panel" role="dialog" aria-modal="true" aria-label="像素拉伸">
    {photo ? <Editor key={photo.id} photo={photo} picker={picker} onClose={onClose} /> :
      <button onClick={onClose}>暂无可用照片，关闭</button>}
  </div>;
}
