import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource/ibm-plex-mono/400.css';
import './style.css';
import config from './config.js';
import { dropdown } from './ui.js';
import * as intro from './stages/intro.js';
import * as print from './stages/print.js';
import * as slip from './stages/slip.js';
import { create as mouldStage } from './stages/mould.js';
import * as join from './stages/join.js';
import * as model from './stages/model2.js';
import { create as kilnStage } from './stages/kiln.js';
import * as outro from './stages/outro.js';

const modules = { intro, model, print, slip, mould: mouldStage('close'), demould: mouldStage('open'), join, bisque: kilnStage('bisque'), glaze: kilnStage('glaze'), outro };
const stageEl = document.getElementById('stage');
const panel = document.getElementById('panel');
panel.innerHTML = `<div class="p-handle"></div><div class="p-head"></div><div class="p-body"></div>
  <div class="p-foot"><button class="prev"><span class="ar">←</span><span class="tx">이전</span></button><button class="next"><span class="tx">다음</span><span class="ar">→</span></button></div>`;
const head = panel.querySelector('.p-head'), body = panel.querySelector('.p-body');
const prevBtn = panel.querySelector('.prev'), nextBtn = panel.querySelector('.next');
prevBtn.setAttribute('aria-label', '이전 단계'); nextBtn.setAttribute('aria-label', '다음 단계');

// 모바일 바텀시트: 핸들을 아래로 쓸거나 누르면 접혀서 단계 선택 + 홀드 버튼만 남고, 위로 쓸면 펼쳐진다 (style.css .sheet-min)
const handle = panel.querySelector('.p-handle');
let hy = null;
handle.addEventListener('pointerdown', (e) => { hy = e.clientY; handle.setPointerCapture(e.pointerId); });
handle.addEventListener('pointerup', (e) => {
  if (hy == null) return;
  const dy = e.clientY - hy; hy = null;
  document.body.classList.toggle('sheet-min', Math.abs(dy) < 8 ? !document.body.classList.contains('sheet-min') : dy > 0);
});
handle.addEventListener('pointercancel', () => { hy = null; });

const COMPACT = new Set(['intro', 'outro']);
// 패널 높이를 CSS 변수로 알려 무대가 그만큼 비켜 서게 하고, 단계가 크기를 다시 재도록 resize 를 보낸다
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--sheet', `${panel.offsetHeight}px`);
  window.dispatchEvent(new Event('resize'));
}).observe(panel);

const ready = config.stages.filter((s) => s.ready);
let current = null, active = null;

const picker = dropdown(head,
  config.stages.map((s) => ({ value: s.id, no: s.no, text: s.name, disabled: !s.ready })),
  ready[0].id, (id) => go(id));

// 화이트 모드 전환 (패널 맨 위 단계 선택 옆). 선택은 기억한다. 무대는 CSS filter 로 뒤집힘 (style.css)
const themeBtn = document.createElement('button');
themeBtn.className = 'theme-btn';
const ICON = {
  sun: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>',
  moon: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"><path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8z"/></svg>',
};
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  themeBtn.innerHTML = t === 'light' ? ICON.moon : ICON.sun;   // 누르면 갈 모드의 아이콘
  themeBtn.setAttribute('aria-label', t === 'light' ? '다크 모드로' : '화이트 모드로');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#ffffff' : '#000000');
  try { localStorage.setItem('maesil-theme', t); } catch {}
}
themeBtn.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'));
head.appendChild(themeBtn);

// 좁은 화면: 이전/다음을 바닥 줄에서 빼서 화면 맨 위 양쪽 끝(헤더)으로 쪼개 올린다. 넓은 화면은 패널 바닥 줄 그대로
const foot = panel.querySelector('.p-foot'), mq = matchMedia('(max-width: 720px)');
const topNav = document.createElement('div'); topNav.className = 'top-nav';
const topR = document.createElement('div'); topR.className = 'top-r';   // 오른쪽 세로 묶음: 다음 아래에 테마 전환
const topTitle = document.createElement('div'); topTitle.className = 'top-title'; topTitle.innerHTML = '<span>PARADOX of <i>LOVE</i></span>';   // flex 라 공백이 사라지지 않게 한 겹 감싼다   // 모바일 헤더 가운데 작품 제목
topNav.append(prevBtn, topTitle, topR); document.body.appendChild(topNav);
function placeNav() {
  if (mq.matches) { topNav.prepend(prevBtn); topR.append(nextBtn, themeBtn); }
  else { foot.append(prevBtn, nextBtn); head.appendChild(themeBtn); }
}
mq.addEventListener('change', placeNav); placeNav();
let saved = null; try { saved = localStorage.getItem('maesil-theme'); } catch {}
applyTheme(new URLSearchParams(location.search).get('theme') || saved || 'dark');

function go(id) {
  if (active) active.unmount();
  stageEl.innerHTML = ''; body.innerHTML = ''; stageEl.className = '';
  current = id;
  // 인트로·전시는 화면을 넓게 쓴다: 좁은 화면에서 아래 패널을 단계 선택·버튼·진행도만 남기고 낮춘다 (style.css .compact)
  document.body.classList.toggle('compact', COMPACT.has(id));
  document.body.dataset.stage = id;   // 단계별 CSS (인트로에서는 헤더 제목을 숨김)
  picker.set(id);
  prevBtn.disabled = !step(-1);
  nextBtn.disabled = !step(1);
  document.body.dataset.hasNext = step(1) ? '1' : '';   // 홀드 버튼이 '다음'으로 바뀔 수 있는지 (ui.js)
  active = modules[id];
  active.mount(stageEl, body);
  const u = new URL(location.href); u.hash = id; history.replaceState(null, '', u);
}
// 보관용(archived) 단계는 건너뛰고 이전/다음 단계를 찾는다
function step(dir) {
  for (let i = ready.findIndex((s) => s.id === current) + dir; i >= 0 && i < ready.length; i += dir) if (!ready[i].archived) return ready[i].id;
  return null;
}
prevBtn.onclick = () => { const id = step(-1); if (id) go(id); };
nextBtn.onclick = () => { const id = step(1); if (id) go(id); };

// 키보드: ← → 로 이전/다음 단계. 전시에서 캡션을 읽는 중에는 ← → 가 페이지 넘김이라 양보한다 (body.dataset.reading)
window.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || document.body.dataset.reading || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const id = step(e.key === 'ArrowRight' ? 1 : -1);
  if (id) { e.preventDefault(); go(id); }
});

// 단계 안에서 다른 단계로 보낼 때 (전시의 '처음으로')
window.addEventListener('maesil-next', () => { const id = step(1); if (id) go(id); });
window.addEventListener('maesil-go', (e) => { if (ready.some((s) => s.id === e.detail)) go(e.detail); });

const fromHash =location.hash.slice(1);
go(ready.some((s) => s.id === fromHash) ? fromHash : ready[0].id);
