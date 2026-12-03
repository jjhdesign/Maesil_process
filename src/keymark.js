// [임시] 몰드 경첩(키) 위치 표시 도구. 몰드 화면에서 조각을 펼쳐 놓고 면을 클릭해 일자형 / W형 경첩 자리를 표시한다.
//   - 마우스를 면 위에 올리면 미리보기가 나온다 (어느 면에, 어떤 방향으로 앉는지). R 키 / 버튼으로 90° 씩 돌린다.
//   - 표시하는 건 네거티브(음각 홈). 맞닿는 조각의 같은 자리에는 포지티브(양각 돌기)가 자동으로 생긴다.
// 표시한 내용은 개발 서버가 tools/key_marks.json 에 저장한다 (vite.config.js 의 key-marks 플러그인).
// 지울 때: 이 파일, mould.js 의 km 관련 줄, style.css 의 .km, vite.config.js 의 keyMarks 를 걷어내면 된다.
import * as THREE from 'three';

const MM = 0.001;
const AX = ['x', 'y', 'z'];

// 경첩 모양 (작가 스케치: reference/hinge/). 한쪽(앞, -b)이 몰드 모서리로 열려 있고 안쪽(+b)으로 갈수록 좁아지는 사다리꼴 홈.
//   일자형: 바닥이 평평 ─ 단면: 양끝(면과 같은 높이) → 벽이 내려가고 → 평평한 바닥 → 벽이 올라옴
//   W 형:   바닥이 꺾인 굴곡면 ─ 단면(스케치의 선): 양끝 → 깊은 골 → 가운데 능선(면 높이) → 깊은 골 → 양끝
//   kind 'groove'(음각 홈)는 바닥이 면 안쪽(-n), 'tab'(양각)은 면 바깥쪽(+n)으로 같은 모양이 솟는다.
// 비율은 작가가 올린 그림(reference/hinge/w_sketch_front.png) 기준: 넓은 쪽 443 : 좁은 쪽 305 : 높이 152, W 단면(w_sketch_profile.png)은 능선 0 / 양끝 47 / 골 86 (폭 442).
//   넓은 쪽(b=0)이 몰드 모서리 라인에 붙고, 좁은 쪽(b=len)이 안쪽으로 들어간다.
const PROFILE = {
  S: { xs: [-1, -0.72, 0.72, 1], d: [0, 1, 1, 0] },
  W: { xs: [-1, -0.66, 0, 0.66, 1], d: [0, 1, 0, 1, 0] }, // 끝·능선이 모두 면 높이, 골 두 개만 파임 (튀어나온 곳 없음)
};
// 파츠별 경첩 크기 배율 (작가 요청: 몸통 2배, 앞발·뒷발 0.6배, 꼬리 0.85배, 날개 1.7배)
export const SCALE = { body: 2, foot_f: 0.6, foot_b: 0.6, tail_u: 0.85, tail_l: 0.85, wing_r: 1.7, wing_l: 1.7 };
const KEY = { len: 7.5, hwWide: 11, hwNarrow: 7.57, depth: 4.3 }; // mm
function glyphGeometry(type, kind) {
  const { xs, d } = PROFILE[type] || PROFILE.S, sg = kind === 'tab' ? 1 : -1, pos = [];
  const hw = (b) => KEY.hwWide + (KEY.hwNarrow - KEY.hwWide) * (b / KEY.len);
  const P = (i, b) => [xs[i] * hw(b) * MM, b * MM, sg * d[i] * KEY.depth * MM];
  const seg = (p, q) => pos.push(...p, ...q);
  for (const b of [0, KEY.len]) {
    for (let i = 0; i + 1 < xs.length; i++) seg(P(i, b), P(i + 1, b));
    if (d[0] === 0 && b !== 0) seg([-hw(b) * MM, b * MM, 0], [hw(b) * MM, b * MM, 0]); // 면 위 선. 입구(b=0, 몰드 바깥 모서리와 겹치는 선)는 음각·양각 모두 뺀다
  }
  for (let i = 0; i < xs.length; i++) seg(P(i, 0), P(i, KEY.len));
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
}
// 면 법선 n 과 회전(0~3, 90° 단위)에서 평면 축 t(가로), b(앞쪽)를 정한다
function frame(n, rot) {
  const up = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const t0 = new THREE.Vector3().crossVectors(up, n).normalize(), b0 = new THREE.Vector3().crossVectors(n, t0);
  const a = rot * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
  return { t: t0.clone().multiplyScalar(c).addScaledVector(b0, s), b: b0.clone().multiplyScalar(c).addScaledVector(t0, -s) };
}
export function makeGlyph(type, kind, posM, n, rot, color, sc = 1) {
  const { t, b } = frame(n, rot);
  const g = new THREE.LineSegments(glyphGeometry(type, kind), new THREE.LineBasicMaterial({ color, depthTest: false }));
  g.matrixAutoUpdate = false;
  g.matrix.makeBasis(t, b, n).setPosition(posM.clone().addScaledVector(n, 0.0003)).scale(new THREE.Vector3(sc, sc, sc));
  g.renderOrder = 9;
  return g;
}
// 점 q(m, 몰드 좌표)가 조각 blk 안에 있는가 (조각 = 다각형을 한 방향으로 밀어낸 기둥, 다각형·범위는 몰드 상자의 0~1 비율)
function inside(blk, q, bx) {
  const { poly, axis, range } = blk.userData;
  if (!Array.isArray(poly)) return false;
  const lo = bx.lo.map((x) => x * MM), dim = bx.dim.map((x) => x * MM), t = [0, 1, 2].map((i) => (q.getComponent(i) - lo[i]) / dim[i]);
  const [u, v, w] = axis === 'v' ? [t[0], t[2], t[1]] : [t[0], t[1], t[2]]; // 다각형 평면 (u, v), 밀어낸 방향 w
  if (w < range[0] || w > range[1]) return false;
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// 면 위의 점 p(m)에서 바깥으로 n 쪽에 맞닿은 다른 조각
function findMate(blocks, self, p, n, bx) {
  for (const d of [0.0008, 0.002]) {
    const q = p.clone().addScaledVector(n, d);
    const m = blocks.find((b) => b !== self && inside(b, q, bx));
    if (m) return m;
  }
  return null;
}
// 양각: 맞닿는 조각의 면(바깥 방향 -n)에서 음각 자리로 솟는다. 좌우 대칭이라 t 만 뒤집으면 된다
export function makePositive(type, posM, n, rot, color, sc = 1) {
  const { t, b } = frame(n, rot), nn = n.clone().negate();
  const g = new THREE.LineSegments(glyphGeometry(type, 'tab'), new THREE.LineBasicMaterial({ color, depthTest: false }));
  g.matrixAutoUpdate = false;
  g.matrix.makeBasis(t.clone().negate(), b, nn).setPosition(posM.clone().addScaledVector(nn, 0.0003)).scale(new THREE.Vector3(sc, sc, sc));
  g.renderOrder = 9;
  return g;
}
// 넓은 쪽(-b 방향)을 조각의 모서리 라인에 붙인다: 면 위에서 -b 로 가며 조각 경계를 찾는다
function snapEdge(blk, p, n, rot, bx) {
  const { b } = frame(n, rot), base = p.clone().addScaledVector(n, -0.0008);
  if (!inside(blk, base, bx)) return p;
  for (let s = 0.0001; s < 0.05; s += 0.0001) if (!inside(blk, base.clone().addScaledVector(b, -s), bx)) return p.clone().addScaledVector(b, -(s - 0.0001));
  return p;
}
// 면 위 점에서 가장 가까운 조각 모서리를 찾아 그쪽으로 향한다 (rot 은 거기에 더하는 90° 단위 회전)
function solveEdge(blk, raw, n, rot, bx) {
  const base = raw.clone().addScaledVector(n, -0.0008);
  let best = 0, bd = Infinity;
  if (inside(blk, base, bx)) for (let k = 0; k < 4; k++) {
    const { b } = frame(n, k); let s = 0;
    while (s < 0.05 && inside(blk, base.clone().addScaledVector(b, -s), bx)) s += 0.0002;
    if (s < bd) { bd = s; best = k; }
  }
  const rk = (best + rot) % 4;
  return { rk, p: snapEdge(blk, raw, n, rk, bx) };
}
// 경첩 영역 안에 걸린 조각 모서리 선을 잘라 낸다 (선이 있으면 튀어나왔는지 들어갔는지 구분이 안 되므로)
export function carveEdgeLines(line, glyphs) {
  if (!glyphs.length) return;
  const src = line.geometry.attributes.position.array, boxes = glyphs.map((g) => {
    const inv = g.matrix.clone().invert(); // 선을 경첩 로컬 좌표(배율 제거)로 옮겨서 비교하므로 상자도 배율 없이
    const pad = 0.0002, hx = KEY.hwWide * MM + pad, z = (KEY.depth + 0.4) * MM;
    return { inv, lo: [-hx, -pad, -z], hi: [hx, KEY.len * MM + pad, z] }; // 로컬: x 폭, y 길이(b), z 깊이
  });
  let segs = []; for (let i = 0; i < src.length; i += 6) segs.push([new THREE.Vector3(src[i], src[i + 1], src[i + 2]), new THREE.Vector3(src[i + 3], src[i + 4], src[i + 5])]);
  for (const B of boxes) {
    const next = [];
    for (const [p, q] of segs) {
      const a = p.clone().applyMatrix4(B.inv), b = q.clone().applyMatrix4(B.inv), d = b.clone().sub(a);
      let t0 = 0, t1 = 1, ok = true;
      for (const k of ['x', 'y', 'z']) {
        const lo = B.lo[['x', 'y', 'z'].indexOf(k)], hi = B.hi[['x', 'y', 'z'].indexOf(k)];
        if (Math.abs(d[k]) < 1e-12) { if (a[k] < lo || a[k] > hi) ok = false; continue; }
        let u0 = (lo - a[k]) / d[k], u1 = (hi - a[k]) / d[k]; if (u0 > u1) [u0, u1] = [u1, u0];
        t0 = Math.max(t0, u0); t1 = Math.min(t1, u1);
      }
      if (!ok || t0 >= t1) { next.push([p, q]); continue; }
      const pt = (t) => p.clone().lerp(q, t);
      if (t0 > 1e-6) next.push([p, pt(t0)]);
      if (t1 < 1 - 1e-6) next.push([pt(t1), q]);
    }
    segs = next;
  }
  const out = []; for (const [p, q] of segs) out.push(p.x, p.y, p.z, q.x, q.y, q.z);
  line.geometry.dispose(); line.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
}
// 면이 어느 쪽을 보는지 (위 / 아래 / 옆 + 축)
function faceName(n) {
  const i = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)].indexOf(Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)));
  const sg = n.getComponent(i) > 0 ? '+' : '-';
  return { axis: `${sg}${AX[i]}`, kind: i === 1 ? (sg === '+' ? '윗면' : '아랫면') : '옆면' };
}

export function createKeyMarker({ section: sec, getEl, getCamera, getBlocks, getPiece, getBox }) {
  const store = {};          // { 파츠: { box: {lo, dim}, marks: [...] } }
  let active = false, type = 'S', rot = 0, status = null, rev = 0;
  let glyphs = [], preview = null, last = null; // last: 마지막으로 마우스가 가리킨 면 { blk, p(m), n, mate }
  const ray = new THREE.Raycaster();

  // 패널
  sec.classList.add('km');
  sec.innerHTML = `<div class="km-title">경첩 표시 <i>임시</i> <i>음각</i></div>
    <button class="km-btn km-toggle">표시 모드 켜기</button>
    <div class="km-ctl">
      <div class="km-types" data-g="type"><button data-v="S">일자</button><button data-v="W">W</button><button data-v="X">지우기</button></div>
      <button class="km-btn km-rot">방향 돌리기 ↻ <b>R</b></button>
      <div class="km-face"></div>
    </div>
    <div class="km-info"></div>
    <div class="km-rule">지금 표시하는 건 <b>음각(네거티브 홈)</b> · 맞닿는 조각에 <b>양각(포지티브)</b>이 자동으로 생겨요<br>겉면에만 · 모델 닿는 안쪽 면 금지<br>한 쌍은 일자 ↔ W 번갈아, 마주 보는 건 다른 모양</div>
    <button class="km-btn km-clear">이 파츠 표시 모두 지우기</button>`;
  const q = (s) => sec.querySelector(s);
  const toggle = q('.km-toggle'), info = q('.km-info'), faceEl = q('.km-face'), rotBtn = q('.km-rot');
  const sel = (g) => [...sec.querySelectorAll(`[data-g="${g}"] button`)];
  const refresh = () => {
    toggle.textContent = active ? '표시 모드 끄기' : '표시 모드 켜기';
    toggle.classList.toggle('on', active);
    sec.classList.toggle('open', active);
    sel('type').forEach((b) => b.classList.toggle('on', b.dataset.v === type));
    rotBtn.style.opacity = type === 'X' ? 0.35 : 1;
    rotBtn.firstChild.textContent = `방향 추가 회전 ↻ ${rot * 90}° `;
    faceEl.textContent = type === 'X' ? '지울 표시 가까이 클릭' : last ? `${last.blk.userData.name.replace(/\s*[ㄱㄴ]$/, '')} · ${faceName(last.n).kind} (${faceName(last.n).axis}) → ${last.mate ? `양각은 ${last.mate.userData.name.replace(/\s*[ㄱㄴ]$/, '')}` : '⚠ 맞닿는 조각 없음'}` : '면 위에 마우스를 올려 보세요';
    const m = store[getPiece()]?.marks || [];
    info.textContent = `일자 ${m.filter((x) => x.type === 'S').length} · W ${m.filter((x) => x.type === 'W').length}${status ? ` · ${status}` : ''}`;
    const el = getEl(); if (el) el.style.cursor = active ? 'crosshair' : '';
    drawPreview();
  };
  toggle.onclick = () => { active = !active; if (!active) { last = null; } rebuild(); };
  sel('type').forEach((b) => { b.onclick = () => { type = b.dataset.v; refresh(); }; });
  const resnap = () => { if (last) Object.assign(last, solveEdge(last.blk, last.raw, last.n, rot, getBox())); };
  rotBtn.onclick = () => { rot = (rot + 1) % 4; resnap(); refresh(); };
  const onKey = (e) => { if (active && (e.key === 'r' || e.key === 'R') && !e.repeat) { rot = (rot + 1) % 4; resnap(); refresh(); } };
  addEventListener('keydown', onKey);
  q('.km-clear').onclick = () => { if (store[getPiece()]) { store[getPiece()].marks = []; save(); rebuild(); } };

  // 저장 / 불러오기 (rev: 서버 기준 번호. 어긋나면 서버 내용으로 다시 불러온다)
  let timer = null;
  const noSave = () => { try { return sessionStorage.getItem('km_nosave') === '1'; } catch { return false; } };
  const load = () => fetch('/__marks').then((r) => r.json()).then((d) => {
    rev = d.rev || 0; for (const k of Object.keys(store)) delete store[k];
    Object.assign(store, d.pieces || {}); rebuild();
  }).catch(() => {});
  function save() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (noSave()) { status = '저장 안 함(시험)'; refresh(); return; }
      const body = JSON.stringify({ rev, updated: new Date().toISOString(), unit: 'mm, 몰드 좌표(몰드 상자 기준). 표시한 것은 음각(네거티브). positive 는 맞닿는 조각에 자동으로 생기는 양각(포지티브). u 는 상자 안 0~1 위치, n 은 면 바깥 방향, dir 은 경첩의 좁은 쪽이 향하는 방향, rot 은 90° 단위 회전', pieces: store }, null, 1);
      fetch('/__marks', { method: 'POST', body }).then(async (r) => {
        if (r.status === 409) { status = '다른 화면에서 바뀜 · 다시 불러옴'; await load(); refresh(); return; }
        const d = await r.json(); rev = d.rev ?? rev; status = r.ok ? '저장됨' : '저장 실패'; refresh();
      }).catch(() => { status = '저장 실패'; refresh(); });
    }, 200);
    refresh();
  }
  load();

  // 저장된 표시를 조각 위에 그린다
  function rebuild() {
    glyphs.forEach((g) => g.parent?.remove(g)); glyphs = [];
    const entry = store[getPiece()];
    if (entry && active) for (const m of entry.marks) {
      const rotQ = (m.rot || 0) / 90, n = new THREE.Vector3(...m.n);
      const blk = getBlocks().find((b) => b.userData.name === m.block);
      if (blk) { const g = makeGlyph(m.type, 'groove', new THREE.Vector3(...m.p).multiplyScalar(MM), n, rotQ, 0xffffff, SCALE[getPiece()] ?? 1); blk.add(g); glyphs.push(g); }
      const pos = m.positive && getBlocks().find((b) => b.userData.name === m.positive.block);
      if (pos) { const g = makePositive(m.type, new THREE.Vector3(...m.positive.p).multiplyScalar(MM), n, rotQ, 0xb4b4b4, SCALE[getPiece()] ?? 1); pos.add(g); glyphs.push(g); }
    }
    refresh();
  }

  // 마우스 아래 면
  function pick(e) {
    const el = getEl(), cam = getCamera(), rect = el.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), cam);
    const faces = getBlocks().filter((b) => b.visible).map((b) => b.userData.face);
    const hit = ray.intersectObjects(faces, false)[0]; if (!hit) return null;
    const blk = hit.object.parent, n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (n.dot(ray.ray.direction) > 0) n.negate();
    const raw = blk.worldToLocal(hit.point.clone()), { p, rk } = solveEdge(blk, raw, n, rot, getBox());
    return { blk, raw, p, rk, n, mate: findMate(getBlocks(), blk, p, n, getBox()) };
  }
  // 미리보기: 클릭하면 놓일 모양
  function drawPreview() {
    preview?.parent?.remove(preview); preview?.userData.extra?.parent?.remove(preview.userData.extra); preview = null;
    if (!active || type === 'X' || !last) return;
    preview = new THREE.Group();
    preview.add(makeGlyph(type, 'groove', last.p, last.n, last.rk, last.mate ? 0x8a8a8a : 0xb05050, SCALE[getPiece()] ?? 1));
    last.blk.add(preview);
    if (last.mate) { const g = makePositive(type, last.p, last.n, last.rk, 0x6a6a6a, SCALE[getPiece()] ?? 1); last.mate.add(g); preview.userData.extra = g; }
  }
  const onMove = (e) => {
    if (!active || e.buttons) return;
    last = pick(e); refresh();
  };
  const elInit = () => { const el = getEl(); if (el && !el._km) { el._km = 1; el.addEventListener('pointermove', onMove); } };
  elInit();

  // 클릭: 면에 표시하거나(일자/W) 가까운 표시를 지운다
  function click(e) {
    const h = pick(e); if (!h) return;
    const { blk, p, n, mate, rk } = h, piece = getPiece(), bx = getBox(), entry = (store[piece] ||= { box: bx, marks: [] });
    entry.box = bx;
    if (type === 'X') {
      let best = -1, bd = 0.014;
      entry.marks.forEach((m, i) => { if (m.block !== blk.userData.name) return; const d = p.distanceTo(new THREE.Vector3(...m.p).multiplyScalar(MM)); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) entry.marks.splice(best, 1);
    } else {
      if (!mate) { status = '맞닿는 조각이 없는 면이에요 (바깥 면이거나 모델과 닿는 안쪽 면)'; refresh(); return; }
      const r = (v) => Math.round(v * 100) / 100, lo = bx.lo, dim = bx.dim, mm = p.clone().multiplyScalar(1 / MM);
      const { b } = frame(n, rk), f = faceName(n);
      entry.marks.push({
        block: blk.userData.name, type, polarity: 'negative', face: f.kind, faceAxis: f.axis, rot: rk * 90,
        positive: { block: mate.userData.name, p: [r(mm.x), r(mm.y), r(mm.z)], n: [r(-n.x), r(-n.y), r(-n.z)] },
        p: [r(mm.x), r(mm.y), r(mm.z)], n: [r(n.x), r(n.y), r(n.z)], dir: [r(b.x), r(b.y), r(b.z)],
        u: [r((mm.x - lo[0]) / dim[0]), r((mm.y - lo[1]) / dim[1]), r((mm.z - lo[2]) / dim[2])],
      });
    }
    save(); rebuild();
  }
  refresh();
  return { get active() { return active; }, click, rebuild, dispose() { clearTimeout(timer); removeEventListener('keydown', onKey); const el = getEl(); if (el) { el.style.cursor = ''; el.removeEventListener('pointermove', onMove); el._km = 0; } } };
}
