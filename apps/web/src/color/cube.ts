/**
 * Adobe/Resolve .cube 3D LUT files: a header (TITLE, LUT_3D_SIZE, optional
 * DOMAIN_MIN / DOMAIN_MAX) and size³ lines of "r g b" with red changing
 * fastest. Values are stored 0..65535 for the project.
 */
export interface ParsedLut {
  title: string;
  size: number;
  /** size³ × 3 values, 0..65535, red fastest. */
  data: Uint16Array;
}

export class CubeError extends Error {
  override name = "CubeError";
}

export function parseCube(text: string, fallbackTitle = "LUT"): ParsedLut {
  let title = "";
  let size = 0;
  let min = [0, 0, 0];
  let max = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [word, ...rest] = line.split(/\s+/);
    const key = word!.toUpperCase();
    if (key === "TITLE") {
      title = line.slice(5).trim().replace(/^"|"$/g, "");
    } else if (key === "LUT_3D_SIZE") {
      size = Number(rest[0]);
    } else if (key === "LUT_1D_SIZE") {
      throw new CubeError("1D LUTs are not supported; export a 3D LUT (.cube with LUT_3D_SIZE)");
    } else if (key === "DOMAIN_MIN") {
      min = rest.slice(0, 3).map(Number);
    } else if (key === "DOMAIN_MAX") {
      max = rest.slice(0, 3).map(Number);
    } else if (/^[-+.\d]/.test(word!)) {
      const nums = line.split(/\s+/).slice(0, 3).map(Number);
      if (nums.length !== 3 || nums.some((n) => !Number.isFinite(n))) throw new CubeError(`Bad line in the LUT: "${line.slice(0, 40)}"`);
      values.push(...nums);
    }
    // Other keywords (LUT_3D_INPUT_RANGE and vendor lines) are ignored.
  }
  if (!Number.isInteger(size) || size < 2 || size > 65) throw new CubeError("The LUT needs LUT_3D_SIZE between 2 and 65");
  if (values.length !== size ** 3 * 3) throw new CubeError(`The LUT should have ${size ** 3} colours but has ${Math.floor(values.length / 3)}`);
  const data = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const c = i % 3;
    const span = max[c]! - min[c]! || 1;
    data[i] = Math.round(Math.min(1, Math.max(0, (values[i]! - min[c]!) / span)) * 65535);
  }
  return { title: title || fallbackTitle, size, data };
}

/** Look a colour up (0..1 each) in a parsed LUT with trilinear blending; for tests and the 2D preview. */
export function sampleLut(lut: { size: number; data: Uint16Array }, rgb: readonly [number, number, number]): [number, number, number] {
  const n = lut.size;
  const pos = rgb.map((v) => Math.min(1, Math.max(0, v)) * (n - 1));
  const i0 = pos.map((p) => Math.min(n - 2, Math.floor(p)));
  const f = pos.map((p, k) => p - i0[k]!);
  const at = (r: number, g: number, b: number, c: number) => lut.data[((b * n + g) * n + r) * 3 + c]! / 65535;
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let v = 0;
    for (let dr = 0; dr < 2; dr++)
      for (let dg = 0; dg < 2; dg++)
        for (let db = 0; db < 2; db++) {
          const w = (dr ? f[0]! : 1 - f[0]!) * (dg ? f[1]! : 1 - f[1]!) * (db ? f[2]! : 1 - f[2]!);
          v += w * at(i0[0]! + dr, i0[1]! + dg, i0[2]! + db, c);
        }
    out[c] = v;
  }
  return out;
}
