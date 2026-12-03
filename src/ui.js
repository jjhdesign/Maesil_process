// 패널 부품. 각 단계가 이걸로 패널을 채운다.
const h = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const CHEV = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M1.5 3.5 5 7l3.5-3.5"/></svg>';

export function section(parent) {
  const s = h('div', 'sec');
  parent.appendChild(s);
  return s;
}

// 라벨 + 값 한 줄
export function row(parent, label, unit = '') {
  const r = h('div', 'row', `<span class="lb">${label}</span><span class="vl"><b></b>${unit ? `<span class="u">${unit}</span>` : ''}</span>`);
  parent.appendChild(r);
  const b = r.querySelector('b');
  b.style.fontWeight = 400;
  let last;
  return { el: r, set(v) { if (v !== last) { b.textContent = v; last = v; } } };
}

// 큰 숫자 + 눈금 막대
export function meter(parent, label, unit = '') {
  const m = h('div', 'meter', `<div class="top"><span class="lb">${label}</span><span class="vl"><b></b>${unit ? `<span class="u">${unit}</span>` : ''}</span></div><div class="track"><div class="fill"></div><div class="knob"></div></div>`);
  parent.appendChild(m);
  const b = m.querySelector('b'), fill = m.querySelector('.fill'), knob = m.querySelector('.knob');
  b.style.fontWeight = 400;
  return {
    el: m,
    set(t, text) {
      const p = `${(Math.max(0, Math.min(1, t)) * 100).toFixed(2)}%`;
      fill.style.width = p; knob.style.left = p;
      b.textContent = text;
    },
  };
}

// 드롭다운. items: [{ value, text, no?, disabled? }]
export function dropdown(parent, items, value, onChange) {
  const d = h('div', 'dd');
  const btn = h('button', 'dd-btn');
  const list = h('div', 'dd-list');
  d.append(btn, list);
  parent.appendChild(d);
  const render = () => {
    const cur = items.find((i) => i.value === value);
    btn.innerHTML = `${cur.no ? `<span class="no">${cur.no}</span>` : ''}<span class="tx">${cur.text}</span>${CHEV}`;
    list.innerHTML = '';
    for (const it of items) {
      const b = h('button', `dd-item${it.value === value ? ' on' : ''}`, `${it.no ? `<span class="no">${it.no}</span>` : ''}<span class="tx">${it.text}</span>`);
      b.disabled = !!it.disabled;
      b.onclick = (e) => { e.stopPropagation(); closeAll(); if (it.value !== value) { value = it.value; render(); onChange(value); } };
      list.appendChild(b);
    }
  };
  // 목록은 패널(overflow 숨김 + 흐림 효과) 밖, body 에 띄운다. 패널 높이와 상관없이 잘리지 않는다.
  //   넓은 화면: 버튼 아래로 / 좁은 화면: 아래 시트 위로 (모달처럼)
  const place = () => {
    const r = btn.getBoundingClientRect(), s = list.style;
    s.left = s.right = s.top = s.bottom = s.width = '';
    if (innerWidth > 720) {
      s.left = `${r.left}px`; s.width = `${r.width}px`; s.top = `${r.bottom + 6}px`;
      s.maxHeight = `${Math.min(440, innerHeight - r.bottom - 16)}px`;
    } else {
      const pr = (btn.closest('#panel') || btn).getBoundingClientRect();
      s.left = s.right = '12px'; s.bottom = `${innerHeight - pr.top + 8}px`;
      s.maxHeight = `${Math.min(innerHeight * 0.6, pr.top - 16)}px`;
    }
  };
  const close = () => { d.classList.remove('open'); list.classList.remove('pop'); list.remove(); if (openDD === close) openDD = null; };
  btn.onclick = (e) => {
    e.stopPropagation();
    const wasOpen = d.classList.contains('open');
    closeAll();
    if (wasOpen) return;
    document.body.appendChild(list); list.classList.add('pop'); place();
    d.classList.add('open'); openDD = close;
  };
  render();
  return { el: d, set(v) { value = v; render(); } };
}
let openDD = null;
function closeAll() { openDD?.(); }
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.dd, .dd-list')) closeAll(); });
addEventListener('resize', () => closeAll());

// 단계 표시 (화면에서는 숨겨져 있다. style.css .segs)
export function segments(parent, labels) {
  const s = h('div', 'segs');
  const spans = labels.map((l) => { const x = h('span', '', l); s.appendChild(x); return x; });
  parent.appendChild(s);
  return { set(i) { spans.forEach((x, k) => { x.classList.toggle('on', k === i); x.classList.toggle('done', k < i); }); } };
}

// 단계를 마쳤을 때 단계들이 홀드 버튼에 붙이는 라벨 (모바일에서는 이때 '다음' 버튼으로 바뀐다)
const DONE_LABELS = new Set(['완성', '처음부터', '다시', '다시 쌓기']);

// 누르고 있는 동안 진행하는 버튼. 스페이스바도 같은 역할.
export function holdButton(parent, label) {
  parent.classList.add('act');
  const b = h('button', 'hold', `<div class="bar"></div><div class="tx"><span></span><i>HOLD</i></div>`);
  const hint = h('div', 'hint');
  parent.append(b, hint);
  const bar = b.querySelector('.bar'), tx = b.querySelector('.tx span');
  tx.textContent = label;
  const state = { down: false };
  // 모바일 전용: 단계가 끝나(라벨이 DONE_LABELS 중 하나) 다음 단계가 있으면, 홀드 버튼이 '다음 →' 버튼으로 바뀐다.
  //   바뀐 동안은 눌러도 홀드로 치지 않고(리셋·재생 방지), 탭하면 다음 단계로 간다 (main.js 가 maesil-next 를 받는다)
  const mqM = matchMedia('(max-width: 720px)');
  let enabled = true, curLabel = label, nextMode = false;
  const sync = () => {
    const want = mqM.matches && DONE_LABELS.has(curLabel) && !!document.body.dataset.hasNext;
    if (want !== nextMode) {
      nextMode = want; b.classList.toggle('next', want);
      state.down = false; b.classList.remove('active');
      tx.textContent = want ? '다음 →' : curLabel;
      if (want) bar.style.width = '0%';
    }
    b.disabled = nextMode ? false : !enabled;
  };
  mqM.addEventListener('change', sync);
  b.addEventListener('click', () => { if (nextMode) window.dispatchEvent(new Event('maesil-next')); });
  let hit = false;   // 눌린 적이 있는지 (홀드가 아니라 한 번 클릭으로 쓰는 단계용)
  const on = (e) => { if (b.disabled || nextMode) return; e.preventDefault(); state.down = true; hit = true; b.classList.add('active'); };
  const off = () => { state.down = false; b.classList.remove('active'); };
  b.addEventListener('pointerdown', (e) => { b.setPointerCapture?.(e.pointerId); on(e); });
  b.addEventListener('pointerup', off);
  b.addEventListener('pointercancel', off);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  // 스페이스바 = 홀드. 다른 버튼(드롭다운·이전/다음·테마)에 포커스가 남아 있어도 그 버튼이 같이 눌리지 않게 막는다
  const kd = (e) => {
    if (e.code !== 'Space') return;
    e.preventDefault();
    if (!e.repeat) { document.activeElement?.blur?.(); on(e); }
  };
  const ku = (e) => { if (e.code === 'Space') { e.preventDefault(); off(); } };
  // 홀드 중에 엔터를 같이 누르고 있으면 3배속 (진행 단계마다 hold.dt(dt) 로 시간을 곱한다)
  let turbo = false;
  const kdE = (e) => { if (e.code === 'Enter' || e.code === 'NumpadEnter') { turbo = true; if (state.down) e.preventDefault(); } };
  const kuE = (e) => { if (e.code === 'Enter' || e.code === 'NumpadEnter') turbo = false; };
  window.addEventListener('keydown', kdE); window.addEventListener('keyup', kuE);
  // 엔터를 빠르게 두 번 누르면 지금 장면의 애니메이션을 끝으로 건너뛴다 (단계가 hold.onSkip(fn) 으로 건너뛰는 법을 등록)
  let skipFn = null, lastEnter = 0;
  const kdSkip = (e) => {
    if ((e.code !== 'Enter' && e.code !== 'NumpadEnter') || e.repeat || b.disabled) return;
    const now = performance.now();
    if (now - lastEnter < 400) { lastEnter = 0; skipFn?.(); } else lastEnter = now;
  };
  window.addEventListener('keydown', kdSkip);
  // 모바일: 화면을 짧게 세 번 연속 톡톡톡 누르면 같은 건너뛰기 (버튼·메뉴·헤더·링크 위의 탭은 세지 않는다)
  let tapDown = null, taps = [];
  const tdn = (e) => { tapDown = (e.pointerType === 'touch' || (e.pointerType === 'mouse' && innerWidth <= 720)) && !e.target.closest('.hold, .dd, .dd-list, .top-nav, .p-handle, button, a') ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() } : null; };
  const tup = (e) => {
    if (!tapDown || e.pointerId !== tapDown.id) return;
    const d = tapDown; tapDown = null; const now = performance.now();
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12 || now - d.t > 300 || b.disabled) { taps = []; return; }   // 끌거나 오래 누른 건 탭이 아니다
    taps = taps.filter((x) => now - x < 450); taps.push(now);   // 탭과 탭 사이 0.45초 이내
    if (taps.length >= 3) { taps = []; skipFn?.(); }
  };
  window.addEventListener('pointerdown', tdn); window.addEventListener('pointerup', tup);
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  const onBlur = () => { off(); turbo = false; }; window.addEventListener('blur', onBlur);   // 누른 채 창을 벗어나 keyup 을 놓쳐도 홀드가 계속 눌린 채로 남지 않게
  let prev = false;
  return {
    get down() { return state.down && !b.disabled; },
    onSkip(fn) { skipFn = fn; },
    // 진행 속도: 홀드 중 엔터를 같이 누르면 3배
    dt(dt) { return state.down && turbo ? dt * 3 : dt; },
    // 이번 프레임에 새로 눌렸는지 (프레임마다 한 번 호출)
    pressed() { const d = state.down && !b.disabled; const r = d && !prev; prev = d; return r; },
    // 마지막 호출 이후 한 번이라도 눌렸는지 (아주 짧은 클릭도 놓치지 않음)
    clicked() { const r = hit; hit = false; return r; },
    progress(t) { if (!nextMode) bar.style.width = `${Math.max(0, Math.min(1, t)) * 100}%`; },
    label(t) { curLabel = t; sync(); if (!nextMode) tx.textContent = t; },
    hint(t) { hint.textContent = t; },
    enable(v) { enabled = !!v; if (!v) off(); sync(); },
    dispose() { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('keydown', kdE); window.removeEventListener('keydown', kdSkip); window.removeEventListener('pointerdown', tdn); window.removeEventListener('pointerup', tup); window.removeEventListener('keyup', kuE); window.removeEventListener('blur', onBlur); mqM.removeEventListener('change', sync); },
  };
}

export const fmtTime = (min) => {
  const m = Math.floor(min), s = Math.floor((min - m) * 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
