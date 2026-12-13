/**
 * YuNet face detector (OpenCV Zoo, MIT; ADR-013): BGR 0..255 input, outputs
 * per stride (8, 16, 32) of class score, objectness and box. Decoded the
 * way OpenCV's FaceDetectorYN does it.
 */

export const YUNET_SIZE = 640;
const STRIDES = [8, 16, 32] as const;

/** A face in input pixels with its score. */
export interface FaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

type Outputs = Record<string, { data: ArrayLike<number> }>;

export function decodeYunet(out: Outputs, size = YUNET_SIZE, threshold = 0.6): FaceBox[] {
  const boxes: FaceBox[] = [];
  for (const s of STRIDES) {
    const cls = out[`cls_${s}`]?.data;
    const obj = out[`obj_${s}`]?.data;
    const bbox = out[`bbox_${s}`]?.data;
    if (!cls || !obj || !bbox) continue;
    const cols = Math.floor(size / s);
    const rows = Math.floor(size / s);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const score = Math.sqrt(Math.min(1, Math.max(0, cls[i]!)) * Math.min(1, Math.max(0, obj[i]!)));
        if (score < threshold) continue;
        const cx = (c + bbox[i * 4]!) * s;
        const cy = (r + bbox[i * 4 + 1]!) * s;
        const w = Math.exp(bbox[i * 4 + 2]!) * s;
        const h = Math.exp(bbox[i * 4 + 3]!) * s;
        boxes.push({ x: cx - w / 2, y: cy - h / 2, w, h, score });
      }
    }
  }
  return boxes;
}

export function iou(a: FaceBox, b: FaceBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** Keep the best of each cluster of overlapping boxes. */
export function nms(boxes: readonly FaceBox[], overlap = 0.3): FaceBox[] {
  const keep: FaceBox[] = [];
  for (const b of [...boxes].sort((p, q) => q.score - p.score)) if (keep.every((k) => iou(k, b) < overlap)) keep.push(b);
  return keep;
}

/** RGBA pixels (size x size) to the BGR planar float input YuNet takes. */
export function toInput(rgba: Uint8ClampedArray, size = YUNET_SIZE): Float32Array {
  const n = size * size;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    out[i] = rgba[i * 4 + 2]!;
    out[n + i] = rgba[i * 4 + 1]!;
    out[2 * n + i] = rgba[i * 4]!;
  }
  return out;
}
