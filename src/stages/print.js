// 02 출력 — 실제로 나눠 뽑은 9개 파츠. 누르고 있는 동안 층이 아래에서 위로 쌓인다. 드래그로 돌려볼 수 있다.
// 파츠의 자세와 예상 출력 시간은 tools/build_print.py 에서 정한다.
import * as THREE from 'three';
import { getRenderer } from '../renderer.js';
import config from '../config.js';
import { section, row, meter, dropdown, holdButton } from '../ui.js';
import { load } from '../data.js';
import { pieceLines, lineUniforms, matrixFrom } from '../lines.js';

// 층 선: 쌓인 층만, 지금 쌓는 층이 가장 밝게. 불투명 + 가림 적용
const LAYER_VS = `
attribute float piece;
varying float vY; varying float vPiece;
void main() { vY = position.y; vPiece = piece; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const LAYER_FS = `
uniform float uPiece; uniform float uLevel; uniform float uKind;
varying float vY; varying float vPiece;
void main() {
  if (abs(vPiece - uPiece) > 0.5) discard;
  float d = uLevel - vY;
  if (d < 0.0) discard;
  float b = uKind < 0.5 ? 0.32 : 0.16;
  b = mix(b, 1.0, smoothstep(0.0024, 0.0, d) * step(uKind, 0.5));
  gl_FragColor = vec4(vec3(b), 1.0);
}`;
const NZ = 0.7;           // 노즐 표시 배율 (작은 파츠 옆에서 너무 커 보이지 않게)
const NZ_TOP = 0.085 * NZ; // 노즐 높이 (카메라 구도용)
// 노즐(핫엔드): 끝이 원점, 위로 자란다. 검은 면 + 흰 모서리선이라 뒤의 선을 가리면서 선 그림 톤을 유지한다.
// 치수는 실제 핫엔드 크기를 따름: 팁 원뿔 → 육각 너트 → 히터 블록 → 히트 브레이크 → 방열 핀 6장 → 위 몸통 → 필라멘트
function makeNozzle() {
  const g = new THREE.Group();
  const black = new THREE.MeshBasicMaterial({ color: 0x000000, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const edge = new THREE.LineBasicMaterial({ color: 0xffffff });
  const add = (geo) => {
    const m = new THREE.Mesh(geo, black); m.renderOrder = 5;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), edge); e.renderOrder = 6;
    g.add(m, e);
  };
  const cyl = (rTop, rBot, h, y, seg = 28) => { const c = new THREE.CylinderGeometry(rTop, rBot, h, seg); c.translate(0, y + h / 2, 0); add(c); };
  cyl(0.0042, 0.0006, 0.0055, 0);                     // 팁 원뿔 (끝 지름 약 1mm)
  cyl(0.0050, 0.0050, 0.0035, 0.0055, 6);             // 육각 너트
  const hb = new THREE.BoxGeometry(0.018, 0.012, 0.016); hb.translate(0.0015, 0.0090 + 0.006, 0); add(hb); // 히터 블록
  cyl(0.0030, 0.0030, 0.0060, 0.0210);                // 히트 브레이크
  for (let i = 0; i < 6; i++) cyl(0.0110, 0.0110, 0.0012, 0.0270 + i * 0.0032); // 방열 핀
  cyl(0.0060, 0.0060, 0.0130, 0.0450);                // 위 몸통
  const fil = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0.058, 0, 0, 0.085, 0], 3)), edge);
  fil.renderOrder = 6; g.add(fil);
  return g;
}
const hm = (min) => `${Math.floor(min / 60)}:${String(Math.floor(min % 60)).padStart(2, '0')}`;

export function mount(stageEl, body) {
  stageEl.classList.add('grab');
  const renderer = getRenderer();
    const ac = new AbortController(); // 렌더러를 돌려 쓰니 이 단계에서 단 이벤트는 나갈 때 뗀다
  stageEl.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.005, 10);
  const U = lineUniforms();
  const uPiece = { value: 0 }, uLevel = U.uLevel;
  const mat = (kind) => new THREE.ShaderMaterial({
    vertexShader: LAYER_VS, fragmentShader: LAYER_FS, depthWrite: false,
    uniforms: { uPiece, uLevel, uKind: { value: kind } },
  });
  let pieceGroups = [], D = null;

  // 패널
  const s1 = section(body);
  const names = Object.keys(config.pieces);
  let cur = names[0];
  const pick = dropdown(s1, names.map((k) => ({ value: k, text: config.pieces[k] })), cur, (v) => { cur = v; select(); });
  const hMeter = meter(s1, '높이', 'mm');
  const s2 = section(body);
  const rProg = row(s2, '진행', '%');
  const rTime = row(s2, '출력 시간');
  const rTotal = row(s2, '9개 합계');
  const s3 = section(body);
  const hold = holdButton(s3, '쌓기');
  hold.hint('누르고 있으면 쌓여요 · 드래그로 회전');

  const nzPos = new THREE.Vector3(0, 0.03, 0), nzTarget = new THREE.Vector3();
  let meta = null, size = new THREE.Vector3(0.1, 0.1, 0.1), plate = null, nozzle = null, layers = null;
  const progress = Object.fromEntries(names.map((k) => [k, 0]));
  hold.onSkip(() => { progress[cur] = 1; });   // 엔터 두 번: 끝으로

  function select() {
    if (!meta) return;
    const m = meta.pieces[cur];
    uPiece.value = m.index;
    if (!pieceGroups[m.index]) {
      const g = pieceLines(D, m.index, U);
      g.matrixAutoUpdate = false; g.matrix.copy(matrixFrom(m.pose));
      scene.add(g); pieceGroups[m.index] = g;
    }
    pieceGroups.forEach((g, i) => { if (g) g.visible = i === m.index; });
    size.set(m.sizeMm[0] / 1000, m.sizeMm[1] / 1000, m.sizeMm[2] / 1000);
    plate.scale.set(size.x + 0.024, 1, size.z + 0.024);
    rTotal.set(`약 ${Math.round(Object.values(meta.pieces).reduce((a, p) => a + p.printMin, 0) / 60)}시간`);
    resize();
  }

  load().then((d) => {
    if (disposed) return;
    const { print, pieces } = d;
    meta = pieces;
    // 파츠 겉선은 고를 때 만든다 (조립 위치 데이터를 출력 자세 행렬로 판 위에 옮김)
    D = d;
    const pos = [[], []], pc = [[], []];
    layers = names.map(() => new Map());
    for (let i = 0; i < print.length / 8; i++) {
      const o = i * 8, t = print[o + 6], p = print[o + 7];
      pos[t].push(print[o], print[o + 1], print[o + 2], print[o + 3], print[o + 4], print[o + 5]);
      pc[t].push(p, p);
      if (t === 0) {
        const k = Math.round(print[o + 1] * 1e5), m = layers[p];
        if (!m.has(k)) m.set(k, []);
        m.get(k).push([print[o], print[o + 2], print[o + 3], print[o + 5]]);
      }
    }
    for (const m of layers) m.keysSorted = [...m.keys()].sort((a, b) => a - b);
    const add = (k) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos[k], 3));
      g.setAttribute('piece', new THREE.Float32BufferAttribute(pc[k], 1));
      const ls = new THREE.LineSegments(g, mat(k)); ls.renderOrder = 3; scene.add(ls);
    };
    add(0); add(1);
    // 출력 판: 사각 윤곽 + 눈금
    const pg = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0, 0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, -0.5, 0, -0.5];
    for (let k = 1; k < 10; k++) { const x = -0.5 + k / 10; pg.push(x, 0, -0.5, x, 0, -0.46, x, 0, 0.5, x, 0, 0.46); }
    plate = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pg, 3)),
      new THREE.LineBasicMaterial({ color: 0x5a5a5a }));
    scene.add(plate);
    // 노즐: 핫엔드 모양 (끝이 지금 쌓는 층 위치)
    nozzle = makeNozzle(); nozzle.scale.setScalar(NZ);
    scene.add(nozzle);
    select();
  });

  // 카메라: 드래그로 회전, 가만히 두면 천천히 돈다
  let yaw = -0.6, pitch = 0.32, vYaw = 0, idle = 0, dist = 0.5, drag = null;
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); idle = 0; }, { signal: ac.signal });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY };
    vYaw = dx * 0.006; yaw += vYaw; pitch = Math.max(0, Math.min(1.2, pitch + dy * 0.004));
  }, { signal: ac.signal });
  const up = () => { drag = null; };
  el.addEventListener('pointerup', up, { signal: ac.signal }); el.addEventListener('pointercancel', up, { signal: ac.signal });

  const wide = () => innerWidth > 720;
  function resize() {
    const w = stageEl.clientWidth, h = stageEl.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, wide() ? 170 : 0, 0, w, h);
    // 판 대각선과 높이가 돌려도 화면에 들어오는 거리
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = tanV * camera.aspect * (wide() ? (w - 340) / w : 1);
    const diag = Math.hypot(size.x + 0.024, size.z + 0.024);
    dist = Math.max((size.y + NZ_TOP * 0.8 + diag * 0.45) / (2 * tanV), diag / (2 * tanH)) * 1.2;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  let last = performance.now(), raf, t = 0, disposed = false;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt; idle += dt;
    if (!drag) { vYaw *= 0.92; yaw += vYaw + (idle > 2.5 ? dt * 0.12 : 0); }
    const cy = (size.y + NZ_TOP * 0.55) * 0.45;
    camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, cy + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(0, cy, 0);

    if (meta) {
      const m = meta.pieces[cur], H = m.heightMm / 1000;
      if (hold.pressed() && progress[cur] >= 1) progress[cur] = 0; // 다 쌓인 뒤 새로 누르면 처음부터
      if (hold.down) progress[cur] = Math.min(1, progress[cur] + hold.dt(dt) / config.print.holdSeconds);
      const p = progress[cur];
      uLevel.value = p > 0 ? p * H + 1e-5 : -1;
      if (p >= 1) uLevel.value = 1e6;
      // 노즐: 쌓는 동안은 지금 층의 윤곽을 따라 움직이고, 시작 전·끝난 뒤에는 위쪽에 떠 있다가 부드럽게 오르내린다
      const L = layers[m.index];
      let k = null;
      for (const key of L.keysSorted) { if (key / 1e5 <= p * H) k = key; else break; }
      if (p > 0 && p < 1 && k != null) {
        const list = L.get(k), f = (t * (hold.down ? 9 : 1.5)) % list.length, s = list[Math.floor(f)], u = f % 1;
        nzTarget.set(s[0] + (s[2] - s[0]) * u, k / 1e5, s[1] + (s[3] - s[1]) * u);
        nzPos.lerp(nzTarget, 1 - Math.exp(-dt * 30)); // 층이 바뀔 때 튀지 않게 아주 빠르게 따라간다
      } else {
        nzTarget.set(0, p >= 1 ? H + 0.03 : 0.025, 0);
        nzPos.lerp(nzTarget, 1 - Math.exp(-dt * 4));
      }
      nozzle.position.copy(nzPos);
      hMeter.set(p, (p * m.heightMm).toFixed(1));
      hMeter.el.querySelector('.u').textContent = `/ ${m.heightMm.toFixed(1)} mm`;
      rProg.set((p * 100).toFixed(0));
      rTime.set(`${hm(p * m.printMin)} / 약 ${hm(m.printMin)}`);
      hold.progress(p);
      hold.label(p >= 1 ? '다시 쌓기' : '쌓기');
    }
    pieceGroups.forEach((g) => { if (g && g.visible) g.userData.update(camera); });
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  mount.cleanup = () => {
    disposed = true; ac.abort(); cancelAnimationFrame(raf); removeEventListener('resize', resize);
    hold.dispose(); scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  };
}
export function unmount() { mount.cleanup?.(); }
