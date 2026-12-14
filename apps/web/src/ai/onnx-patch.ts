/**
 * Minimal ONNX model surgery in the browser, for models whose graph uses an
 * op the web runtime lacks in a part that does not depend on the input
 * (HT-Demucs builds its iSTFT window-sum in float64, which onnxruntime-web
 * cannot run). `replaceWithConstant` swaps one tensor for a stored constant
 * and drops every node that is then unused (with `ifPresent`, a model
 * without that tensor comes back unchanged). Only the few protobuf fields
 * this needs are read; everything else is copied through byte for byte.
 */

type Field = { no: number; wire: number; start: number; end: number; body: [number, number] | null };

function readVarint(b: Uint8Array, at: number): [number, number] {
  let v = 0;
  let mul = 1;
  for (;;) {
    const x = b[at++]!;
    v += (x & 0x7f) * mul;
    if (x < 0x80) return [v, at];
    mul *= 128;
  }
}

/** The fields of one message, with where each one sits. */
function fields(b: Uint8Array, from = 0, to = b.length): Field[] {
  const out: Field[] = [];
  let at = from;
  while (at < to) {
    const start = at;
    const [key, a1] = readVarint(b, at);
    at = a1;
    const no = Math.floor(key / 8);
    const wire = key & 7;
    let body: [number, number] | null = null;
    if (wire === 0) at = readVarint(b, at)[1];
    else if (wire === 1) at += 8;
    else if (wire === 5) at += 4;
    else if (wire === 2) {
      const [len, a2] = readVarint(b, at);
      body = [a2, a2 + len];
      at = a2 + len;
    } else throw new Error(`unsupported protobuf wire type ${wire}`);
    out.push({ no, wire, start, end: at, body });
  }
  return out;
}

const text = new TextDecoder();
const enc = new TextEncoder();
const str = (b: Uint8Array, f: Field) => text.decode(b.subarray(f.body![0], f.body![1]));

function varint(v: number): number[] {
  const out: number[] = [];
  while (v >= 0x80) {
    out.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}

function lenField(no: number, body: Uint8Array): Uint8Array {
  const head = [...varint(no * 8 + 2), ...varint(body.length)];
  const out = new Uint8Array(head.length + body.length);
  out.set(head);
  out.set(body, head.length);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** A float32 TensorProto named `name`. */
function floatTensor(name: string, dims: readonly number[], data: Float32Array): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const d of dims) parts.push(Uint8Array.from([...varint(1 * 8 + 0), ...varint(d)]));
  parts.push(Uint8Array.from([...varint(2 * 8 + 0), ...varint(1)])); // data_type FLOAT
  parts.push(lenField(8, enc.encode(name)));
  parts.push(lenField(9, new Uint8Array(data.buffer, data.byteOffset, data.byteLength)));
  return concat(parts);
}

const GRAPH = 7;
const G_NODE = 1;
const G_INIT = 5;
const G_OUTPUT = 12;
const G_VALUE_INFO = 13;
const N_INPUT = 1;
const N_OUTPUT = 2;
const N_NAME = 3;
const VI_NAME = 1;

interface NodeInfo {
  field: Field;
  inputs: string[];
  outputs: string[];
  name: string;
}

/**
 * `model` with tensor `tensor` replaced by a float32 constant and the nodes
 * that only fed it removed. Returns the new model and how many nodes went.
 */
export function replaceWithConstant(model: Uint8Array, tensor: string, dims: readonly number[], data: Float32Array, opts: { ifPresent?: boolean } = {}): { model: Uint8Array; removed: number } {
  const top = fields(model);
  const gf = top.find((f) => f.no === GRAPH && f.body);
  if (!gf) throw new Error("not an ONNX model (no graph)");
  const graph = fields(model, gf.body![0], gf.body![1]);
  const nodes: NodeInfo[] = graph
    .filter((f) => f.no === G_NODE)
    .map((f) => {
      const nf = fields(model, f.body![0], f.body![1]);
      return {
        field: f,
        inputs: nf.filter((x) => x.no === N_INPUT).map((x) => str(model, x)),
        outputs: nf.filter((x) => x.no === N_OUTPUT).map((x) => str(model, x)),
        name: str(model, nf.find((x) => x.no === N_NAME) ?? { no: 0, wire: 2, start: 0, end: 0, body: [0, 0] }),
      };
    });
  if (!nodes.some((n) => n.outputs.includes(tensor))) {
    if (opts.ifPresent) return { model, removed: 0 };
    throw new Error(`no node makes ${tensor}`);
  }
  const graphOutputs = new Set(
    graph
      .filter((f) => f.no === G_OUTPUT)
      .map((f) => {
        const vf = fields(model, f.body![0], f.body![1]).find((x) => x.no === VI_NAME);
        return vf ? str(model, vf) : "";
      }),
  );
  // The producer of `tensor` goes; then any node none of whose outputs is used.
  const gone = new Set<NodeInfo>(nodes.filter((n) => n.outputs.includes(tensor)));
  for (let changed = true; changed; ) {
    changed = false;
    const used = new Set<string>(graphOutputs);
    for (const n of nodes) if (!gone.has(n)) for (const i of n.inputs) used.add(i);
    for (const n of nodes) {
      if (gone.has(n)) continue;
      if (n.outputs.every((o) => o === "" || !used.has(o))) {
        gone.add(n);
        changed = true;
      }
    }
  }
  const dropped = new Set<string>();
  for (const n of gone) for (const o of n.outputs) dropped.add(o);
  dropped.delete(tensor);
  const usedAfter = new Set<string>(graphOutputs);
  for (const n of nodes) if (!gone.has(n)) for (const i of n.inputs) usedAfter.add(i);
  const goneFields = new Set([...gone].map((n) => n.field));
  const kept: Uint8Array[] = [];
  for (const f of graph) {
    if (goneFields.has(f)) continue;
    if (f.no === G_VALUE_INFO) {
      const vf = fields(model, f.body![0], f.body![1]).find((x) => x.no === VI_NAME);
      const name = vf ? str(model, vf) : "";
      if (name === tensor || dropped.has(name)) continue;
    }
    if (f.no === G_INIT) {
      // Initializers only the removed nodes read are dropped too.
      const tf = fields(model, f.body![0], f.body![1]).find((x) => x.no === 8);
      const name = tf ? str(model, tf) : "";
      if (name && !usedAfter.has(name)) continue;
    }
    kept.push(model.subarray(f.start, f.end));
  }
  kept.push(lenField(G_INIT, floatTensor(tensor, dims, data)));
  const newGraph = lenField(GRAPH, concat(kept));
  const out: Uint8Array[] = [];
  for (const f of top) out.push(f === gf ? newGraph : model.subarray(f.start, f.end));
  return { model: concat(out), removed: gone.size };
}
