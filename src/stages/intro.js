// 00 인트로 — PARADOX of LOVE
//   키비주얼: 매실이 두 마리(하나는 좌우 반전)를 마주 보게 겹치면 머리 곡선이 하트가 된다 (Figma 26쪽 Frame 5).
//   누르고 있는 동안
//     ① 한 마리가 아래에서 위로 그려지고, 마지막에 날개 직선이 빠르게 튀어나온다 → PARADOX
//     ② 같은 자리에서 거울상이 그려지고, 둘이 같이 돌며 양쪽으로 갈라져 마주 본다 → of
//     ③ 머리가 맞물려 하트가 되면 가려진 선이 가라앉는다 → LOVE
//   중간에 손을 떼면 천천히 처음으로 돌아간다. 끝까지 가면 그대로 멈춘다.
//   배경 격자는 사진 대신 2D 캔버스로 직접 그린다.
import * as THREE from 'three';
import '../intro.css';
import { getRenderer } from '../renderer.js';
import { section, holdButton } from '../ui.js';
import { load } from '../data.js';
import { pieceLines, lineUniforms } from '../lines.js';
import GLYPH_DATA from '../introGlyphs.js';

const WHOLE = 9;
const DURATION = 7.5;     // 계속 누르고 있을 때 끝까지 걸리는 시간(초)
const P1 = 0.4, P2 = 0.78; // ① 한 마리 / ② 마주 보기 / ③ 하트 구간 경계
// 하트 구도: 각 마리를 세로축으로 30° 돌리고, 가운데에서 DX 만큼 떨어뜨린 뒤 하나를 좌우 반전
const RY = THREE.MathUtils.degToRad(30), DX = 0.07;
// 화면 질감 값 (작가가 슬라이더로 고른 값, 2026-12-02)
//   block: 픽셀 블록 크기(px) · rough: 깨짐 정도 · gain: 선 밝기 · hidden: 뒷선 밝기 · dither: 뒷선 점 밀도 · grid: 격자 밝기
const LOOKS = {
  bitmap: { block: 1, rough: 0, gain: 0.88, hidden: 0.22, dither: 0.75, grid: 0.66 },   // 비트맵 픽셀 선 + 거친 격자
  clean: { line: 1.5, gain: 1.4, hidden: 0.2, grid: 0.35, gridLine: 1, text: 2, guide: 0.29 },  // 깔끔한 선 + 곧은 격자 + 레터링 글자 (작가가 고른 값, 2026-12-03)
};
// 어떤 버전을 쓸지: 기본은 STYLE, 주소에 ?look=clean 또는 ?look=bitmap 을 붙이면 그 버전으로 본다
const STYLE = 'clean';
const LOOK_NAME = new URLSearchParams(location.search).get('look') in LOOKS ? new URLSearchParams(location.search).get('look') : STYLE;
const LOOK = LOOKS[LOOK_NAME], CLEAN = LOOK_NAME === 'clean';
const TOP = 0.209;        // 모델 높이 (m)
const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const seg = (p, a, b) => clamp01((p - a) / (b - a));
const lerp = (a, b, t) => a + (b - a) * t;
// 확인용: 주소에 ?p=0.5 를 붙이면 그 지점에서 멈춰 보여준다
const DEBUG_P = new URLSearchParams(location.search).has('p') ? +new URLSearchParams(location.search).get('p') : null;

// 새 선을 비트맵처럼 날카롭게: 장면을 한 번 텍스처에 그린 뒤 화면을 작은 정사각 블록(uB px)으로 나눠
//   ① 블록 안에 선이 걸치면 블록 전체를 켠다 → 선이 계단진 픽셀 선으로 굵어진다
//   ② 진한 선은 꽉 찬 흰 블록(가끔 깨진 블록), 흐린 뒷선은 4×4 바이어 디더 점무늬로만 찍는다
const POST_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// 깔끔 버전 후처리: 선을 각지게 두껍게만 한다 (주변 정사각형 안의 가장 밝은 값). uW = 반쪽 너비(기기 픽셀), 0 이면 그대로.
//   원형으로 퍼뜨리면 선 끝과 모서리가 둥글게 뭉개져서, 다른 단계의 가는 직선 선과 결이 달랐다 → 정사각형 커널로 모서리를 살린다
const CLEAN_FS = `
uniform sampler2D tMap; uniform vec2 uRes; uniform float uW, uGain;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float m = texture2D(tMap, uv).r;
  if (uW > 0.01) {
    for (int j = -4; j <= 4; j++) {
      for (int i = -4; i <= 4; i++) {
        vec2 o = clamp(vec2(float(i), float(j)), -vec2(uW), vec2(uW));   // 반쪽 너비 밖은 가장자리에 붙여 소수 너비도 처리
        m = max(m, texture2D(tMap, uv + o / uRes).r);
      }
    }
  }
  gl_FragColor = vec4(vec3(clamp(m * uGain, 0.0, 1.0)), 1.0);
}`;
const POST_FS = `
uniform sampler2D tMap; uniform vec2 uRes; uniform float uB, uGain, uRough, uDither;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
void main() {
  vec2 blk = floor(gl_FragCoord.xy / uB), base = blk * uB;
  float m = 0.0;
  for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++)
    m = max(m, texture2D(tMap, (base + uB * (vec2(float(i), float(j)) + 0.5) / 3.0) / uRes).r);
  float v;
  if (m > 0.55) v = 1.0 - step(1.0 - 0.08 * uRough, hash(blk)) * 0.7;          // 진한 선: 꽉 찬 블록, 8% 는 깨짐
  else v = step(bayer4(blk) + 0.02, m * uDither) * 0.8;                            // 흐린 선: 디더 점
  v *= step(0.04 * uRough, hash(blk + 3.17));                                  // 군데군데 빠진 블록
  v *= mix(1.0, 0.78 + 0.22 * hash(blk + 7.3), uRough);                       // 블록마다 밝기 차이
  gl_FragColor = vec4(vec3(clamp(v * uGain, 0.0, 1.0)), 1.0);
}`;

export function mount(stageEl, body) {
  const renderer = getRenderer();
  stageEl.appendChild(renderer.domElement);
  const grid = document.createElement('canvas'); grid.className = 'it-grid'; stageEl.appendChild(grid);
  const type = document.createElement('div'); type.className = 'it-type';
  type.innerHTML = '<span class="w1">PARADOX</span><span class="w2">of</span><span class="w3">LOVE</span>';
  stageEl.appendChild(type);
  const words = [...type.children];
  // 글자: 기호가 계속 바뀌다가 왼쪽부터 한 글자씩 제자리에 고정된다 (매트릭스식 해독). 진행도(p)에 묶여 있어 손을 떼면 되감긴다.
  const GLYPHS = '01#%&*+=/<>:;!?$@ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const REVEAL = CLEAN ? [[0.2, 0.42], [0.58, 0.8], [0.82, 1.0]] : [[0.26, 0.4], [0.64, 0.78], [0.88, 1.0]];   // PARADOX / of / LOVE 가 풀리는 진행 구간
  const chars = CLEAN ? [] : words.map((w) => {
    const txt = w.textContent; w.textContent = '';
    return [...txt].map((ch) => {
      const e = document.createElement('span'); e.className = 'ch';
      e.innerHTML = `<b>${ch}</b><s></s>`; w.appendChild(e);
      return { e, s: e.querySelector('s'), b: e.querySelector('b'), state: '' };
    });
  });
  let tick = 0;
  // 깔끔 버전: 제도사 레터링. ① 기준선·대문자(소문자) 높이선이 글자 왼쪽에서 화면 끝까지 그어지고
  //   ② 그 사이에서 글자가 외곽선으로 한 획씩 그려진 뒤 ③ 안이 채워진다. 보조선은 흐리게 남는다.
  const draft = [];
  if (CLEAN) {
    type.classList.add('clean');
    words.forEach((w, i) => {
      const key = w.textContent, G = GLYPH_DATA[key];
      const top = G.asc, hgt = G.asc + G.desc;                       // 줄 높이 1.3em = 1300 단위, 기준선은 위에서 990
      const lines = [0, key === 'of' ? -G.xh : -G.cap];               // 기준선, 대문자 높이(of 는 소문자 높이)
      w.textContent = '';
      w.insertAdjacentHTML('beforeend', `<svg class="lt" viewBox="0 ${-top} ${G.adv} ${hgt}" style="width:${G.adv / 1000}em;height:1.3em">${G.glyphs.map((d) => `<path d="${d}"/>`).join('')}</svg>`
        + lines.map((y) => `<i class="gd" style="top:${(top + y) / 1000}em"></i>`).join(''));
      const paths = [...w.querySelectorAll('path')], guides = [...w.querySelectorAll('.gd')];
      const lens = paths.map((pth) => { const L = pth.getTotalLength() + 2; pth.style.strokeDasharray = `${L} ${L}`; pth.style.strokeDashoffset = L; return L; });
      draft.push({ paths, lens, guides });
    });
  }
  function updateClean() {
    draft.forEach(({ paths, lens, guides }, i) => {
      const r = seg(p, REVEAL[i][0], REVEAL[i][1]), n = paths.length;
      const gx = ease(seg(r, 0, 0.3));
      guides.forEach((g) => { g.style.transform = `scaleX(${gx.toFixed(4)})`; g.style.opacity = lerp(Math.max(0.55, tune.guide), tune.guide, seg(r, 0.8, 1)).toFixed(3); });
      const fill = ease(seg(r, 0.72, 0.97));
      paths.forEach((pth, k) => {
        const a = 0.14 + (k / n) * 0.4, q = ease(seg(r, a, a + 0.36));
        pth.style.strokeDashoffset = (lens[k] * (1 - q)).toFixed(1);
        pth.style.fillOpacity = fill.toFixed(3);
      });
    });
  }
  function updateType(now) {
    if (CLEAN) return updateClean();
    const flip = now - tick > 55; if (flip) tick = now;     // 기호는 약 18번/초 바뀐다
    chars.forEach((list, i) => {
      const r = seg(p, REVEAL[i][0], REVEAL[i][1]), n = list.length;
      list.forEach((c, k) => {
        const start = (k / n) * 0.45, lock = 0.35 + ((k + 1) / n) * 0.65;   // 앞 글자부터 차례로 나타나고 고정
        const st = r >= lock ? 'lock' : r > start ? 'run' : '';
        if (st !== c.state) { c.e.className = `ch ${st}`; c.state = st; }
        if (st === 'run' && flip) c.s.textContent = GLYPHS[(Math.random() * GLYPHS.length) | 0];
      });
    });
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
  const rt = new THREE.WebGLRenderTarget(2, 2, { samples: 4 });
  const post = new THREE.ShaderMaterial({ vertexShader: POST_VS, fragmentShader: POST_FS, depthTest: false, depthWrite: false,
    uniforms: { tMap: { value: rt.texture }, uRes: { value: new THREE.Vector2(1, 1) }, uB: { value: 2 }, uGain: { value: 1 }, uRough: { value: 1 }, uDither: { value: 1.6 } } });
  const postScene = new THREE.Scene(), postCam = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post); quad.frustumCulled = false; postScene.add(quad);
  if (CLEAN) quad.material = new THREE.ShaderMaterial({ vertexShader: POST_VS, fragmentShader: CLEAN_FS, depthTest: false, depthWrite: false,
    uniforms: { tMap: { value: rt.texture }, uRes: { value: new THREE.Vector2(1, 1) }, uW: { value: 0 }, uGain: { value: 1 } } });
  const pc = quad.material;

  const s1 = section(body);
  const hold = holdButton(s1, '시작하기');

  const tune = { ...LOOK };
  if (!CLEAN) { post.uniforms.uRough.value = tune.rough; post.uniforms.uGain.value = tune.gain; post.uniforms.uDither.value = tune.dither; }
  grid.style.opacity = tune.grid;
  let applyTune = () => {};
  if (CLEAN) {
    applyTune = (redrawGrid = true) => {
      const pr = renderer.getPixelRatio();
      pc.uniforms.uW.value = Math.max(0, (tune.line - 1) / 2) * pr; pc.uniforms.uGain.value = tune.gain;
      grid.style.opacity = tune.grid; type.style.setProperty('--lw', tune.text);
      if (redrawGrid) drawGrid();
    };
  }

  // 두 마리: outer(좌우 반전) ⊃ piv(회전·간격) ⊃ lines(모델 중심을 원점으로)
  const birds = [];
  let ready = false;
  load().then((d) => {
    if (disposed) return;
    const pm = d.meshMeta.pieces[d.meshMeta.order[WHOLE]];
    const cx = (pm.min[0] + pm.max[0]) / 2, cz = (pm.min[2] + pm.max[2]) / 2;
    for (const s of [1, -1]) {
      const U = lineUniforms(); U.uAboveVis.value = 0; U.uAboveHid.value = 0;
      const lines = pieceLines(d, WHOLE, U, { visible: 1, hidden: tune.hidden });
      lines.position.set(-cx, -TOP / 2, -cz);
      const piv = new THREE.Group(), outer = new THREE.Group();
      piv.add(lines); outer.add(piv); outer.scale.x = s; scene.add(outer);
      birds.push({ lines, piv, outer, U });
    }
    ready = true; resize();
  });

  // ── 배경 격자 ─────────────────────────────
  let W = 1, H = 1;
  // 손으로 복사한 청사진처럼: 선을 짧은 토막으로 나눠 밝기·두께·위치를 조금씩 흔들고, 군데군데 끊고, 잡티를 뿌린다.
  // 같은 화면 크기면 같은 모양이 나오도록 고정된 난수를 쓴다.
  function drawGrid() {
    const dpr = Math.min(devicePixelRatio, 2);
    grid.width = Math.round(W * dpr); grid.height = Math.round(H * dpr);
    const g = grid.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const cell = Math.max(28, H / 12), fine = cell / 4;
    // 한 줄을 거칠게: 축 방향으로 6~30px 토막, 토막마다 밝기 흔들림·가끔 끊김, 줄 전체가 아주 살짝 기울고 떨림
    const rough = (horiz, at, len, alpha, width) => {
      if (CLEAN) { // 곧은 선
        g.strokeStyle = `rgba(255,255,255,${alpha})`; g.lineWidth = tune.gridLine; g.beginPath();
        const o = Math.round(at) + (Math.round(tune.gridLine) % 2 ? 0.5 : 0);
        if (horiz) { g.moveTo(0, o); g.lineTo(len, o); } else { g.moveTo(o, 0); g.lineTo(o, len); }
        g.stroke(); return;
      }
      const tilt = (rnd() - 0.5) * 1.2, drift = (rnd() - 0.5) * 0.8;
      let t = 0;
      while (t < len) {
        const l = 6 + rnd() * 24, e = Math.min(len, t + l);
        const r = rnd();
        if (r > 0.06) { // 6% 는 끊김
          const a = alpha * (0.45 + 0.75 * rnd()) * (r < 0.14 ? 0.35 : 1);
          const o0 = at + tilt * (t / len) + drift * Math.sin(t * 0.013) + (rnd() - 0.5) * 0.35;
          const o1 = at + tilt * (e / len) + drift * Math.sin(e * 0.013) + (rnd() - 0.5) * 0.35;
          g.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`; g.lineWidth = width * (0.75 + 0.5 * rnd());
          g.beginPath();
          if (horiz) { g.moveTo(t, o0); g.lineTo(e, o1); } else { g.moveTo(o0, t); g.lineTo(o1, e); }
          g.stroke();
        }
        t = e;
      }
    };
    const lines = (step, alpha, width, every = 1) => {
      for (let i = Math.ceil(-W / 2 / step); W / 2 + i * step <= W; i++) if (i % every === 0) rough(false, W / 2 + i * step, H, alpha, width);
      for (let i = Math.ceil(-H / 2 / step); H / 2 + i * step <= H; i++) if (i % every === 0) rough(true, H / 2 + i * step, W, alpha, width);
    };
    lines(fine, 0.07, 0.8);
    lines(cell, 0.2, 1);
    lines(cell, 0.32, 1.2, 4);
    // 양옆 테두리 실선 + 잔칸마다 눈금
    const inset = Math.max(10, W * 0.0131);
    rough(false, inset, H, 0.6, 1.2); rough(false, W - inset, H, 0.6, 1.2);
    g.lineWidth = 1;
    for (let i = Math.ceil(-H / 2 / fine); H / 2 + i * fine <= H; i++) {
      const y = Math.round(H / 2 + i * fine) + 0.5, len = i % 4 === 0 ? 8 : 4;
      g.strokeStyle = `rgba(255,255,255,${(0.3 + 0.3 * rnd()).toFixed(3)})`;
      g.beginPath(); g.moveTo(inset, y); g.lineTo(inset + len, y); g.moveTo(W - inset, y); g.lineTo(W - inset - len, y); g.stroke();
    }
    if (CLEAN) return;
    // 잡티: 작은 점과 짧은 긁힘
    const n = Math.round(W * H / 900);
    for (let i = 0; i < n; i++) {
      const x = rnd() * W, y = rnd() * H, a = 0.04 + rnd() * 0.12;
      g.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      if (rnd() < 0.85) g.fillRect(x, y, 0.6 + rnd() * 0.8, 0.6 + rnd() * 0.8);
      else { g.save(); g.translate(x, y); g.rotate(rnd() * Math.PI); g.fillRect(0, 0, 3 + rnd() * 8, 0.5); g.restore(); }
    }
  }

  function resize() {
    W = stageEl.clientWidth || innerWidth; H = stageEl.clientHeight || innerHeight;
    renderer.setSize(W, H, false);
    Object.assign(renderer.domElement.style, { width: '100%', height: '100%' });
    camera.aspect = W / H; camera.updateProjectionMatrix();
    const pr = renderer.getPixelRatio(), rw = Math.round(W * pr), rh = Math.round(H * pr);
    rt.setSize(rw, rh);
    post.uniforms.uRes.value.set(rw, rh); pc.uniforms.uRes.value.set(rw, rh);
    post.uniforms.uB.value = Math.max(1, Math.round(pr * (tune.block || 1)));   // 블록 크기 (화면 픽셀)
    // 글자 크기: Figma 높이 940 에 100px. 세로 화면에서는 폭 기준으로 줄인다
    type.style.fontSize = `${Math.min(H * 0.1064, W * 0.1)}px`;
    type.style.lineHeight = '1.3';
    grid.style.opacity = tune.grid; drawGrid(); applyTune(false);
  }
  addEventListener('resize', resize); resize();

  // ── 카메라 구도 ─────────────────────────────
  //   시작: 한 마리 옆모습 전체가 화면 가운데
  //   끝:   하트(머리 두 개)가 화면 가운데, 발이 아래쪽 7% 지점, 날개 끝은 위로 잘림 (Figma 구도)
  const tanH = Math.tan(THREE.MathUtils.degToRad(15));
  function frameFor(q) {
    const a = camera.aspect;
    // 보여야 하는 세로 범위(m)
    const v0 = Math.max(0.3, 0.46 / a), v1 = Math.max(0.235, 0.27 / a);
    const vh = lerp(v0, v1, q);
    // 가로 화면: 발(-TOP/2)이 아래쪽에 오고 날개 끝은 위로 잘리는 Figma 구도.
    // 세로 화면(모바일): 아래 시트를 뺀 무대 영역의 한가운데에 앵무새가 오게 (a 가 1.05 → 0.75 로 갈수록 가운데로)
    const k = clamp01((1.05 - a) / 0.3);
    const cy0 = 0, cy1 = lerp(-TOP / 2 + 0.36 * vh, 0, k);
    return { dist: vh / 2 / tanH, cy: lerp(cy0, cy1, q) };
  }

  hold.onSkip(() => { if (DEBUG_P == null && !done) p = 1; });   // 엔터 두 번: 끝으로
  let p = 0, done = false, t0 = performance.now(), last = t0, raf = 0, disposed = false;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (DEBUG_P != null) p = DEBUG_P;
    else if (!done) {
      if (hold.down) p += hold.dt(dt) / DURATION;   // 손을 떼면 그 자리에 멈춘다
      p = clamp01(p);
      if (p >= 1) { done = true; hold.enable(false); hold.label('완성'); }
    }
    hold.progress(p);

    if (ready) {
      const [A, B] = birds;
      // ① 한 마리: 아래에서 위로. 머리 높이(0.16m)까지는 천천히, 그 위(날개 끝)는 순식간에
      const q1 = seg(p, 0, P1);
      const lvl = q1 < 0.82 ? lerp(-0.002, 0.162, ease(q1 / 0.82)) : lerp(0.162, TOP + 0.01, ((q1 - 0.82) / 0.18) ** 2);
      A.U.uLevel.value = lvl - TOP / 2;   // 높이 기준을 세계 좌표(모델 가운데가 0)로
      // ② 마주 보기
      const q2 = ease(seg(p, P1, P2));
      A.piv.rotation.y = RY * q2; A.piv.position.x = DX * q2;
      // 거울상은 따로 날아오지 않고 첫 마리 자리에서 반사되어 생겨난다: 같은 자리에서 아래→위로 빠르게 그려진 뒤
      // 둘이 함께 돌며 양쪽으로 갈라져 마주 본다
      B.piv.rotation.y = RY * q2; B.piv.position.x = DX * q2;
      B.outer.visible = p > P1;
      const qb = seg(p, P1, P1 + 0.14);
      B.U.uLevel.value = lerp(-0.002, TOP + 0.01, ease(qb)) - TOP / 2;
      // ③ 하트: 가려진 선이 가라앉는다
      const q3 = ease(seg(p, P2, 1));
      for (const b of birds) b.lines.userData.setBrightness(1, lerp(tune.hidden, tune.hidden * 0.8, q3));

      const f = frameFor(ease(seg(p, P1 * 0.6, P2)));
      // 한 마리일 때는 그 마리가 가운데 오도록 시선을 살짝 옮긴다
      camera.position.set(0, f.cy, f.dist); camera.lookAt(0, f.cy, 0);
      for (const b of birds) if (b.outer.visible) b.lines.userData.update(camera);
    }
    updateType(now);
    renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null); renderer.render(postScene, postCam);
  }
  raf = requestAnimationFrame(frame);

  mount.cleanup = () => {
    disposed = true; cancelAnimationFrame(raf); rt.dispose(); post.dispose(); pc.dispose(); quad.geometry.dispose(); removeEventListener('resize', resize); hold.dispose();
  };
}
export function unmount() { mount.cleanup?.(); }
