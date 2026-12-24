import type { SelfieSegmentation } from '@mediapipe/selfie_segmentation';
import main from '@mediapipe/selfie_segmentation/selfie_segmentation.js?url';
import graph from '@mediapipe/selfie_segmentation/selfie_segmentation.binarypb?url';
import model from '@mediapipe/selfie_segmentation/selfie_segmentation.tflite?url';
import landscape from '@mediapipe/selfie_segmentation/selfie_segmentation_landscape.tflite?url';
import simdScript from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.js?url';
import simd from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.wasm?url';
import script from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.js?url';
import wasm from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.wasm?url';
import { canvasOf, context, previewSize } from './render';

// The packaged MediaPipe runtime expects classic scripts and resolves files by name.
const files: Record<string, string> = {
  'selfie_segmentation.binarypb': graph,
  'selfie_segmentation.tflite': model,
  'selfie_segmentation_landscape.tflite': landscape,
  'selfie_segmentation_solution_simd_wasm_bin.js': simdScript,
  'selfie_segmentation_solution_simd_wasm_bin.wasm': simd,
  'selfie_segmentation_solution_wasm_bin.js': script,
  'selfie_segmentation_solution_wasm_bin.wasm': wasm,
};

type Runtime = typeof SelfieSegmentation;
async function loadRuntime() {
  const host = window as Window & { SelfieSegmentation?: Runtime };
  if (!host.SelfieSegmentation) {
    await new Promise<void>((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = main;
      tag.onload = () => resolve();
      tag.onerror = () => reject(new Error('人像模型加载失败。'));
      document.head.appendChild(tag);
    });
  }
  if (!host.SelfieSegmentation) throw new Error('人像模型加载失败。');
  return host.SelfieSegmentation;
}

export async function portraitMask(image: HTMLImageElement) {
  const Segmenter = await loadRuntime();
  const segmenter = new Segmenter({ locateFile: file => files[file] });
  const { width, height } = previewSize(image, 1024);
  const input = canvasOf(width, height);
  context(input).drawImage(image, 0, 0, width, height);
  const mask = canvasOf(width, height);
  const ctx = context(mask);
  try {
    segmenter.setOptions({ modelSelection: width > height ? 1 : 0 });
    segmenter.onResults(({ segmentationMask }) => {
      ctx.drawImage(segmentationMask, 0, 0, width, height);
    });
    await segmenter.send({ image: input });
    const pixels = ctx.getImageData(0, 0, width, height);
    const data = pixels.data;
    let found = false;
    for (let i = 0; i < data.length; i += 4) {
      // Retain a short soft transition at hair and clothing edges.
      data[i] = 41;
      data[i + 1] = 237;
      data[i + 2] = 181;
      data[i + 3] = (data[i + 3] - 85) * 3;
      if (data[i + 3] > 128) found = true;
    }
    ctx.putImageData(pixels, 0, 0);
    return found ? mask : null;
  } finally {
    await segmenter.close();
  }
}
