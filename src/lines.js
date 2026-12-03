// 파츠 선 그리기 (모든 3D 단계 공용)
//   - 모서리선: lines.bin (원본 해상도에서 꺾인 곳만, 미리 정리됨)
//   - 실루엣선: 곡면(머리 소용돌이, 몸통 곡면)의 윤곽. 꼭짓점 법선과 시선이 직각이 되는 곳을 면 안에서 이어
//     매끈한 등고선처럼 그린다 (update(camera) 를 매 프레임 불러야 함)
//   - 가림: 줄인 메시를 깊이만 그려서, 보이는 선은 흰색 / 가려진 선은 아주 흐리게
// 선은 불투명으로 그린다 (겹치는 곳이 밝은 점으로 뭉치지 않게).
import * as THREE from 'three';

const VS = `
attribute vec3 n1; attribute vec3 n2;
uniform float uSil;
varying float vY; varying float vKeep;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vY = w.y;
  // 선을 카메라 쪽으로 0.35mm 당겨서 자기 면에 가려 끊기지 않게
  vec3 toCam = cameraPosition - w.xyz;
  w.xyz += normalize(toCam) * 0.00035;
  vKeep = 1.0;
  if (uSil > 0.5) {
    vec3 v = cameraPosition - w.xyz;
    mat3 m = mat3(modelMatrix);
    float a = dot(m * n1, v), b = dot(m * n2, v);
    vKeep = a * b <= 0.0 ? 1.0 : 0.0;
  }
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FS = `
uniform float uBright; uniform float uLevel; uniform float uAbove;
varying float vY; varying float vKeep;
void main() {
  if (vKeep < 0.999) discard;
  float b = vY > uLevel ? uAbove : uBright;
  if (b <= 0.0) discard;
  gl_FragColor = vec4(vec3(b), 1.0);
}`;
const DEPTH_VS = `varying float vY; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`;
const DEPTH_FS = `uniform float uLevel; varying float vY; void main() { if (vY > uLevel) discard; gl_FragColor = vec4(0.0); }`;

// 공유 값: 높이 위쪽(아직 안 쌓인 곳) 밝기 등. 단계에서 바꾼다.
export function lineUniforms() {
  return { uLevel: { value: 1e6 }, uAboveVis: { value: 0.16 }, uAboveHid: { value: 0.1 } };
}

// 데이터에서 파츠 하나의 선 묶음을 만든다. 반환: THREE.Group (그대로 장면에 넣고 matrix 로 옮긴다)
export function pieceLines(d, index, U = lineUniforms(), { visible = 1.0, hidden = 0.16 } = {}) {
  const grp = new THREE.Group();
  // 깊이용 메시 (풀어둔 배열은 파츠마다 한 번만 만들어 재사용)
  const { V, N, F } = decode(d, index);
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.BufferAttribute(V, 3));
  mg.setIndex(new THREE.BufferAttribute(F, 1));
  const depth = new THREE.Mesh(mg, new THREE.ShaderMaterial({
    vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, uniforms: { uLevel: U.uLevel },
    colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2,
  }));
  depth.renderOrder = 0;
  grp.add(depth);

  // 모서리선
  const L = d.lines, pos = [];
  for (let i = 0; i < L.length / 8; i++) {
    const o = i * 8; if (L[o + 7] !== index) continue;
    pos.push(L[o], L[o + 1], L[o + 2], L[o + 3], L[o + 4], L[o + 5]);
  }
  const cg = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const zero = new Float32Array(pos.length);
  cg.setAttribute('n1', new THREE.BufferAttribute(zero, 3)); cg.setAttribute('n2', new THREE.BufferAttribute(zero, 3));

  // 실루엣: 매 프레임 다시 계산하는 선
  const contour = makeContour(V, N, F);
  const sg = contour.geometry;

  const passes = [];
  for (const [geo, sil] of [[cg, 0], [sg, 1]]) {
    for (const hiddenPass of [false, true]) {
      const m = new THREE.ShaderMaterial({
        vertexShader: VS, fragmentShader: FS,
        uniforms: {
          uSil: { value: sil }, uLevel: U.uLevel,
          uBright: { value: hiddenPass ? hidden : visible },
          uAbove: hiddenPass ? U.uAboveHid : U.uAboveVis,
        },
        depthTest: true, depthWrite: false, depthFunc: hiddenPass ? THREE.GreaterDepth : THREE.LessEqualDepth,
      });
      const ls = new THREE.LineSegments(geo, m);
      ls.renderOrder = hiddenPass ? 1 : 2;
      ls.frustumCulled = false;
      grp.add(ls); passes.push(m);
    }
  }
  const inv = new THREE.Matrix4(), cam = new THREE.Vector3();
  grp.userData.update = (camera) => {
    grp.updateMatrixWorld();
    inv.copy(grp.matrixWorld).invert();
    cam.copy(camera.position).applyMatrix4(inv);
    contour.update(cam);
  };
  grp.userData.setBrightness = (vis, hid) => passes.forEach((m, i) => { m.uniforms.uBright.value = i % 2 ? hid : vis; });
  return grp;
}

// 매끈한 윤곽선: 꼭짓점마다 g = n·(눈 - p). 면의 세 꼭짓점에서 g 의 부호가 바뀌면 0 이 되는 두 점을 잇는다.
// 꺾인 모서리(30° 이상)는 데이터에서 꼭짓점이 나뉘어 있어서, 모서리선 옆에 가짜 윤곽이 생기지 않는다.
const cache = new Map();
export function decode(d, index) {
  if (cache.has(index)) return cache.get(index);
  const meta = d.meshMeta, p = meta.pieces[meta.order[index]];
  if (p.parts) { // 여러 파츠를 이어 붙인 메시 (가마용 한 덩어리)
    const list = p.parts.map((i) => decode(d, i));
    const nv = list.reduce((a, m) => a + m.V.length, 0), nf = list.reduce((a, m) => a + m.F.length, 0);
    const V = new Float32Array(nv), N = new Float32Array(nv), F = new Uint32Array(nf);
    let vo = 0, fo = 0;
    for (const m of list) {
      V.set(m.V, vo); N.set(m.N, vo);
      for (let i = 0; i < m.F.length; i++) F[fo + i] = m.F[i] + vo / 3;
      vo += m.V.length; fo += m.F.length;
    }
    const r = { V, N, F }; cache.set(index, r); return r;
  }
  const [nv, nf] = p.count;
  const q = new Uint16Array(d.mesh, p.v, nv * 3), nq = new Int8Array(d.mesh, p.n, nv * 3);
  const V = new Float32Array(nv * 3), N = new Float32Array(nv * 3);
  for (let i = 0; i < nv * 3; i++) {
    const k = i % 3;
    V[i] = p.min[k] + (q[i] / 65535) * (p.max[k] - p.min[k]);
    N[i] = nq[i] / 127;
  }
  const F = p.big ? new Uint32Array(d.mesh, p.f, nf * 3) : new Uint32Array(new Uint16Array(d.mesh, p.f, nf * 3));
  const r = { V, N, F }; cache.set(index, r); return r;
}

function makeContour(V, N, F) {
  const idx = (f, k) => F[f * 3 + k];
  const nv = V.length / 3, nf = F.length / 3;
  const g = new Float32Array(nv);
  const out = new Float32Array(nf * 6);
  const geometry = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(out, 3); attr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', attr);
  const zero = new Float32Array(nf * 6);
  geometry.setAttribute('n1', new THREE.BufferAttribute(zero, 3)); geometry.setAttribute('n2', new THREE.BufferAttribute(zero, 3));
  geometry.setDrawRange(0, 0);
  let lx = NaN, ly = NaN, lz = NaN;
  function update(c) {
    if (Math.abs(c.x - lx) + Math.abs(c.y - ly) + Math.abs(c.z - lz) < 1e-6) return;
    lx = c.x; ly = c.y; lz = c.z;
    for (let i = 0; i < nv; i++) {
      const o = i * 3;
      g[i] = N[o] * (c.x - V[o]) + N[o + 1] * (c.y - V[o + 1]) + N[o + 2] * (c.z - V[o + 2]);
    }
    let n = 0;
    const cut = (a, b) => { // a-b 모서리에서 g=0 인 점
      const t = g[a] / (g[a] - g[b]);
      out[n++] = V[a * 3] + (V[b * 3] - V[a * 3]) * t;
      out[n++] = V[a * 3 + 1] + (V[b * 3 + 1] - V[a * 3 + 1]) * t;
      out[n++] = V[a * 3 + 2] + (V[b * 3 + 2] - V[a * 3 + 2]) * t;
    };
    for (let f = 0; f < nf; f++) {
      const a = idx(f, 0), b = idx(f, 1), c2 = idx(f, 2);
      const sa = g[a] > 0, sb = g[b] > 0, sc = g[c2] > 0;
      if (sa === sb && sb === sc) continue;
      if (sa === sb) { cut(a, c2); cut(b, c2); }
      else if (sa === sc) { cut(a, b); cut(c2, b); }
      else { cut(b, a); cut(c2, a); }
    }
    geometry.setDrawRange(0, n / 3);
    attr.needsUpdate = true;
  }
  return { geometry, update };
}

export function matrixFrom(arr) { return new THREE.Matrix4().fromArray(arr); }
