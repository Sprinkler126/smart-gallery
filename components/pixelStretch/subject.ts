import { canvasOf, context } from './render';

export async function subjectMask(id: string, source: string) {
  const base = import.meta.env.VITE_API_URL || '/photowall/api';
  const params = new URL(source, window.location.href).searchParams;
  const url = base + '/subject-mask/' + encodeURIComponent(id) + '?v=' + encodeURIComponent(params.get('v') || '');
  const response = await fetch(url, { signal: AbortSignal.timeout(100000) });
  if (response.status === 204) return null;
  if (response.status === 429) throw new Error('另一张照片正在提取主体，请稍后重试。');
  if (!response.ok || !response.headers.get('content-type')?.includes('image/png')) {
    throw new Error('本机前景分割不可用，可改用人像识别或手动选取。');
  }
  const bitmap = await createImageBitmap(await response.blob());
  const mask = canvasOf(bitmap.width, bitmap.height);
  const ctx = context(mask);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, mask.width, mask.height);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    data[i + 3] = data[i];
    data[i] = 41;
    data[i + 1] = 237;
    data[i + 2] = 181;
  }
  ctx.putImageData(pixels, 0, 0);
  return mask;
}
