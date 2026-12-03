// 01 모델링 (새 버전) — 2D 도면에서 3D 입체가 되어 가는 과정.
//   스케치: 측면·정면·평면 도면이 종이처럼 정면에서 가로로 흘러오며 그려진 뒤, 3D 공간의 세 벽면 자리로 옮겨 앉는다
//   단면:   평면도 자리(바닥)에서 가로 단면 조각들이 한 장씩 위로 올라와 높이대로 쌓인다
//   입체:   단면이 사라지며 면(가림 + 곡면 윤곽)이 나타나 한 덩어리 입체가 된다
//   분할:   출력할 9개 파츠로 벌어진다
import * as THREE from 'three';
import { getRenderer } from '../renderer.js';
import config from '../config.js';
import { section, row, meter, segments, holdButton } from '../ui.js';
import { load } from '../data.js';
import { pieceLines, lineUniforms, decode } from '../lines.js';

const NAMES = ['head_1', 'head_2', 'body', 'wing_r', 'wing_l', 'tail_u', 'tail_l', 'foot_f', 'foot_b'];
const SPLIT = {
  body: [0, 0, 0], foot_f: [0, -0.02, 0], foot_b: [0, -0.02, 0],
  head_2: [-0.03, 0.01, 0], head_1: [-0.035, 0.035, 0],
  tail_u: [0.035, 0.012, 0], tail_l: [0.035, -0.008, 0],
  wing_r: [0, 0.02, -0.035], wing_l: [0, 0.02, 0.035],
};
// 구간 (총 18.4초): 스케치 8.4초(종이가 흘러들며 한 장씩 3D 벽면으로 조립), 단면 5.2초, 입체 1.6초(도면이 사라지며 면이 나타남), 분할 3.2초
const BANDS = [0, 0.4565, 0.7391, 0.8261, 1];
const SLICES = 56;     // 단면 장수
const GAP = 0.03;      // 도면 벽이 모델에서 떨어진 거리 (m)
const DURATION = 18.4;   // 계속 누르고 있을 때 끝까지 걸리는 시간(초)

const SK_VS = `
attribute float ord; uniform float uShow; varying float vA;
void main() {
  vA = clamp((uShow * 1.1 - ord) / 0.1, 0.0, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SK_FS = `uniform float uGain; varying float vA; void main() { if (vA < 0.01) discard; gl_FragColor = vec4(vec3(vA * uGain), 1.0); }`;
// 단면: 위치의 y 는 실제 높이. 올라오기 전에는 바닥(uBase)에 납작하게 깔려 있다. 장마다 t 만큼 늦게 출발.
const IDENT = new THREE.Quaternion();
const ORDER = [4, 3, 5, 2, 1, 0]; // 조립 순서: 하단 → 뒷면 → 반대 측면 → 정면 → 측면 → 윗면
const heavy = (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2); // 묵직한 ease (quart)
const inOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const SL_VS = `
attribute float t; uniform float uRise; uniform float uBase; varying float vA;
void main() {
  float r = clamp(uRise * 1.7 - t * 0.7, 0.0, 1.0);
  float e = r * r * (3.0 - 2.0 * r);
  vec3 p = position; p.y = mix(uBase, position.y, e);
  vA = smoothstep(0.0, 0.08, r);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const SL_FS = `uniform float uGain; varying float vA; void main() { if (vA < 0.01) discard; gl_FragColor = vec4(vec3(vA * uGain), 1.0); }`;

// 꼭짓점마다 g 가 주어질 때, 삼각형을 g=0 으로 자른 선분을 out 에 쌓는다 (매끈한 윤곽·단면 공용)
function cutFaces(V, F, g, out) {
  const cut = (a, b) => {
    const t = g[a] / (g[a] - g[b]);
    out.push(V[a * 3] + (V[b * 3] - V[a * 3]) * t, V[a * 3 + 1] + (V[b * 3 + 1] - V[a * 3 + 1]) * t, V[a * 3 + 2] + (V[b * 3 + 2] - V[a * 3 + 2]) * t);
  };
  for (let f = 0; f < F.length; f += 3) {
    const a = F[f], b = F[f + 1], c = F[f + 2];
    const sa = g[a] > 0, sb = g[b] > 0, sc = g[c] > 0;
    if (sa === sb && sb === sc) continue;
    if (sa === sb) { cut(a, c); cut(b, c); }
    else if (sa === sc) { cut(a, b); cut(c, b); }
    else { cut(b, a); cut(c, a); }
  }
}

// 은선 제거: 도면 방향(바깥 → 모델)에서 직교로 깊이를 그려 두고, 선을 잘게 나눠 앞에 다른 면이 있는 조각은 버린다.
// 깊이는 RGBA8 두 채널(R 큰 자리, G 작은 자리)에 담아 읽는다.
const DEPTH_VS = 'varying float vT; uniform vec3 uN; uniform vec3 uC; uniform float uMin; uniform float uRange; void main() { vT = (dot(position - uC, uN) - uMin) / uRange; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const DEPTH_FS = 'varying float vT; void main() { float t = clamp(vT, 0.0, 1.0); float hi = floor(t * 255.0) / 255.0; gl_FragColor = vec4(hi, fract(t * 255.0), 0.0, 1.0); }';
function visibleLines(renderer, meshes, view, C, S, ha, hb, arr) {
  const flat = view.n.findIndex((x) => x !== 0);
  const W = 1024, H = Math.max(64, Math.round(W * hb / ha));
  const tMin = -S[flat] / 2 - 0.01, range = S[flat] + 0.02;
  const N = new THREE.Vector3(...view.n), Cc = new THREE.Vector3(...C);
  const mat = new THREE.ShaderMaterial({ vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, side: THREE.DoubleSide, uniforms: { uN: { value: N }, uC: { value: Cc }, uMin: { value: tMin }, uRange: { value: range } } });
  const scn = new THREE.Scene();
  for (const g of meshes) { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; scn.add(m); }
  const cam = new THREE.OrthographicCamera(-ha, ha, hb, -hb, 0.01, 3);
  cam.up.set(...view.u); cam.position.copy(Cc).addScaledVector(N, 1); cam.lookAt(Cc); cam.updateMatrixWorld();
  const rt = new THREE.WebGLRenderTarget(W, H);
  const prevC = new THREE.Color(), prevA = renderer.getClearAlpha(); renderer.getClearColor(prevC);
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scn, cam);
  const px = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
  renderer.setRenderTarget(null); renderer.setClearColor(prevC, prevA);
  rt.dispose(); mat.dispose();

  const r = view.r, u = view.u, n = view.n, EPS = 0.0016;
  // 한 점이 보이는가: 주변 3×3 화소 중 가장 먼 면보다 앞이거나 같으면 보인다 (가장자리에서 선이 깜빡이지 않게)
  const seen = (x, y, z) => {
    const dx = x - C[0], dy = y - C[1], dz = z - C[2];
    const pu = dx * r[0] + dy * r[1] + dz * r[2], pv = dx * u[0] + dy * u[1] + dz * u[2], pt = dx * n[0] + dy * n[1] + dz * n[2];
    const cx = Math.floor((pu + ha) / (2 * ha) * W), cy = Math.floor((pv + hb) / (2 * hb) * H);
    let far = Infinity, any = false;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const X = cx + i, Y = cy + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const o = (Y * W + X) * 4; if (px[o + 3] === 0) continue;
      const t = (px[o] / 255 + px[o + 1] / 65025) * range + tMin;
      any = true; if (t < far) far = t;
    }
    return !any || pt >= far - EPS;
  };
  const out = [];
  for (let i = 0; i < arr.length; i += 6) {
    const ax = arr[i], ay = arr[i + 1], az = arr[i + 2], bx = arr[i + 3], by = arr[i + 4], bz = arr[i + 5];
    const len = Math.hypot(bx - ax, by - ay, bz - az), m = Math.min(16, Math.max(1, Math.ceil(len / 0.005)));
    for (let j = 0; j < m; j++) {
      const t0 = j / m, t1 = (j + 1) / m, tm = (j + 0.5) / m;
      if (!seen(ax + (bx - ax) * tm, ay + (by - ay) * tm, az + (bz - az) * tm)) continue;
      out.push(ax + (bx - ax) * t0, ay + (by - ay) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1, az + (bz - az) * t1);
    }
  }
  return out;
}

export function mount(stageEl, body) {
  stageEl.classList.add('grab');
  const renderer = getRenderer();
  const ac = new AbortController();
  stageEl.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.005, 10);
  const world = new THREE.Group(); world.position.set(0, -0.1, 0); scene.add(world);

  // 패널
  const s1 = section(body);
  const segs = segments(s1, ['스케치', '단면', '입체', '분할']);
  const mt = meter(s1, '진행', '%');
  const s2 = section(body);
  const M = config.model;
  row(s2, '크기', 'mm').set(M.sizeMm.map((v) => v.toFixed(0)).join(' × '));
  row(s2, '삼각형').set(M.triangles.toLocaleString('ko-KR'));
  row(s2, '출력 파츠').set(`${M.pieces}`);
  const s3 = section(body);
  const hold = holdButton(s3, '만들기');
  hold.hint('누르고 있으면 도면이 입체가 돼요 · 드래그로 회전');

  const U = lineUniforms();
  const uGainSk = { value: 1 }, uGainSl = { value: 1 }, uRise = { value: 0 }, uBase = { value: 0 };
  const uShow = Array.from({ length: 6 }, () => ({ value: 0 }));
  let groups = null, sheets = null, slices = null, stripW = 1, stripH = 1, rowHs = 0.25, viewW = 0.5, viewH = 0.4;

  load().then((d) => {
    if (disposed) return;
    const meta = d.meshMeta;
    // 전체 경계
    const B = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
    for (const n of NAMES) { const p = meta.pieces[n]; for (let k = 0; k < 3; k++) { B.min[k] = Math.min(B.min[k], p.min[k]); B.max[k] = Math.max(B.max[k], p.max[k]); } }
    const S = B.max.map((v, k) => v - B.min[k]);
    uBase.value = B.min[1] - GAP; // 단면은 바닥 도면 자리에서 올라온다

    // 파츠별 메시를 풀어 윤곽선(세 방향)·단면을 한 번에 계산
    const dirs = [[0, 0, 1], [1, 0, 0], [0, 1, 0]]; // 측면(z 방향에서 봄), 정면(x), 평면(y)
    const sil = [[], [], []], slPos = [], slT = [];
    const levels = Array.from({ length: SLICES }, (_, i) => B.min[1] + 0.0008 + (S[1] - 0.0016) * (i / (SLICES - 1)));
    for (const n of NAMES) {
      const { V, N, F } = decode(d, meta.pieces[n].index);
      const nv = V.length / 3, g = new Float32Array(nv);
      dirs.forEach((e, k) => {
        for (let i = 0; i < nv; i++) g[i] = N[i * 3] * e[0] + N[i * 3 + 1] * e[1] + N[i * 3 + 2] * e[2];
        cutFaces(V, F, g, sil[k]);
      });
      levels.forEach((h, i) => {
        for (let v = 0; v < nv; v++) g[v] = V[v * 3 + 1] - h + 1e-7;
        const o = [];
        cutFaces(V, F, g, o);
        for (let j = 0; j < o.length; j += 3) { slPos.push(o[j], o[j + 1], o[j + 2]); slT.push(i / (SLICES - 1)); }
      });
    }

    // 도면 한 장 = 종이 한 장(그룹). 그룹 원점은 벽면 중심이라 위치·회전·크기를 바꿔 종이처럼 움직일 수 있다.
    //   n: 종이가 바깥(보는 사람) 쪽으로 향하는 방향 = 그 벽 쪽에서 모델을 본 도면. r: 종이의 오른쪽 / u: 종이의 위쪽
    //   벽에 놓일 때는 바깥을 향한다 (머리 쪽 벽 = 정면, 바닥 = 하단, 천장 = 윗면)
    const C = [(B.min[0] + B.max[0]) / 2, (B.min[1] + B.max[1]) / 2, (B.min[2] + B.max[2]) / 2];
    const views = [
      { n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] },    // 측면 (+z 쪽)
      { n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0] },   // 정면 (머리 쪽, -x)
      { n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1] },   // 윗면 (천장)
      { n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0] },  // 반대쪽 측면 (-z 쪽)
      { n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0] },   // 뒷면 (꼬리 쪽, +x)
      { n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1] },   // 하단 (바닥)
    ];
    const axisOf = (v) => v.findIndex((x) => x !== 0);
    const SIL_OF = { 2: 0, 0: 1, 1: 2 }; // 보는 축 → sil 배열 번호
    const L = d.lines, cr = [];
    for (let i = 0; i < L.length / 8; i++) { const o = i * 8; if (L[o + 7] > 8) continue; cr.push(L[o], L[o + 1], L[o + 2], L[o + 3], L[o + 4], L[o + 5]); }
    const PAD = GAP; // 종이가 박스 한 면을 모서리까지 꽉 채우도록 (인접한 종이끼리 모서리에서 딱 만난다)
    const meshGeos = NAMES.map((n) => {
      const { V, F } = decode(d, meta.pieces[n].index);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(V, 3)); g.setIndex(new THREE.BufferAttribute(F, 1)); return g;
    });
    sheets = views.map((vw, k) => {
      const flat = axisOf(vw.n), sgn = vw.n[flat], ia = axisOf(vw.r), ib = axisOf(vw.u), rs = vw.r[ia];
      const at = sgn < 0 ? B.min[flat] - GAP : B.max[flat] + GAP;
      const cen = [C[0], C[1], C[2]]; cen[flat] = at;
      const arr = visibleLines(renderer, meshGeos, vw, C, S, S[ia] / 2 + PAD, S[ib] / 2 + PAD, sil[SIL_OF[flat]].concat(cr));
      const P = new Float32Array(arr.length), O = new Float32Array(arr.length / 3);
      for (let i = 0; i < arr.length; i += 3) {
        P[i] = arr[i]; P[i + 1] = arr[i + 1]; P[i + 2] = arr[i + 2]; P[i + flat] = at;
        const t = (arr[i + ia] - B.min[ia]) / S[ia];
        O[i / 3] = rs > 0 ? t : 1 - t; // 종이의 왼쪽에서 오른쪽으로 그려진다
        P[i] -= cen[0]; P[i + 1] -= cen[1]; P[i + 2] -= cen[2];
      }
      // 선분(두 점)의 ord 를 같게 맞춰 끝점이 따로 사라지지 않게
      for (let i = 0; i + 1 < O.length; i += 2) O[i] = O[i + 1] = Math.min(O[i], O[i + 1]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
      geo.setAttribute('ord', new THREE.BufferAttribute(O, 1));
      const ls = new THREE.LineSegments(geo, new THREE.ShaderMaterial({ vertexShader: SK_VS, fragmentShader: SK_FS, uniforms: { uShow: uShow[k], uGain: uGainSk } }));
      ls.frustumCulled = false;
      // 종이 테두리 + 촘촘한 모눈 (모눈 간격은 약 20mm, 종이 크기에 맞춰 칸 수를 정수로)
      const ha = S[ia] / 2 + PAD, hb = S[ib] / 2 + PAD, fp = [], gp = [];
      const pt = (u, v) => { const q = [0, 0, 0]; q[ia] = u; q[ib] = v; return q; };
      for (const [p1, p2] of [[pt(-ha, -hb), pt(ha, -hb)], [pt(ha, -hb), pt(ha, hb)], [pt(ha, hb), pt(-ha, hb)], [pt(-ha, hb), pt(-ha, -hb)]]) fp.push(...p1, ...p2);
      const nu = Math.max(2, Math.round(2 * ha / 0.02)), nv = Math.max(2, Math.round(2 * hb / 0.02));
      for (let i = 1; i < nu; i++) { const u = -ha + (2 * ha * i) / nu; gp.push(...pt(u, -hb), ...pt(u, hb)); }
      for (let j = 1; j < nv; j++) { const v = -hb + (2 * hb * j) / nv; gp.push(...pt(-ha, v), ...pt(ha, v)); }
      const mk = (arr, op) => {
        const m = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 });
        const l = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)), m);
        l.frustumCulled = false; return { m, l };
      };
      const fr = mk(fp), gr = mk(gp), fm = fr.m, gm = gr.m, fl = fr.l, gl = gr.l;
      const grp = new THREE.Group(); grp.add(gl, fl, ls); grp.visible = false; world.add(grp);
      // 종이가 정면을 보는 자세 (벽 법선 → +z), 벽 위치, 가로 폭
      const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(...vw.r), new THREE.Vector3(...vw.u), new THREE.Vector3(...vw.n));
      const flatQ = new THREE.Quaternion().setFromRotationMatrix(basis).invert(); // 보는 면이 +z 를 향하게 눕힌다
      // 벽 자리까지 90° 를 넘게 돌려야 하는 종이(반대쪽 측면, 180°)는 처음부터 뒤집힌 채(종이 뒷면이 보이는 채) 흘러나온다.
      // 그래서 모든 종이가 별도의 뒤집기 없이 한 번에 접혀 올라가 조립된다.
      const qStart = flatQ.angleTo(IDENT) > Math.PI / 2 + 0.01 ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI).multiply(flatQ) : flatQ.clone();
      return { grp, fm, gm, flatQ, qStart,out: new THREE.Vector3(...vw.n), cen: new THREE.Vector3(...cen), w: 2 * ha, h: 2 * hb };
    });
    // 종이 배치: 한 줄 6장. 필름처럼 오른쪽→왼쪽으로 흘러온다 (측면 · 정면 · 윗면 · 반대 측면 · 뒷면 · 하단)
    const GAP2 = 0.04, rowH = Math.max(...sheets.map((q) => q.h));
    stripW = sheets.reduce((t, q) => t + q.w, 0) + GAP2 * (sheets.length - 1); stripH = rowH; rowHs = rowH;
    let x0 = -stripW / 2;
    sheets.forEach((q, k) => { q.rest = x0 + q.w / 2; x0 += q.w + GAP2; q.row = 1; q.col = k; q.y = 0; });

    // 단면
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(slPos, 3));
    sg.setAttribute('t', new THREE.Float32BufferAttribute(slT, 1));
    slices = new THREE.LineSegments(sg, new THREE.ShaderMaterial({ vertexShader: SL_VS, fragmentShader: SL_FS, uniforms: { uRise, uBase, uGain: uGainSl } }));
    slices.frustumCulled = false; slices.visible = false; world.add(slices);

    // 입체: 파츠별 선(가림 + 곡면 윤곽)
    groups = NAMES.map((n) => { const g = pieceLines(d, meta.pieces[n].index, U); g.visible = false; world.add(g); return g; });
    resize();
  });

  let yaw = 0.62, pitch = 0.34, vYaw = 0, idle = 0, dist = 1, drag = null, zoom = 1;
  const el = renderer.domElement;
  // 한 손가락(마우스): 회전 / 두 손가락: 확대·축소 / 마우스 휠: 확대·축소
  const ptrs = new Map(); let pinch = null;
  const gap = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const clampZ = (z) => Math.max(0.6, Math.min(3, z));
  el.addEventListener('pointerdown', (e) => {
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId); idle = 0;
    if (ptrs.size === 2) { drag = null; pinch = { d: gap(), z: zoom }; } else if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY };
  }, { signal: ac.signal });
  el.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size >= 2) { if (pinch) zoom = clampZ(pinch.z * gap() / pinch.d); idle = 0; return; }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY };
    vYaw = -dx * 0.005; yaw += vYaw; pitch = Math.max(-0.3, Math.min(1.2, pitch + dy * 0.004));
  }, { signal: ac.signal });
  const up = (e) => {
    ptrs.delete(e.pointerId); pinch = null;
    const r = [...ptrs.values()][0];
    drag = r ? { ...r } : null;   // 두 손가락 중 하나만 떼면 남은 손가락으로 이어서 회전 (튀지 않게 그 자리부터)
  };
  el.addEventListener('pointerup', up, { signal: ac.signal }); el.addEventListener('pointercancel', up, { signal: ac.signal });
  el.addEventListener('wheel', (e) => { e.preventDefault(); zoom = clampZ(zoom * Math.exp(-e.deltaY * 0.0015)); }, { signal: ac.signal, passive: false });

  const wide = () => innerWidth > 720;
  function resize() {
    const w = stageEl.clientWidth, h = stageEl.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, wide() ? 170 : 0, 0, w, h);
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = tanV * camera.aspect * (wide() ? (w - 340) / w : 1);
    dist = Math.max(0.46 / (2 * tanV), 0.62 / (2 * tanH));
    viewW = 2 * dist * tanH; viewH = 2 * dist * tanV;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  hold.onSkip(() => { p = 1; });   // 엔터 두 번: 끝으로
  let p = 0, last = performance.now(), raf, disposed = false;
  const band = (i) => THREE.MathUtils.clamp((p - BANDS[i]) / (BANDS[i + 1] - BANDS[i]), 0, 1);
  const ease = (x) => 1 - (1 - x) ** 3;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now; idle += dt;
    if (!drag) { vYaw *= 0.92; yaw += vYaw + (idle > 2.5 && p > BANDS[1] ? dt * 0.12 : 0); }
    // 종이가 흐르는 동안은 카메라가 정면. 종이가 3D 자리로 옮겨 앉는 동안 원래 시점으로 돌아온다
    const e = inOut(THREE.MathUtils.clamp((band(0) - 0.3) / 0.65, 0, 1));
    const wy = Math.atan2(Math.sin(yaw), Math.cos(yaw)) * e, wp = pitch * e;
    const dz = dist / zoom;
    camera.position.set(Math.sin(wy) * Math.cos(wp) * dz, Math.sin(wp) * dz, Math.cos(wy) * Math.cos(wp) * dz);
    camera.lookAt(0, 0, 0);

    if (hold.pressed() && p >= 1) p = 0;
    if (hold.down) p = Math.min(1, p + hold.dt(dt) / DURATION);
    if (groups) {
      const bK = band(0), bC = band(1), bF = band(2), bS = band(3);
      // 스케치: 큰 종이가 한 줄로 오른쪽에서 왼쪽으로 일정하게 흘러든다. 화면 가운데를 지나는 순서대로 한 장씩 줄에서 빠져
      // 박스 자리로 접혀 들어간다 (하단 → … 순서는 ORDER 가 아니라 지나가는 순서). 크기는 처음부터 끝까지 거의 같다.
      const sc = THREE.MathUtils.clamp(0.66 * viewH / rowHs, 0.8, 1.6);
      const xs0 = viewW / 2 + stripW * sc / 2, xsC = -sheets[5].rest * sc, Q_END = 0.7, DUR = 0.34;
      const xs = xs0 + (xsC - xs0) * (bK / Q_END);           // 줄 전체의 가로 위치 (계속 왼쪽으로 흐름)
      sheets.forEach((s, k) => {
        const tk = Q_END * (xs0 + s.rest * sc) / (xs0 - xsC);                       // 이 종이가 화면 가운데에 오는 때
        const enter = tk - (viewW / 2 + s.w * sc / 2) / ((xs0 - xsC) / Q_END);
        uShow[k].value = bK >= 1 ? 1 : THREE.MathUtils.clamp((bK - enter) / Math.max(0.01, (tk - enter) * 0.95), 0, 1);
        s.grp.visible = bK > 0 && bF < 1;
        const flat = new THREE.Vector3(s.rest * sc + xs, 0.1, 0);
        // 무겁게: 먼저 자리 앞까지 이동하고, 그 자리에서 천천히 접힌다 (이동과 회전을 겹치지 않게). 떠올랐다 내려앉는 호는 없음.
        // 모든 종이가 같은 방식(이동 → 접혀 올라감)으로 조립된다. 180° 가 필요한 종이는 이미 뒤집혀서 나오므로(qStart) 따로 넘기지 않는다.
        const g = THREE.MathUtils.clamp((bK - (tk - 0.06)) / DUR, 0, 1);
        const pm = heavy(THREE.MathUtils.clamp(g / 0.7, 0, 1));
        const pr = heavy(THREE.MathUtils.clamp((g - 0.4) / 0.6, 0, 1));
        s.grp.position.lerpVectors(flat, s.cen, pm);
        s.grp.quaternion.copy(s.qStart).slerp(IDENT, pr);
        s.grp.scale.setScalar(sc + (1 - sc) * pm);
        s.fm.opacity = 0.5 * (1 - 0.6 * bC) * (1 - bF);
        s.gm.opacity = 0.13 * (1 - 0.6 * bC) * (1 - bF);
      });
      uGainSk.value = (1 - 0.72 * bC) * (1 - bF);
      // 단면: 바닥에서 한 장씩 올라와 쌓인 뒤, 면이 생기면 사라진다
      uRise.value = ease(bC);
      uGainSl.value = 1 - bF;
      slices.visible = bC > 0 && bF < 1;
      // 입체
      groups.forEach((g, i) => {
        g.visible = bF > 0;
        g.userData.setBrightness(bF, 0.14 * bF);
        g.position.set(...SPLIT[NAMES[i]]).multiplyScalar(ease(bS));
        if (g.visible) g.userData.update(camera);
      });
      const idx = p >= 1 ? 4 : bS > 0 ? 3 : bF > 0 ? 2 : bC > 0 ? 1 : 0;
      segs.set(idx);
      mt.set(p, `${Math.round(p * 100)}`);
      hold.progress(p);
      hold.label(p >= 1 ? '다시' : '만들기');
    }
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  mount.cleanup = () => {
    disposed = true; ac.abort(); cancelAnimationFrame(raf); removeEventListener('resize', resize); hold.dispose();
    scene.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  };
}
export function unmount() { mount.cleanup?.(); }
