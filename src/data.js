// 모델 데이터 한 번만 불러온다
const base = import.meta.env.BASE_URL;
let p = null;
export function load() {
  if (!p) {
    const json = (f) => fetch(`${base}models/${f}`).then((r) => r.json());
    // 아티팩트(claude.ai)에서는 .bin 을 올릴 수 없어 base64 를 담은 .bin.json 으로 바꿔 올린다 (VITE_B64=1 빌드)
    const raw = import.meta.env.VITE_B64
      ? (f) => json(`${f}.json`).then(({ b64 }) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; })
      : (f) => fetch(`${base}models/${f}`).then((r) => r.arrayBuffer());
    const bin = (f) => raw(f).then((b) => new Float32Array(b));
    p = Promise.all([bin('print.bin'), json('pieces.json'), json('slip.json'), json('mould.json'), bin('lines.bin'), raw('mesh.bin'), json('mesh.json'), bin('seams.bin'), json('keys.json')])
      .then(([print, pieces, slip, mould, lines, mesh, meshMeta, seams, keys]) => ({ print, pieces, slip, mould, lines, mesh, meshMeta, seams, keys }));
  }
  return p;
}
