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

// 단계 표시
export function segments(parent, labels) {
  const s = h('div', 'segs');
  const spans = labels.map((l) => { const x = h('span', '', l); s.appendChild(x); return x; });
  parent.appendChild(s);
  return { set(i) { spans.forEach((x, k) => { x.classList.toggle('on', k === i); x.classList.toggle('done', k < i); }); } };
}

// 누르고 있는 동안 진행하는 버튼. 스페이스바도 같은 역할.
export function holdButton(parent, label) {
  parent.classList.add('act');
  const b = h('button', 'hold', `<div class="bar"></div><div class="tx"><span></span><i>HOLD</i></div>`);
  const hint = h('div', 'hint');
  parent.append(b, hint);
  const bar = b.querySelector('.bar'), tx = b.querySelector('.tx span');
  tx.textContent = label;
  const state = { down: false };
  let hit = false;   // 눌린 적이 있는지 (홀드가 아니라 한 번 클릭으로 쓰는 단계용)
  const on = (e) => { if (b.disabled) return; e.preventDefault(); state.down = true; hit = true; b.classList.add('active'); };
  const off = () => { state.down = false; b.classList.remove('active'); };
  b.addEventListener('pointerdown', (e) => { b.setPointerCapture?.(e.pointerId); on(e); });
  b.addEventListener('pointerup', off);
  b.addEventListener('pointercancel', off);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  const kd = (e) => { if (e.code === 'Space' && !e.repeat) on(e); };
  const ku = (e) => { if (e.code === 'Space') off(); };
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  let prev = false;
  return {
    get down() { return state.down && !b.disabled; },
    // 이번 프레임에 새로 눌렸는지 (프레임마다 한 번 호출)
    pressed() { const d = state.down && !b.disabled; const r = d && !prev; prev = d; return r; },
    // 마지막 호출 이후 한 번이라도 눌렸는지 (아주 짧은 클릭도 놓치지 않음)
    clicked() { const r = hit; hit = false; return r; },
    progress(t) { bar.style.width = `${Math.max(0, Math.min(1, t)) * 100}%`; },
    label(t) { tx.textContent = t; },
    hint(t) { hint.textContent = t; },
    enable(v) { b.disabled = !v; if (!v) off(); },
    dispose() { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); },
  };
}

export const fmtTime = (min) => {
  const m = Math.floor(min), s = Math.floor((min - m) * 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
