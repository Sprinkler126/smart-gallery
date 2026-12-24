import type { Photo } from '../../types';

function source(url?: string) {
  if (!url) return '';
  return /^(?:https?:|blob:|data:|\/)/.test(url) ? url : '/photowall/' + url;
}

export const originalSource = (photo: Photo) =>
  source(photo.originalUrl || photo.url || photo.previewUrl || photo.thumbnail);

export function loadImage(url: string, signal: AbortSignal, timeout: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (signal.aborted || !url) return reject(new Error('图片地址不可用。'));
    const img = new Image();
    const timer = setTimeout(fail, timeout);
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener('abort', fail);
      img.onload = img.onerror = null;
    }
    function fail() {
      cleanup();
      img.removeAttribute('src');
      reject(new Error('图片加载失败或超时。'));
    }
    signal.addEventListener('abort', fail);
    img.onerror = fail;
    img.onload = () => { cleanup(); resolve(img); };
    if (/^https?:/.test(url)) img.crossOrigin = 'anonymous';
    img.src = url;
  });
}

export async function loadEditorImage(photo: Photo, signal: AbortSignal) {
  const display = source(photo.url);
  // The lightbox often already has an exact, decoded copy of the display image.
  const cached = Array.from(document.images).find(img => img.complete && img.naturalWidth &&
    img.getAttribute('src') === display && new URL(img.src).origin === location.origin);
  if (cached) return cached;
  const urls = new Set([source(photo.previewUrl), display, source(photo.thumbnail), originalSource(photo)]);
  for (const url of urls) {
    if (!url) continue;
    try {
      return await loadImage(url, signal, url === originalSource(photo) ? 30000 : 8000);
    } catch (cause) {
      if (signal.aborted) throw cause;
    }
  }
  throw new Error('这张照片加载失败，请重试或切换照片。');
}
