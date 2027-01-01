// Laedt Dateien aus data/ in Node und im Browser gleich.
const NODE = typeof process !== 'undefined' && !!process.versions?.node;
export async function asset(name) {
  const url = new URL(`../../data/${name}`, import.meta.url);
  if (NODE) { const b = await (await import('node:fs/promises')).readFile(url); return new Uint8Array(b).buffer; }
  const r = await fetch(url); if (!r.ok) throw new Error(`${name} fehlt (${r.status})`); return r.arrayBuffer();
}
export const assetJson = async (name) => JSON.parse(new TextDecoder().decode(await asset(name)));
export const cores = async () => (NODE ? (await import('node:os')).availableParallelism() : navigator.hardwareConcurrency ?? 4);
/** Worker mit derselben Bedienung in Node und Browser: { post, on, stop } */
export async function startWorker(url) {
  const W = NODE ? (await import('node:worker_threads')).Worker : Worker; const w = new W(url, { type: 'module' });
  return { post: (m) => w.postMessage(m), stop: () => w.terminate(), on: (f, err) => { if (NODE) { w.unref(); w.on('message', f); w.on('error', err); } else { w.onmessage = (e) => f(e.data); w.onerror = (e) => err(new Error(e.message ?? 'Worker')); } } };
}
export async function serveWorker(f) {
  if (NODE) { const { parentPort } = await import('node:worker_threads'); parentPort.on('message', (m) => f(m, (x) => parentPort.postMessage(x))); } else self.onmessage = (e) => f(e.data, (x) => self.postMessage(x));
}
