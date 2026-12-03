// 04 이장 주입 — 석고 몰드 단면. 붓고(주입) → 기다리면 벽이 생기고(착육) → 뒤집어 남은 이장을 빼낸다(배출).
import config from '../config.js';
import { section, row, meter, dropdown, segments, holdButton, fmtTime } from '../ui.js';
import { load } from '../data.js';

const NS = 'http://www.w3.org/2000/svg';
// 이장으로 뜬 파츠 (발은 제외)
// 솔리드 캐스팅(속이 꽉 참): 이장을 따라내지 않는다 -> 붓고 굳히기까지만
const SOLID = ['foot_f', 'foot_b'];
const PARTS = Object.keys(config.moulds).map((k) => ({ value: k, text: config.pieces[k] }));
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
};
const ringsD = (rings) => rings.map((r) => `M${r.map((p) => `${p[0]},${p[1]}`).join('L')}Z`).join('');
const hatch = (b, gap, angle) => { // b = [x0,y0,x1,y1], angle: 0 가로, 45 사선
  let d = '';
  const [x0, y0, x1, y1] = b;
  if (angle === 0) { for (let y = y0; y <= y1; y += gap) d += `M${x0},${y}H${x1}`; return d; }
  const w = x1 - x0, h = y1 - y0;
  for (let k = -h; k <= w; k += gap) d += `M${x0 + k},${y0}L${x0 + k + h},${y1}`;
  return d;
};

export function mount(stageEl, body) {
  const svg = el('svg', { preserveAspectRatio: 'xMidYMid meet' });
  stageEl.appendChild(svg);
  stageEl.classList.add('grab');
  const fit = () => { svg.style.right = innerWidth > 720 ? '340px' : '0'; };
  fit(); addEventListener('resize', fit);

  // 패널
  const s1 = section(body);
  let partKey = PARTS[0].value;
  dropdown(s1, PARTS, partKey, (v) => { partKey = v; build(); reset(); });
  const segs = segments(s1, ['주입', '착육', '배출']);
  const segEls = [...s1.querySelector('.segs').children];
  const mt = meter(s1, '수위', '%');
  const s2 = section(body);
  const rWait = row(s2, '착육 시간'); rWait.set(fmtTime(config.slip.waitMinutes));
  const [w0, w1] = config.slip.wallMm;
  const rWall = row(s2, '벽 두께', 'mm'); rWall.set(`${w0}–${w1}`);
  const rArea = row(s2, '단면적', 'mm²');
  const s3 = section(body);
  const hold = holdButton(s3, '붓기');

  let data = null, P = null, nodes = null;
  // 상태
  let phase = 0, fill = 0, elapsed = 0, angle = 0, drain = 1, done = false, flipBack = false;
  const isSolid = () => SOLID.includes(partKey);
  hold.onSkip(() => {   // 엔터 두 번: 중간 단계를 전부 건너뛰고 맨 끝(다 비우고 원위치한 상태)으로
    phase = 2; fill = 1; elapsed = config.slip.waitByPiece?.[partKey] ?? config.slip.waitMinutes;
    angle = 0; drain = 0; done = true; flipBack = false;
  });
  function reset() { phase = 0; fill = 0; elapsed = 0; angle = 0; drain = 1; done = false; flipBack = false; }

  function build() {
    if (!data) return;
    P = data[partKey];
    segEls[2].style.display = isSolid() ? 'none' : ''; segEls[1].textContent = isSolid() ? '굳히기' : '착육';
    rWall.set(isSolid() ? '전체' : `${w0}–${w1}`);
    const wu = rWall.el.querySelector('.u'); if (wu) wu.style.display = isSolid() ? 'none' : '';
    rWait.set(fmtTime(config.slip.waitByPiece?.[partKey] ?? config.slip.waitMinutes));
    svg.innerHTML = '';
    const [bx0, by0, bx1, by1] = P.block;
    const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
    const pad = Math.max(bx1 - bx0, by1 - by0) * 0.42;
    // 회전해도 잘리지 않게 대각선 기준 여백
    const R = Math.hypot(bx1 - bx0, by1 - by0) / 2 + pad * 0.35;
    svg.setAttribute('viewBox', `${cx - R} ${-cy - R} ${R * 2} ${R * 2}`);
    const defs = el('defs', {}, svg);
    const flip = el('g', { transform: 'scale(1,-1)' }, svg);
    const world = el('g', {}, flip);
    const S = { 'vector-effect': 'non-scaling-stroke', fill: 'none', stroke: '#fff' };
    const big = [bx0 - 2, by0 - 2, bx1 + 2, by1 + 2];

    el('clipPath', { id: 'c-plaster' }, defs).appendChild(el('path', { d: `M${bx0},${by0}H${bx1}V${by1}H${bx0}Z${ringsD(P.liquid)}`, 'clip-rule': 'evenodd' }));
    el('clipPath', { id: 'c-liquid' }, defs).appendChild(el('path', { d: ringsD(P.liquid) }));
    const levelRect = el('rect', { x: bx0 - 5, width: bx1 - bx0 + 10, y: by0, height: 0 });
    el('clipPath', { id: 'c-level' }, defs).appendChild(levelRect);
    const wallPath = el('path', { 'clip-rule': 'evenodd' });
    el('clipPath', { id: 'c-wall' }, defs).appendChild(wallPath);

    // 석고: 옅은 사선
    el('path', { d: hatch(big, 3.2, 45), ...S, 'stroke-opacity': 0.16, 'stroke-width': 1, 'clip-path': 'url(#c-plaster)' }, world);
    el('rect', { x: bx0, y: by0, width: bx1 - bx0, height: by1 - by0, ...S, 'stroke-width': 1.2 }, world);
    // 이장: 가로선, 몰드 안 + 수위 아래
    const slipG = el('g', { 'clip-path': 'url(#c-liquid)' }, world);
    el('path', { d: hatch(big, 1.1, 0), ...S, 'stroke-opacity': 0.5, 'stroke-width': 1, 'clip-path': 'url(#c-level)' }, slipG);
    // 벽(착육): 촘촘한 사선
    const wallHatch = el('path', { d: hatch(big, 0.75, 45), ...S, 'stroke-opacity': 0.95, 'stroke-width': 1, 'clip-path': 'url(#c-wall)' }, world);
    const innerLine = el('path', { ...S, 'stroke-width': 1, 'stroke-dasharray': '3 3', 'stroke-opacity': 0.8 }, world);
    // 빈 공간의 윤곽
    el('path', { d: ringsD(P.liquid), ...S, 'stroke-width': 1.2 }, world);
    // 붓는 줄기 / 빠지는 줄기
    const [hx, hr] = P.hole;
    // 줄기는 빈 공간과 몰드 바깥에서만 보이게 (석고를 뚫고 지나가지 않게)
    const out = Math.max(bx1 - bx0, by1 - by0) * 3;
    el('clipPath', { id: 'c-stream' }, defs).appendChild(el('path', {
      d: `M${bx0 - out},${by0 - out}H${bx1 + out}V${by1 + out}H${bx0 - out}Z M${bx0},${by0}H${bx1}V${by1}H${bx0}Z ${ringsD(P.liquid)}`, 'clip-rule': 'evenodd' }));
    const stream = el('path', { ...S, 'stroke-width': 1, 'clip-path': 'url(#c-stream)' }, world);
    nodes = { wallHatch, world, levelRect, wallPath, innerLine, stream, cx, cy, hx, hr, by0, by1, bx0, bx1 };
    rArea.set(P.area.toFixed(0));
  }

  load().then((d) => { if (!disposed) { data = d.slip; build(); } });

  // 드래그로도 뒤집을 수 있다 (배출 단계)
  let drag = null;
  svg.addEventListener('pointerdown', (e) => { if (phase === 2 && !done) { drag = e.clientX; svg.setPointerCapture(e.pointerId); } });
  svg.addEventListener('pointermove', (e) => {
    if (drag == null) return;
    angle = Math.max(0, Math.min(180, angle + (e.clientX - drag) * 0.6)); drag = e.clientX;
  });
  const up = () => { drag = null; };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);

  let raf, last = performance.now(), t = 0, disposed = false;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    if (!nodes) return;
    const C = { ...config.slip, waitMinutes: config.slip.waitByPiece?.[partKey] ?? config.slip.waitMinutes };
    const justPressed = hold.pressed();
    const top = nodes.by1, bottom = P.cavityBottom, span = top - bottom;

    if (phase === 0) {
      if (hold.down) fill = Math.min(1, fill + hold.dt(dt) / C.pourSeconds);
      if (fill >= 1) phase = 1;
    } else if (phase === 1) {
      elapsed = Math.min(C.waitMinutes, elapsed + dt / C.secondsPerMinute);
      if (elapsed >= C.waitMinutes) { phase = 2; if (isSolid()) done = true; }
    } else if (phase === 2) {
      if (!done) {
        if (hold.down) angle = Math.min(180, angle + hold.dt(dt) * 140);
        else if (drag == null && angle < 150) angle = Math.max(0, angle - dt * 60);
        if (angle >= 150) { drain = Math.max(0, drain - dt / 2.2); if (drag == null) angle = Math.min(180, angle + dt * 90); }
        if (drain <= 0) { done = true; flipBack = true; }
      } else if (flipBack) {
        angle = Math.max(0, angle - dt * 100);
        if (angle <= 0) flipBack = false;
      }
      if (done && !flipBack && justPressed) reset();
      if (isSolid() && justPressed) reset();
    }

    // 벽 두께: 착육 시간의 제곱근에 비례해 자람 (최종값은 범위 가운데)
    const wallFinal = (C.wallMm[0] + C.wallMm[1]) / 2;
    const tw = phase === 0 ? 0 : wallFinal * Math.sqrt(elapsed / C.waitMinutes);
    const step = P.walls.reduce((a, w) => (Math.abs(w.t - tw) < Math.abs(a.t - tw) ? w : a));
    // 벽 영역(주입구 자리는 뚫려 있음)
    if (isSolid()) { // 솔리드: 이장 전체가 안쪽까지 서서히 굳는다
      nodes.wallPath.setAttribute('d', phase === 0 ? '' : ringsD(P.liquid));
      nodes.wallHatch.setAttribute('stroke-opacity', 0.95 * (phase === 0 ? 0 : elapsed / C.waitMinutes));
      nodes.innerLine.setAttribute('d', '');
    } else {
      nodes.wallHatch.setAttribute('stroke-opacity', 0.95);
      nodes.wallPath.setAttribute('d', step.t > 0 ? ringsD(step.rings) : '');
      nodes.innerLine.setAttribute('d', step.t > 0 && !done ? ringsD(step.rings) : '');
    }

    // 이장 영역: 바로 서 있을 때는 아래부터, 뒤집혔을 때는 주입구 쪽(몰드 위)에 모여서 빠진다
    const lr = nodes.levelRect;
    if (phase === 0 || phase === 1) {
      const lv = bottom + fill * span;
      lr.setAttribute('y', nodes.by0 - 5); lr.setAttribute('height', Math.max(0, lv - nodes.by0 + 5));
    } else {
      const hgt = drain * (span + 5);
      lr.setAttribute('y', top - hgt + 5 - 5); lr.setAttribute('height', hgt);
      if (drain <= 0) lr.setAttribute('height', 0);
    }

    // 줄기
    const { hx, hr } = nodes;
    let sd = '';
    if (phase === 0 && hold.down) {
      const lv = bottom + fill * span, y0 = top + 60;
      for (const o of [-1.2, 0, 1.2]) sd += `M${hx + o},${y0}L${hx + o},${lv}`;
    } else if (phase === 2 && angle >= 150 && drain > 0) {
      const y0 = top, len = 40 + Math.sin(t * 20) * 2;
      for (const o of [-1.4, 0, 1.4]) sd += `M${hx + o * drain},${y0}L${hx + o * drain},${y0 + len}`;
    }
    nodes.stream.setAttribute('d', sd);
    nodes.world.setAttribute('transform', `rotate(${angle} ${nodes.cx} ${nodes.cy})`);

    // 패널
    segs.set(isSolid() ? (phase === 2 ? 2 : phase) : done ? 3 : phase);
    const lb = mt.el.querySelector('.lb'), u = mt.el.querySelector('.u');
    if (phase === 0) { lb.textContent = '수위'; u.textContent = '%'; mt.set(fill, (fill * 100).toFixed(0)); }
    else if (phase === 1) { lb.textContent = '경과'; u.textContent = `/ ${fmtTime(C.waitMinutes)}`; mt.set(elapsed / C.waitMinutes, fmtTime(elapsed)); }
    else if (isSolid()) { lb.textContent = '경과'; u.textContent = `/ ${fmtTime(C.waitMinutes)}`; mt.set(1, fmtTime(C.waitMinutes)); }
    else { lb.textContent = '배출'; u.textContent = '%'; mt.set(1 - drain, ((1 - drain) * 100).toFixed(0)); }

    if (phase === 0) { hold.enable(true); hold.label('붓기'); hold.progress(fill); hold.hint('누르고 있으면 이장이 들어가요'); }
    else if (phase === 1) { hold.enable(false); hold.label(isSolid() ? '굳는 중' : '기다리는 중'); hold.progress(elapsed / C.waitMinutes); hold.hint(`실제 1분을 ${C.secondsPerMinute}초로`); }
    else if (isSolid()) { hold.enable(true); hold.label('처음부터'); hold.progress(0); hold.hint(''); }
    else if (!done) { hold.enable(true); hold.label('뒤집기'); hold.progress(angle / 180); hold.hint('누르거나 옆으로 끌어서 뒤집기'); }
    else { hold.enable(!flipBack); hold.label('처음부터'); hold.progress(0); hold.hint(''); }
  }
  raf = requestAnimationFrame(frame);

  mount.cleanup = () => { disposed = true; cancelAnimationFrame(raf); removeEventListener('resize', fit); hold.dispose(); };
}
export function unmount() { mount.cleanup?.(); }
