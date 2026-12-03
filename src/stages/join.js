// 06 접합 — 정한 순서대로 파츠를 끌어다 붙인다. 붙은 자리에는 이음매가 남는다.
import * as THREE from 'three';
import { getRenderer } from '../renderer.js';
import config from '../config.js';
import { section, row, meter, holdButton } from '../ui.js';
import { load } from '../data.js';
import { pieceLines, lineUniforms } from '../lines.js';

// 접합 순서 (작가가 실제로 붙인 순서)
export const STEPS = [
  { label: '머리 1 + 머리 2', move: ['head_1'], to: 'head_2' },
  { label: '몸통 + 앞발 · 뒷발', move: ['foot_f', 'foot_b'], to: 'body' },
  { label: '머리 + 몸통', move: ['head_1', 'head_2'], to: 'body' },
  { label: '꼬리 상단 + 하단', move: ['tail_l'], to: 'tail_u' },
  { label: '꼬리 + 몸통', move: ['tail_u', 'tail_l'], to: 'body' },
  { label: '날개 R · L', move: ['wing_r', 'wing_l'], to: 'body' },
];
// 처음에 흩어져 있는 위치 (조립 위치에서 얼마나 떨어져 있는지, m)
const SPREAD = {
  body: [0, 0, 0], foot_f: [0, -0.045, 0], foot_b: [0, -0.045, 0],
  head_2: [-0.08, 0.02, 0], head_1: [-0.09, 0.075, 0],
  tail_u: [0.1, 0.02, 0], tail_l: [0.1, -0.015, 0],
  wing_r: [0, 0.05, -0.09], wing_l: [0, 0.05, 0.09],
};
const NAMES = Object.keys(SPREAD);

// 단계 k 의 진행 t 에서 파츠마다 떨어진 정도
export function offsets(k, t) {
  const off = Object.fromEntries(NAMES.map((n) => [n, new THREE.Vector3(...SPREAD[n])]));
  for (let i = 0; i < STEPS.length && i <= k; i++) {
    const s = STEPS[i], f = i < k ? 1 : t;
    if (f <= 0) continue;
    const target = off[s.to].clone();
    for (const m of s.move) off[m].lerp(target, f);
  }
  return off;
}

export function mount(stageEl, body) {
  stageEl.classList.add('grab');
  const renderer = getRenderer();
  const ac = new AbortController();
  stageEl.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.005, 10);
  const world = new THREE.Group(); world.position.set(0, -0.11, 0); scene.add(world);

  // 패널
  const s1 = section(body);
  const mt = meter(s1, '진행');
  const s2 = section(body);
  const stepRows = STEPS.map((s, i) => row(s2, `${i + 1}  ${s.label}`));
  const s3 = section(body);
  const hold = holdButton(s3, '붙이기');

  const U = lineUniforms();
  let groups = null, seams = [], arrow = null;
  let k = 0, t = 0, flash = 0;
  hold.onSkip(() => { k = STEPS.length; t = 0; flash = 1; });   // 엔터 두 번: 끝으로

  load().then((d) => {
    if (disposed) return;
    groups = {};
    for (const n of NAMES) {
      const g = new THREE.Group();
      const lines = pieceLines(d, d.meshMeta.pieces[n].index, U);
      g.add(lines); g.userData.lines = lines;
      // 가운데 (화살표 위치)
      const p = d.meshMeta.pieces[n];
      g.userData.center = new THREE.Vector3(...p.min.map((x, i) => (x + p.max[i]) / 2));
      world.add(g); groups[n] = g;
    }
    // 이음매: 붙는 쪽 파츠에 달아 같이 움직이게
    const S = d.seams, byStep = STEPS.map(() => ({}));
    const pairOwner = [['head_1'], ['foot_f', 'foot_b'], ['head_2'], ['tail_l'], ['tail_u', 'tail_l'], ['wing_r', 'wing_l']];
    for (let i = 0; i < S.length / 10; i++) {
      const o = i * 10, step = S[o + 9];
      const p = new THREE.Vector3(S[o], S[o + 1], S[o + 2]);
      // 어느 파츠의 이음매인지: 그 단계에서 움직이는 파츠 중 가장 가까운 것
      let best = pairOwner[step][0], bd = 1e9;
      for (const n of pairOwner[step]) { const dd = p.distanceTo(groups[n].userData.center); if (dd < bd) { bd = dd; best = n; } }
      (byStep[step][best] ||= []).push(S[o], S[o + 1], S[o + 2], S[o + 3], S[o + 4], S[o + 5]);
    }
    seams = byStep.map((m, step) => Object.entries(m).map(([n, pos]) => {
      const ls = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)),
        new THREE.LineBasicMaterial({ color: 0xffffff }));
      ls.renderOrder = 3; ls.visible = false; groups[n].add(ls); return ls;
    }));
    // 화살표
    arrow = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(18), 3)),
      new THREE.LineBasicMaterial({ color: 0xffffff }));
    arrow.renderOrder = 5; world.add(arrow);
    resize();
  });

  // 끌기: 지금 붙일 파츠가 가야 하는 방향으로 끌면 붙고, 아니면 회전
  let yaw = 0.55, pitch = 0.3, idle = 0, dist = 1, drag = null;
  const el = renderer.domElement;
  const moveInfo = () => { // 지금 단계에서 움직이는 방향(화면)과 거리
    if (!groups || k >= STEPS.length) return null;
    const s = STEPS[k], o0 = offsets(k, 0), o1 = offsets(k, 1);
    const from = o0[s.move[0]], to = o1[s.move[0]];
    const c = groups[s.move[0]].userData.center;
    const a = c.clone().add(from), b = c.clone().add(to);
    world.updateMatrixWorld();
    const pa = a.applyMatrix4(world.matrixWorld).project(camera), pb = b.applyMatrix4(world.matrixWorld).project(camera);
    const v = new THREE.Vector2((pb.x - pa.x) * el.clientWidth / 2, -(pb.y - pa.y) * el.clientHeight / 2);
    const px = v.length(); return px < 2 ? null : { v: v.divideScalar(px), px };
  };
  el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, sx: 0, sy: 0, mode: null }; el.setPointerCapture(e.pointerId); idle = 0; }, { signal: ac.signal });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    const mi = moveInfo();
    if (!drag.mode) {
      drag.sx += dx; drag.sy += dy;
      if (Math.hypot(drag.sx, drag.sy) < 6) return;
      const along = mi ? Math.abs(drag.sx * mi.v.x + drag.sy * mi.v.y) / Math.hypot(drag.sx, drag.sy) : 0;
      drag.mode = along > 0.45 ? 'move' : 'rotate';
    }
    if (drag.mode === 'move' && mi) t = Math.max(0, Math.min(1, t + (dx * mi.v.x + dy * mi.v.y) / mi.px));
    else { yaw -= dx * 0.005; pitch = Math.max(-0.3, Math.min(1.2, pitch + dy * 0.004)); }
  }, { signal: ac.signal });
  const up = () => { drag = null; };
  el.addEventListener('pointerup', up, { signal: ac.signal }); el.addEventListener('pointercancel', up, { signal: ac.signal });

  const wide = () => innerWidth > 720;
  function resize() {
    const w = stageEl.clientWidth, h = stageEl.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, wide() ? 170 : 0, 0, w, h);
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = tanV * camera.aspect * (wide() ? (w - 340) / w : 1);
    dist = Math.max(0.44 / (2 * tanV), 0.6 / (2 * tanH));
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  const easeOut = (x) => 1 - (1 - x) ** 3;
  let last = performance.now(), raf, disposed = false;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now; idle += dt;
    if (!drag && idle > 2.5) yaw += dt * 0.1;
    camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(0, 0, 0);

    if (groups) {
      const N = STEPS.length;
      if (hold.pressed() && k >= N) { k = 0; t = 0; }
      if (hold.down && k < N) t = Math.min(1, t + hold.dt(dt) / 1.1);
      if (k < N && t >= 1) { k++; t = 0; flash = 1; }
      flash = Math.max(0, flash - dt * 1.2);
      const off = offsets(k, easeOut(t));
      // 몸통에 붙은 파츠는 밝게, 아직 떨어진 파츠는 흐리게, 지금 움직이는 파츠는 가장 밝게
      const moving = k < N ? STEPS[k].move : [];
      for (const n of NAMES) {
        const g = groups[n]; g.position.copy(off[n]);
        const attached = off[n].lengthSq() < 1e-10;
        const b = moving.includes(n) ? 1 : attached ? 0.9 : 0.45;
        g.userData.lines.userData.setBrightness(b, 0.12 * b);
        g.userData.lines.userData.update(camera);
      }
      seams.forEach((list, i) => list.forEach((ls) => {
        ls.visible = i < k;
        ls.material.color.setScalar(i === k - 1 ? 0.6 + 0.4 * flash : 0.6);
      }));
      // 화살표: 움직일 파츠에서 붙을 자리 쪽으로
      arrow.visible = k < N;
      if (arrow.visible) {
        const s = STEPS[k], o1 = offsets(k, 1)[s.move[0]];
        const c = groups[s.move[0]].userData.center.clone().add(off[s.move[0]]);
        const dir = o1.clone().sub(off[s.move[0]]);
        const len = Math.min(dir.length(), 0.05);
        if (len > 0.004) {
          dir.normalize();
          const tip = c.clone().addScaledVector(dir, len), base = c.clone().addScaledVector(dir, len * 0.25);
          const side = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
          const hd = 0.008, back = tip.clone().addScaledVector(dir, -hd);
          const pts = [base, tip, tip, back.clone().addScaledVector(side, hd * 0.7), tip, back.clone().addScaledVector(side, -hd * 0.7)];
          const arr = arrow.geometry.attributes.position.array;
          pts.forEach((p, i) => { arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z; });
          arrow.geometry.attributes.position.needsUpdate = true;
          arrow.material.color.setScalar(0.55 + 0.45 * Math.sin(now / 180));
        } else arrow.visible = false;
      }
      // 패널
      mt.set((k + t) / N, `${Math.min(k, N)} / ${N}`);
      stepRows.forEach((r, i) => {
        r.set(i < k ? '완료' : i === k ? '지금' : '');
        r.el.style.opacity = i <= k ? 1 : 0.45;
      });
      hold.progress(k >= N ? 1 : t);
      if (k >= N) { hold.label('처음부터'); hold.hint(''); }
      else { hold.label(`붙이기 · ${STEPS[k].label}`); hold.hint('누르고 있거나 붙일 쪽으로 끌기'); }
    }
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  mount.cleanup = () => {
    disposed = true; ac.abort(); cancelAnimationFrame(raf); removeEventListener('resize', resize); hold.dispose();
    scene.traverse((o) => { o.material?.dispose(); });
  };
}
export function unmount() { mount.cleanup?.(); }
