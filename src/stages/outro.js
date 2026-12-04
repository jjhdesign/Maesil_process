// 09 전시 (아웃트로) — 재벌·사포질을 마친 작품을 좌대 위에 올려 전시한다.
//   ① 버튼을 한 번 누르면(홀드 아님) 좌대가 위에서부터 그려지고, 카메라가 물러나며, 떠 있던 작품이 좌대 위로 내려앉는다.
//   ② 끝나면 좌대 앞면에 캡션(제목·재료·크기)이 나타난다. 캡션을 누르면 판이 늘어나며 카메라가 다가가고, 작가의 글이 한 문단씩 쓰인다.
//   ③ 펼친 판은 좌우로 넘긴다: [작품 설명] → [이 웹사이트의 기획 의도] → [작가 포트폴리오 링크]. (끌기 / ← → / 아래 점·화살표)
//   ④ 판 밖을 누르거나 ESC / '돌아가기' 로 원래 구도로 돌아온다. 돌아온 뒤 버튼은 '처음으로'.
//   끌기 = 돌려보기, 휠 = 좌대 전체 ↔ 작품 가까이.
//   크기: 좌대 가로·세로 350 × 높이 1200 mm (작가 지정), 작품은 재벌 뒤 크기(config.shrinkPct 가운데 값).
//   캡션 글자는 캔버스에 그려 판에 붙인다(Pretendard). 좁은 화면(글자가 너무 작아짐)에서는 같은 글을 화면 위에 HTML 로 덮어 보여준다(옆으로 밀어 넘김).
import * as THREE from 'three';
import '../outro.css';
import { getRenderer } from '../renderer.js';
import config from '../config.js';
import { section, row, meter, holdButton } from '../ui.js';
import { load } from '../data.js';
import { pieceLines, lineUniforms } from '../lines.js';
import { createWalkers } from '../walkers.js';

const WHOLE = 9;
const DURATION = 5;       // 버튼을 한 번 누르면 끝까지 자동으로 진행되는 시간(초)
const P_DROP = 0.4;       // 작품이 내려앉기 시작하는 지점
const P_CAM = 0.62;       // 카메라가 다 물러나고 작품이 좌대에 닿는 지점
const LIFT = 0.16;        // 처음에 좌대 위로 떠 있는 높이 (m)
const READ_IN = 5, READ_OUT = 1.6;   // 캡션을 읽는 연출이 열리고 닫히는 데 걸리는 시간(초)

// 캡션: 제목·재료·크기만 (작가 지정). 크기는 출력 크기에 재벌 수축을 곱한 값
const MATERIAL = '마일드소지';
// 페이지 1 — 작품 설명 (작가가 2026-12-03 에 다듬은 확정본. INTENT.md 와 같은 글. 제목 'Paradox of Love' 는 캡션 맨 위에 따로)
const BODY = [
  '<Paradox of Love>는 반려 앵무새 매실이를 형상화한 작업이다.',
  '매실이는 기분이 좋을 때 곁에서 깃털을 고르지만, 그 부리는 때로 손에 작은 상처를 남긴다. 사랑과 공격성은 함께 있기 어려운 두 단어이나, 이 둘은 하나의 존재 안에 동시에 놓여 있다. 작업은 이 모순에서 출발했다.',
  '귀여운 모습만이 아니라 공격성 또한 매실이의 일부이며, 그 모든 면을 받아들일 때 사랑이 완성된다고 보았다. 이 역설을 작업의 이름으로 삼았다.',
  '형상에도 같은 대립을 담았다. 깃털을 고르는 편안한 자세와 둥글게 말린 발가락은 기분 좋은 상태를, 벌어진 부리와 펼쳐진 날개는 위협을 나타낸다. 편안함과 공격성이 한 형상 안에 함께 있다.',
  '이를 아르데코 양식으로 풀어냈다. 곡선과 직선이 한 형태 안에서 공존하는 이 양식은, 사랑과 공격성이 한 존재에 깃든 작업의 모순과 닿아 있다. 몸의 흐름과 말린 발가락을 따라 이어지는 곡선과, 부리와 날개 끝에서 곧고 날 서게 뻗는 직선이 맞물리며 부드러움과 공격성을 동시에 드러낸다.',
];
// 페이지 2 — About this website (작가가 쓴 설명을 다듬은 글)
const WEB_INTENT = [
  '이 웹사이트는 서울과학기술대학교 도예학과 제43회 졸업전시에서 선보인 <Paradox of Love>를 인터랙티브 웹으로 확장한 작업이다.',
  '전시장에서 관람객이 마주하는 것은 언제나 완성된 형상이다. 그 견고한 표면 아래에 얼마나 많은 시간과 공정이 쌓여 있는지는 좀처럼 보이지 않는다.',
  '나는 결과물만큼이나 만들어 가는 과정 또한 작품이라고 믿는다. 모델링에서 출력, 몰드, 이장 주입, 탈형, 접합, 초벌과 재벌에 이르기까지, 눈에 보이지 않던 여덟 단계를 관람객이 직접 손으로 짚어 가도록 열어 두었다.',
  '이 과정을 따라가는 동안, 완성된 작품 뒤에 쌓인 시간을 함께 느껴 보길 바란다.',
];
// 마지막 페이지 — 감사 한 줄
const THANKS = 'Thanks to ljw';
// 페이지 3 — 작가 링크 버튼 (config.outro.links 가 있을 때만)
const PORTFOLIO_TEXT = [];   // 링크 버튼만 둔다 (제목 아래 설명 없음)

// 캡션판 치수 (m). 좌대 앞면(+z) 윗부분. 처음엔 제목·재료·크기만 담긴 짧은 판, 열리면 아래로 늘어나 글이 쓰인다
//   캡션은 좌대 앞면 왼쪽 위에 붙고(처음 폭 W0), 읽을 때는 오른쪽·아래로 늘어난다(폭 W1, 앞면 안쪽 여백 SIDE 를 둔 최대 폭)
//   판 맨 아래 NAV_H 는 페이지 점·화살표 자리
const W0 = 0.15, W1 = 0.30, HEAD_H = 0.075, FULL_H = 0.40, NAV_H = 0.04, PLATE_TOP_GAP = 0.09, SIDE = 0.025;   // 좌대 윗면에서 판 윗변까지 / 왼쪽 여백
const CPM = 4000;                                                            // 캔버스 픽셀 / m
const MARGIN = 60;                                                           // 판 안쪽 글자 여백(캔버스 픽셀)
const FONT = '"Pretendard Variable", Pretendard, system-ui, sans-serif';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const seg = (p, a, b) => clamp01((p - a) / (b - a));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
const wrapA = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
// 확인용: 주소에 ?p=0.5 를 붙이면 그 지점에서 멈춰 보여준다. &read=1 이면 캡션을 읽는 상태, &page=1 이면 그 페이지
const QS = new URLSearchParams(location.search);
const DEBUG_P = QS.has('p') ? +QS.get('p') : null;
const DEBUG_READ = QS.get('read') === '1';
const DEBUG_PAGE = +(QS.get('page') || 0);

// 좌대 선: 높이 uCut 아래는 아직 안 그려진 것으로 보고 버린다 (위에서 아래로 그려진다)
const PED_VS = 'varying float vY; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }';
const PED_FS = 'uniform float uCut, uB; varying float vY; void main() { if (vY < uCut) discard; gl_FragColor = vec4(vec3(uB), 1.0); }';

// 글을 칸 너비에 맞춰 줄바꿈 (띄어쓰기 기준, 한 낱말이 칸보다 길면 글자 단위)
function wrapText(ctx, text, maxW) {
  const lines = []; let cur = '';
  for (const w of text.split(' ')) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width <= maxW) { cur = t; continue; }
    if (cur) lines.push(cur);
    if (ctx.measureText(w).width <= maxW) { cur = w; continue; }
    let part = '';
    for (const ch of w) { if (ctx.measureText(part + ch).width > maxW) { lines.push(part); part = ch; } else part += ch; }
    cur = part;
  }
  if (cur) lines.push(cur);
  return lines;
}
function textTexture(canvas, renderer) {
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let cleanup = null;
export function unmount() { cleanup?.(); cleanup = null; }

export function mount(stageEl, body) {
  const renderer = getRenderer();
  const ac = new AbortController();
  stageEl.appendChild(renderer.domElement);
  const el = renderer.domElement;
  const [pw, PH, pd] = config.outro.pedestalMm.map((v) => v / 1000);   // 가로, 높이, 세로 (m)
  const sc = 1 - (config.shrinkPct[0] + config.shrinkPct[1]) / 200;    // 재벌 뒤 크기
  const hw = pw / 2, hd = pd / 2;
  const PLATE_TOP = PH - PLATE_TOP_GAP, ZF = hd;                        // 판 윗변 높이, 좌대 앞면 z
  const lengthMm0 = config.model.sizeMm;   // [x, y, z] mm
  const sizeText = `${Math.round(lengthMm0[0] * sc)} × ${Math.round(lengthMm0[2] * sc)} × ${Math.round(lengthMm0[1] * sc)} mm`;   // 가로 × 세로 × 높이
  const LINKS = config.outro.links || [];

  // 페이지: 머리글(제목, 첫 페이지만 아래에 작은 줄들) · 문단 · (선택) 링크 버튼
  const PAGES = [
    { head: ['Paradox of Love', MATERIAL, sizeText], paras: BODY },
    { head: ['About this website'], paras: WEB_INTENT },
  ];
  if (LINKS.length) PAGES.push({ head: ['More info'], paras: PORTFOLIO_TEXT, links: LINKS.map((l) => ({ text: `${l.text}  →`, url: l.url || '' })) });
  PAGES.push({ head: [], paras: [], thanks: THANKS });   // 마지막 페이지: 감사 한 줄만 (본문 글꼴, 작게)

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 20);

  // ── 좌대 ──
  const inset = 0.02, seg3 = [];
  const ring = (y, a, b) => { // y 높이의 사각 테두리
    const c = [[-a, -b], [a, -b], [a, b], [-a, b]];
    for (let i = 0; i < 4; i++) { const [x0, z0] = c[i], [x1, z1] = c[(i + 1) % 4]; seg3.push(x0, y, z0, x1, y, z1); }
  };
  ring(PH, hw, hd); ring(0, hw, hd);
  ring(PH, hw - inset, hd - inset);                      // 윗면 안쪽 테두리 (판 두께 느낌)
  ring(PH - 0.05, hw, hd); ring(0.06, hw, hd);           // 윗판 아래선, 받침 윗선
  for (const [x, z] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) seg3.push(x, 0, z, x, PH, z);
  const pedGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(seg3, 3));
  const pedU = { uCut: { value: PH + 0.001 } };
  const pedMat = (b, depthFunc) => new THREE.ShaderMaterial({
    vertexShader: PED_VS, fragmentShader: PED_FS, uniforms: { uCut: pedU.uCut, uB: { value: b } },
    depthTest: true, depthWrite: false, depthFunc,
  });
  const pedVis = new THREE.LineSegments(pedGeo, pedMat(0.8, THREE.LessEqualDepth)); pedVis.renderOrder = 2;
  const pedHid = new THREE.LineSegments(pedGeo, pedMat(0.12, THREE.GreaterDepth)); pedHid.renderOrder = 1;
  const pedDepth = new THREE.Mesh(new THREE.BoxGeometry(pw, PH, pd).translate(0, PH / 2, 0), new THREE.ShaderMaterial({
    vertexShader: PED_VS, fragmentShader: 'uniform float uCut; varying float vY; void main() { if (vY < uCut) discard; gl_FragColor = vec4(0.0); }',
    uniforms: { uCut: pedU.uCut }, colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4,
  }));
  pedDepth.renderOrder = 0;
  for (const o of [pedVis, pedHid, pedDepth]) { o.frustumCulled = false; scene.add(o); }

  // ── 바닥 격자 ──
  const fl = [], R = 4.5, STEP = 0.5;   // 관람객이 걸어 다닐 만큼 넓게
  for (let v = -R; v <= R + 1e-6; v += STEP) fl.push(-R, 0, v, R, 0, v, v, 0, -R, v, 0, R);
  const floor = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(fl, 3)),
    new THREE.LineBasicMaterial({ color: 0x000000 }));
  scene.add(floor);
  const walkers = createWalkers(scene);   // 전시 공간을 걷는 관람객 (작품이 좌대에 오른 뒤 나타난다)

  // ── 캡션판 ──
  // 검은 판(뒤의 선을 가림) + 흰 테두리(크기는 열림 정도에 따라 늘어남) + 글자 판들
  const plate = new THREE.Group(); plate.position.set(-hw + SIDE, PLATE_TOP, ZF); scene.add(plate);   // 원점 = 판의 왼쪽 위 모서리
  const blackMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const black = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0.5, -0.5, 0), blackMat);
  black.position.z = 0.0015; plate.add(black);
  const frameGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
  const frameMat = new THREE.LineBasicMaterial({ color: 0x000000 });
  const frameLines = new THREE.LineSegments(frameGeo, frameMat); frameLines.position.z = 0.0025; frameLines.frustumCulled = false; plate.add(frameLines);
  // 눌러 보라는 신호: 캡션 둘레로 테두리가 물결처럼 퍼져 나가며 사라진다 (한 번 열어 본 뒤에는 멈춤)
  const rip = [0, 0.5].map(() => {
    const u = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, -0.5, -0.5, 0];
    const l = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(u, 3)), new THREE.LineBasicMaterial({ color: 0x000000 }));
    l.position.set(W0 / 2, -HEAD_H / 2, 0.003); l.frustumCulled = false; l.visible = false; plate.add(l); return l;
  });
  let frameW = -1, frameH = -1;
  function setPlate(w, h) { // 판 폭 w · 높이 h (왼쪽 위 고정, 오른쪽·아래로 늘어남)
    if (Math.abs(w - frameW) + Math.abs(h - frameH) < 1e-5) return; frameW = w; frameH = h;
    const g = 0.006, out = [];
    for (const [x0, x1, y0, y1] of [[0, w, 0, -h], [g, w - g, -g, -h + g]]) out.push(x0, y0, 0, x1, y0, 0, x1, y0, 0, x1, y1, 0, x1, y1, 0, x0, y1, 0, x0, y1, 0, x0, y0, 0);
    frameGeo.attributes.position.set(out); frameGeo.attributes.position.needsUpdate = true;
    black.scale.set(w, h, 1);
  }
  setPlate(W0, HEAD_H);

  // 글자 판들: 종류(head/body/nav), 페이지, 순서(문단 번호). 같은 자리에 겹쳐 두고 투명도로 보인다
  const items = [];
  function addText(canvas, w, h, yTop, meta) {
    const mat = new THREE.MeshBasicMaterial({ map: textTexture(canvas, renderer), transparent: true, opacity: 0, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(w / 2, -h / 2, 0), mat);
    m.position.set(0, -yTop, 0.0035); plate.add(m); items.push({ mat, mesh: m, ...meta }); return m;
  }
  const HC = { w: Math.round(W0 * CPM), h: Math.round(HEAD_H * CPM) };                 // 머리글 캔버스
  const BC = { w: Math.round(W1 * CPM), h: Math.round((FULL_H - HEAD_H) * CPM) };       // 글 캔버스(문단마다 하나)
  const NC = { w: Math.round(W1 * CPM), h: Math.round(NAV_H * CPM) };                  // 페이지 점·화살표 캔버스
  const linkRect = {};   // 페이지 번호 → 링크 버튼의 판 안 좌표(m): { x0, x1, y0, y1 }  (y 는 아래로 갈수록 +)
  let navItem = null, page = DEBUG_PAGE, pageF = DEBUG_PAGE;
  function drawNav() {   // 가운데 점(현재 페이지만 채움), 양 끝 화살표(끝에서는 흐리게)
    const c = navItem.mesh.material.map.image, g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
    const n = PAGES.length, cy = c.height / 2;
    for (let i = 0; i < n; i++) {
      const x = c.width / 2 + (i - (n - 1) / 2) * 44; g.beginPath(); g.arc(x, cy, 7, 0, Math.PI * 2);
      g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.fillStyle = '#fff';
      if (i === page) g.fill(); else g.stroke();
    }
    for (const [dir, x] of [[-1, 70], [1, c.width - 70]]) {
      const on = dir < 0 ? page > 0 : page < n - 1;
      g.strokeStyle = `rgba(255,255,255,${on ? 0.9 : 0.22})`; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(x - dir * 9, cy - 18); g.lineTo(x + dir * 9, cy); g.lineTo(x - dir * 9, cy + 18); g.stroke();
    }
    navItem.mesh.material.map.needsUpdate = true;
  }
  async function buildText() {
    const all = `${PAGES.map((q) => q.head.join('') + q.paras.join('') + (q.links ? q.links.map((l) => l.text).join('') : '') + (q.label || '') + (q.thanks || '')).join('')}`;
    try { await Promise.all([document.fonts.load(`600 100px ${FONT}`, all), document.fonts.load(`400 40px ${FONT}`, all), document.fonts.load(`500 28px ${FONT}`, all)]); } catch {}
    if (disposed) return;
    const probe = document.createElement('canvas').getContext('2d'); probe.font = `400 32px ${FONT}`;
    const LH = 52, GAP = 30, MW = BC.w - MARGIN * 2;
    // 제목 크기: 84px 이 기본, 첫 페이지 제목('Paradox of Love')이 머리글 칸(여백 뺀 폭의 82%)보다 길면 거기에 맞춰 줄인다. 모든 페이지가 이 크기를 같이 쓴다
    const probeT = document.createElement('canvas').getContext('2d'); probeT.font = `600 84px ${FONT}`;
    const tw0 = probeT.measureText(PAGES[0].head[0]).width, avail0 = (HC.w - MARGIN * 2) * 0.82;
    const TITLE_PX = tw0 > avail0 ? Math.floor(84 * avail0 / tw0) : 84;
    PAGES.forEach((pg, pi) => {
      // 머리글: 제목 + 작은 줄들 (+ 첫 페이지는 눌러 보라는 안내)
      const hc = document.createElement('canvas'); hc.width = HC.w; hc.height = HC.h;
      const g = hc.getContext('2d');
      // 글자 잉크의 위·왼쪽 끝이 판 가장자리에서 똑같이 MARGIN 만큼 떨어지게 (글꼴 여백·글자 높이 차이를 재서 맞춘다)
      const inkTop = (text, font) => { g.font = font; const m = g.measureText(text); return { asc: m.actualBoundingBoxAscent, left: m.actualBoundingBoxLeft }; };
      g.textBaseline = 'alphabetic';
      if (pg.head.length) {
        const f = `600 ${TITLE_PX}px ${FONT}`, m = inkTop(pg.head[0], f), base = MARGIN + m.asc;   // 모든 페이지 제목이 같은 크기
        g.fillStyle = '#fff'; g.font = f; g.fillText(pg.head[0], MARGIN + m.left, base);
        g.fillStyle = 'rgba(255,255,255,0.62)'; g.font = `400 30px ${FONT}`;
        pg.head.slice(1).forEach((t, i) => g.fillText(t, MARGIN, base + 74 + i * 46));
      }
      if (pg.thanks) {   // 감사 한 줄: 본문 글꼴, 작게. 위·왼쪽 여백은 제목과 같다
        const f = `400 32px ${FONT}`, m = inkTop(pg.thanks, f);   // 캡션 본문과 같은 글꼴·크기·색
        g.fillStyle = 'rgba(255,255,255,0.9)'; g.font = f; g.fillText(pg.thanks, MARGIN + m.left, MARGIN + m.asc);
      }
      if (pg.label) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.font = `500 28px ${FONT}`; g.fillText(pg.label, MARGIN, 334); }   // 눌러 보라는 안내
      addText(hc, W0, HEAD_H, 0, { kind: 'head', page: pi });
      // 글: 문단마다 캔버스 하나씩 (같은 자리에 겹쳐서 하나씩 나타나게). 둘째 페이지부터는 제목 아래 작은 줄이 없어서 그만큼 위로 당긴다
      const bodyTop = pi === 0 ? HEAD_H - 0.012 : HEAD_H - 0.040;   // 둘째 장부터는 제목과 본문 사이를 좁게
      let y = 24; const at = [];
      for (const t of pg.paras) { const lines = wrapText(probe, t, MW); at.push([y, lines]); y += lines.length * LH + GAP; }
      if (y - GAP > BC.h - NC.h - 8) console.warn('[outro] 글이 판 밖으로 넘침', pi, y, BC.h);
      at.forEach(([y0, lines], j) => {
        const c = document.createElement('canvas'); c.width = BC.w; c.height = BC.h;
        const cg = c.getContext('2d'); cg.fillStyle = 'rgba(255,255,255,0.9)'; cg.font = `400 32px ${FONT}`; cg.textBaseline = 'alphabetic';
        lines.forEach((ln, i) => cg.fillText(ln, MARGIN, y0 + i * LH + 36));
        addText(c, W1, FULL_H - HEAD_H, bodyTop, { kind: 'body', page: pi, order: j });
      });
      if (pg.links) {   // 링크 버튼들(웹사이트 / 비핸스 / 인스타그램): 테두리 상자 + 글자를 세로로 쌓는다. url 이 없으면 흐리게
        const c = document.createElement('canvas'); c.width = BC.w; c.height = BC.h;
        const cg = c.getContext('2d'), bx = MARGIN, bw = 540, bh = 88, gap = 20;
        linkRect[pi] = [];
        pg.links.forEach((l, i) => {
          const by = y + 10 + i * (bh + gap), a = l.url ? 1 : 0.3;
          cg.strokeStyle = `rgba(255,255,255,${a})`; cg.lineWidth = 3; cg.strokeRect(bx, by, bw, bh);
          cg.fillStyle = `rgba(255,255,255,${a})`; cg.font = `500 30px ${FONT}`; cg.textBaseline = 'middle'; cg.fillText(l.text, bx + 32, by + bh / 2 + 2);
          linkRect[pi].push({ x0: bx / CPM, x1: (bx + bw) / CPM, y0: bodyTop + by / CPM, y1: bodyTop + (by + bh) / CPM, url: l.url });
        });
        addText(c, W1, FULL_H - HEAD_H, bodyTop, { kind: 'body', page: pi, order: pg.paras.length });
      }
    });
    // 페이지 점·화살표 (판 맨 아래)
    const nc = document.createElement('canvas'); nc.width = NC.w; nc.height = NC.h;
    navItem = addText(nc, W1, NAV_H, FULL_H - NAV_H, { kind: 'nav' }) && items[items.length - 1];
    drawNav();
  }
  buildText();

  // ── 작품 ──
  const U = lineUniforms();
  const statue = new THREE.Group(); statue.scale.setScalar(sc); scene.add(statue);
  const inner = new THREE.Group(); statue.add(inner);
  let whole = null, dimsMm = [...config.model.sizeMm];   // [x, y, z] mm
  load().then((d) => {
    if (disposed) return;
    const p = d.meshMeta.pieces[d.meshMeta.order[WHOLE]];
    dimsMm = [0, 1, 2].map((i) => (p.max[i] - p.min[i]) * 1000);
    inner.position.set(-(p.min[0] + p.max[0]) / 2, -p.min[1], -(p.min[2] + p.max[2]) / 2);   // 발 밑면이 좌대 윗면에 닿게
    whole = pieceLines(d, WHOLE, U); inner.add(whole);
    whole.userData.setBrightness(1.0, 0.14);
    resize();
  });

  // ── 패널 ──
  const s1 = section(body);
  const mt = meter(s1, '진행', '%');
  const s2 = section(body); s2.classList.add('hide-compact');   // 좁은 화면에서는 수치 줄을 숨긴다 (style.css .compact)
  { const [w, h, d] = config.outro.pedestalMm; row(s2, '좌대', 'mm').set(`${w} × ${d} × ${h}`); }
  const rLen = row(s2, '작품 크기', 'mm');   // 가로 × 세로 × 높이
  const s3 = section(body);
  const hold = holdButton(s3, '올리기');

  // 좁은 화면: 판 위 글자가 너무 작아서, 카메라가 판 앞에 도착하면 같은 글을 화면 위에 HTML 로 덮어 보여준다.
  //   페이지는 옆으로 밀어 넘기고(scroll-snap), 닫기는 오른쪽 위 ×
  const wide = () => innerWidth > 720;
  const desc = document.createElement('div'); desc.className = 'ot-read';
  const pagesEl = document.createElement('div'); pagesEl.className = 'ot-pages';
  const dotsEl = document.createElement('div'); dotsEl.className = 'ot-dots';
  const closeEl = document.createElement('button'); closeEl.className = 'ot-close'; closeEl.textContent = '×'; closeEl.setAttribute('aria-label', '닫기');
  PAGES.forEach((pg) => {
    const sec = document.createElement('section'); sec.className = 'ot-page';
    if (pg.head.length) { const h2 = document.createElement('h2'); h2.textContent = pg.head[0]; sec.appendChild(h2); }
    if (pg.thanks) { const t = document.createElement('p'); t.className = 'ot-thanks'; t.textContent = pg.thanks; sec.appendChild(t); }
    if (pg.head.length > 1) { const m = document.createElement('div'); m.className = 'ot-meta'; m.innerHTML = pg.head.slice(1).join('<br>'); sec.appendChild(m); }
    for (const t of pg.paras) { const e = document.createElement('p'); e.textContent = t; sec.appendChild(e); }
    for (const l of pg.links || []) {
      const a = document.createElement(l.url ? 'a' : 'span'); a.className = l.url ? 'ot-link' : 'ot-link off'; a.textContent = l.text;
      if (l.url) { a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      sec.appendChild(a);
    }
    pagesEl.appendChild(sec); dotsEl.appendChild(document.createElement('i'));
  });
  const syncDots = () => { const i = Math.round(pagesEl.scrollLeft / Math.max(1, pagesEl.clientWidth)); [...dotsEl.children].forEach((d, k) => d.classList.toggle('on', k === i)); };
  pagesEl.addEventListener('scroll', syncDots, { signal: ac.signal, passive: true });
  syncDots(); dotsEl.children[0]?.classList.add('on');
  closeEl.addEventListener('click', () => { reading = false; }, { signal: ac.signal });
  // 페이지 넘기기: 옆으로 밀기(브라우저 기본 스크롤이 처리, 마우스 끌기는 아래에서 대신 처리) + 양쪽 ‹ › 버튼
  const curPage = () => Math.round(pagesEl.scrollLeft / Math.max(1, pagesEl.clientWidth));
  const scrollTo = (i) => pagesEl.scrollTo({ left: Math.max(0, Math.min(PAGES.length - 1, i)) * pagesEl.clientWidth, behavior: 'smooth' });
  const navEl = document.createElement('div'); navEl.className = 'ot-nav';
  const prevB = document.createElement('button'), nextB = document.createElement('button');
  prevB.textContent = '‹'; nextB.textContent = '›'; prevB.setAttribute('aria-label', '이전 페이지'); nextB.setAttribute('aria-label', '다음 페이지');
  prevB.addEventListener('click', () => scrollTo(curPage() - 1), { signal: ac.signal });
  nextB.addEventListener('click', () => scrollTo(curPage() + 1), { signal: ac.signal });
  navEl.append(prevB, dotsEl, nextB);
  const syncNav = () => { prevB.disabled = curPage() <= 0; nextB.disabled = curPage() >= PAGES.length - 1; };
  pagesEl.addEventListener('scroll', syncNav, { signal: ac.signal, passive: true }); syncNav();
  let sw = null;
  pagesEl.addEventListener('pointerdown', (e) => { sw = { x: e.clientX, y: e.clientY, page: curPage() }; }, { signal: ac.signal });
  pagesEl.addEventListener('pointerup', (e) => {   // 터치는 브라우저가 직접 스크롤하면 pointercancel 이라 여기 오지 않는다. 마우스·펜 끌기만 처리
    if (!sw) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) scrollTo(sw.page + (dx < 0 ? 1 : -1));
    sw = null;
  }, { signal: ac.signal });
  pagesEl.addEventListener('pointercancel', () => { sw = null; }, { signal: ac.signal });
  desc.append(closeEl, pagesEl, navEl);
  stageEl.appendChild(desc);

  // ── 카메라: 끌기 = 돌리기, 휠 = 좌대 전체 ↔ 작품 가까이, 캡션 누르기 = 읽기 ──
  let yawU = 0, pitchU = 0, drag = null, down = null;
  let zoom = 0.3, zoomS = 0.3, dist0 = 0.84, distFull = 3.5, distRead = 1.1;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), lp = new THREE.Vector3();
  // 화면 위치 → 판 안 좌표(m, 왼쪽 위가 원점, y 는 아래로 +). 판 밖이면 null
  const hitLocal = (e) => {
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObject(black)[0]; if (!h) return null;
    plate.worldToLocal(lp.copy(h.point)); return { x: lp.x, y: -lp.y };
  };
  // 펼친 판 안에서 누를 수 있는 곳: 아래 화살표·점, 링크 버튼
  const zoneAt = (h) => {
    if (!h || readT < 0.6) return null;
    if (h.y > FULL_H - NAV_H) {
      if (h.x < 0.06) return { go: page - 1 };
      if (h.x > W1 - 0.06) return { go: page + 1 };
      for (let i = 0; i < PAGES.length; i++) if (Math.abs(h.x - (W1 / 2 + (i - (PAGES.length - 1) / 2) * 0.011)) < 0.0065) return { go: i };
    }
    for (const lr of linkRect[page] || []) if (lr.url && h.x >= lr.x0 && h.x <= lr.x1 && h.y >= lr.y0 && h.y <= lr.y1) return { link: lr.url };
    return null;
  };
  const goPage = (i) => { const n = Math.max(0, Math.min(PAGES.length - 1, i)); if (n !== page) { page = n; if (navItem) drawNav(); } };
  let opened = DEBUG_READ;   // 캡션을 한 번이라도 열어 봤는지 (열어 본 뒤에는 유도 물결을 멈춘다)
  let reading = DEBUG_READ, readT = DEBUG_READ ? 1 : 0, plateA = 0;
  const canRead = () => p >= 0.8;
  el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; down = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); }, { signal: ac.signal });
  el.addEventListener('pointermove', (e) => {
    if (!drag) {
      if (reading) { const h = hitLocal(e); stageEl.style.cursor = zoneAt(h) ? 'pointer' : h ? 'ew-resize' : 'zoom-out'; }
      else stageEl.style.cursor = (canRead() && plateA > 0.5 && hitLocal(e)) ? 'pointer' : '';
      return;
    }
    if (reading) return;
    yawU -= (e.clientX - drag.x) * 0.005; pitchU += (e.clientY - drag.y) * 0.004;
    drag = { x: e.clientX, y: e.clientY };
  }, { signal: ac.signal });
  const up = (e) => {
    drag = null;
    if (e.type === 'pointerup' && down) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (reading && wide() && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) goPage(page + (dx < 0 ? 1 : -1));   // 옆으로 끌어 넘기기
      else if (Math.hypot(dx, dy) < 5) {                                                                                 // 끌지 않고 눌렀다 뗌 = 클릭
        if (reading) {
          const h = hitLocal(e), z = zoneAt(h);
          if (!h) reading = false;                                   // 판 밖을 누르면 닫힘
          else if (z?.go != null) goPage(z.go);
          else if (z?.link) window.open(z.link, '_blank', 'noopener');
        } else if (canRead() && plateA > 0.5 && hitLocal(e)) { reading = true; opened = true; }
      }
    }
    down = null;
  };
  el.addEventListener('pointerup', up, { signal: ac.signal }); el.addEventListener('pointercancel', up, { signal: ac.signal });
  el.addEventListener('wheel', (e) => { e.preventDefault(); if (!reading) zoom = clamp01(zoom - e.deltaY * 0.0012); }, { signal: ac.signal, passive: false });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') reading = false;
    else if (reading && e.key === 'ArrowRight') goPage(page + 1);
    else if (reading && e.key === 'ArrowLeft') goPage(page - 1);
  }, { signal: ac.signal });

  function resize() {
    const w = stageEl.clientWidth, h = stageEl.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // 좁은 화면: 맨 위 헤더(버튼·제목) 띠만큼 장면을 아래로 비켜 놓는다 — 캡션을 읽을 때도 판이 헤더 밑에 온다
    const HDR = wide() ? 0 : 60;
    camera.setViewOffset(w, h, wide() ? 170 : 0, -HDR / 2, w, h);   // 넓은 화면은 패널(340px) 왼쪽 영역의 가운데에 오게
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = tanV * camera.aspect * (wide() ? (w - 340) / w : 1);
    dist0 = Math.max(0.42 / (2 * tanV), 0.6 / (2 * tanH));
    distFull = Math.max(1.75 / (2 * tanV), 0.8 / (2 * tanH));
    distRead = Math.max(FULL_H / 0.94 * (h / Math.max(1, h - HDR)) / (2 * tanV), (W1 + 0.04) / (2 * tanH));
    // 좁은 화면: 글 덮개를 카메라가 도착했을 때의 판 위치·크기에 그대로 맞춘다 → 판이 커진 채로 그 안에 본문이 나타난다
    if (!wide()) {
      const k = h / (2 * distRead * tanV), pw = W1 * k, ph = FULL_H * k, cyPx = (h + HDR) / 2;
      Object.assign(desc.style, { inset: 'auto', left: `${(w - pw) / 2}px`, top: `${cyPx - ph / 2}px`, width: `${pw}px`, height: `${ph}px` });
    }
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  hold.onSkip(() => { if (!reading && DEBUG_P == null) p = 1; });   // 엔터 두 번: 끝으로
  let p = DEBUG_P ?? (DEBUG_READ ? 1 : 0), last = performance.now(), raf, disposed = false;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;

    const pressed = hold.clicked();
    if (reading && !canRead()) reading = false;
    if (DEBUG_P == null) {
      if (reading) { if (pressed) reading = false; }                            // 버튼 = 돌아가기
      else if (p >= 1) { if (pressed) { window.dispatchEvent(new CustomEvent('maesil-go', { detail: 'intro' })); return; } }   // 버튼 = 처음으로
      else if (hold.down) p = Math.min(1, p + hold.dt(dt) / DURATION);                    // 누르고 있는 동안 진행, 떼면 그 자리에 멈춘다
    }
    readT = clamp01(readT + (reading ? dt / READ_IN : -dt / READ_OUT));
    if (!reading && readT <= 0 && page !== 0) { page = 0; pageF = 0; if (navItem) drawNav(); }   // 다 닫히면 다음에 열 때 첫 페이지부터
    pageF += (page - pageF) * (1 - Math.exp(-dt * 9));

    // 좌대는 위에서부터 그려진다
    pedU.uCut.value = PH * (1 - ease(seg(p, 0.04, P_DROP + 0.04))) + 0.001;
    // 작품은 떠 있다가 내려앉는다
    statue.position.y = PH + LIFT * (1 - ease(seg(p, P_DROP, P_CAM)));

    // 카메라: 재벌 화면과 같은 구도에서 시작해 좌대 전체가 보이게 물러난다 → 캡션을 누르면 판 앞으로
    zoomS += (zoom - zoomS) * (1 - Math.exp(-dt * 8));
    const e = ease(seg(p, 0, P_CAM)), rd = ease(seg(readT, 0, 0.55)), ext = ease(seg(readT, 0.1, 0.5));
    const dEnd = Math.exp(lerp(Math.log(distFull), Math.log(dist0), zoomS));
    const tyEnd = lerp(0.8, PH + 0.09, zoomS);
    const dd = Math.exp(lerp(Math.log(dist0), Math.log(dEnd), e));
    const ty = lerp(PH + LIFT + 0.09, tyEnd, e);
    pitchU = Math.max(-0.2 - lerp(0.25, 0.16, e), Math.min(1.2 - lerp(0.25, 0.16, e), pitchU));
    const yaw = lerp(wrapA(lerp(0.55, 0.18, e) + yawU), 0, rd), pitch = lerp(lerp(0.25, 0.16, e) + pitchU, 0.02, rd);
    const cy = lerp(ty, PLATE_TOP - FULL_H / 2, rd), cz = lerp(0, ZF, rd), dist = Math.exp(lerp(Math.log(dd), Math.log(distRead), rd));
    camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, cy + Math.sin(pitch) * dist, cz + Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(0, cy, cz);
    if (whole) whole.userData.update(camera);
    walkers.update(now / 1000, dt, camera, ease(seg(p, 0.9, 1)) * (1 - rd));   // 작품이 자리 잡으면 나타나고, 캡션을 읽는 동안은 사라진다

    // 캡션판: 좌대가 다 그려진 뒤 나타나고, 열리면 늘어난다. 읽는 동안 작품·좌대는 흐려진다
    plateA = ease(seg(p, 0.55, 0.8));
    const pulse = !reading && p >= 1 ? 0.12 * Math.sin(now / 450) : 0;   // 눌러 보라는 은은한 신호
    plate.visible = plateA > 0.01;
    // 유도 물결: 좌대가 다 그려져 캡션을 누를 수 있게 되면(p≥0.95) 2초 주기로 퍼진다
    const showRip = p >= 0.95 && !reading && readT < 0.01 && !opened;
    rip.forEach((l, i) => {
      l.visible = showRip;
      if (!showRip) return;
      const t = ((now / 2200) + i * 0.5) % 1, d = 0.035 * (1 - (1 - t) ** 2);
      l.scale.set(W0 + 2 * d, HEAD_H + 2 * d, 1);
      l.material.color.setScalar(0.32 * (1 - t) ** 1.5 * plateA);
    });
    frameMat.color.setScalar(clamp01(0.7 * plateA + pulse));
    // 글자 판: 페이지는 좌우로 살짝 밀리며 겹쳐 바뀐다 (보이는 정도 = 1 − 페이지 거리 × 1.6)
    const vis = (i) => clamp01(1 - Math.abs(i - pageF) * 1.6);
    const textOn = readT >= 0.5 ? 1 : 0;   // 판이 다 늘어나면 글이 페이드 없이 바로 보인다 (제목·본문·화살표)
    const compact = 1 - seg(readT, 0.05, 0.25);   // 판이 열리기 전(작은 캡션)에는 첫 머리글이 그대로 보인다
    for (const it of items) {
      const v = it.page == null ? 1 : vis(it.page);
      let a;
      if (it.kind === 'head') a = it.page === 0 ? plateA * Math.max(v, compact) : v * textOn;
      else if (it.kind === 'body') a = wide() ? v * textOn : 0;
      else a = wide() ? textOn : 0;   // nav
      it.mat.opacity = a;
      it.mesh.position.x = it.page == null || it.kind === 'nav' ? 0 : (it.page - pageF) * 0.04 * (1 - compact);   // 작은 캡션 상태에서는 밀리지 않는다
      it.mesh.visible = a > 0.005;
    }
    setPlate(lerp(W0, W1, ext), lerp(HEAD_H, FULL_H, ext));
    const dim = 1 - 0.65 * rd;
    pedVis.material.uniforms.uB.value = 0.8 * dim; pedHid.material.uniforms.uB.value = 0.12 * dim * (1 - rd); pedHid.visible = rd < 0.99;   // 캡션을 확대해 읽을 때는 좌대 뒤로 비치는 선을 없앤다 (판 위에 줄이 가 보이지 않게)
    floor.material.color.setScalar(0.18 * ease(seg(p, 0.25, 0.5)) * dim);
    if (whole) whole.userData.setBrightness(1.0 * lerp(1, 0.3, rd), 0.14 * dim);
    // 좁은 화면 글 덮개
    const ro = wide() ? 0 : seg(readT, 0.55, 0.8);
    desc.style.opacity = ro.toFixed(3); desc.style.pointerEvents = ro > 0.5 ? 'auto' : 'none';

    // 패널
    mt.set(p, `${Math.round(p * 100)}`);
    rLen.set(`${Math.round(dimsMm[0] * sc)} × ${Math.round(dimsMm[2] * sc)} × ${Math.round(dimsMm[1] * sc)}`);   // 가로(x) × 세로(z) × 높이(y), 재벌 뒤 크기
    if (reading) { hold.enable(true); hold.label('돌아가기'); hold.progress(0); hold.hint(wide() ? '옆으로 끌거나 ← → 로 넘기고, 판 밖을 눌러도 돌아가요' : '옆으로 밀어서 넘겨요 · × 로 닫기'); }
    else if (p >= 1) { hold.enable(true); hold.label('처음으로'); hold.progress(0); hold.hint('좌대의 캡션을 눌러 작가의 글을 읽어보세요'); }
    else { hold.enable(true); hold.label('올리기'); hold.progress(p); hold.hint('누르고 있으면 작품이 좌대 위로 올라가요'); }
    stageEl.classList.toggle('grab', !reading);
    document.body.dataset.reading = reading ? '1' : '';   // main.js 의 ← → 단계 이동이 읽는 중에는 양보하게
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  cleanup = () => {
    delete document.body.dataset.reading;
    disposed = true; ac.abort(); cancelAnimationFrame(raf); removeEventListener('resize', resize); hold.dispose();
    stageEl.style.cursor = '';
    scene.traverse((o) => { o.material?.map?.dispose(); o.material?.dispose(); o.geometry?.dispose(); });
  };
}
