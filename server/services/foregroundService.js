import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('./foreground.swift', import.meta.url));
let active = false;

// Only accept the gallery's own orientation-normalized previews. Limit Vision to one
// process at a time, including on the first invocation while Swift builds its modules.
export async function foregroundMask(gallery, photo) {
  if (process.platform !== 'darwin') return { status: 501 };
  if (active) return { status: 429 };
  active = true;
  try {
    const preview = await gallery.imageProcessor.getPreviewImage(photo.originalPath);
    if (!preview) return { status: 404 };
    const input = await readFile(preview.path);
    const mask = await new Promise((resolve, reject) => {
      const child = execFile('/usr/bin/swift', [helper], {
        encoding: 'buffer', timeout: 90000, maxBuffer: 8 * 1024 * 1024,
      }, (error, stdout) => error ? reject(error) : resolve(stdout));
      child.stdin.on('error', reject);
      child.stdin.end(input);
    });
    return mask.length ? { status: 200, mask } : { status: 204 };
  } finally {
    active = false;
  }
}
