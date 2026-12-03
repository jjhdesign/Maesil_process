// 03 몰드 / 05 탈형 — 같은 석고 몰드를 두 방향으로.
//   close(몰드): 출력물 둘레로 몰드 조각을 하나씩 맞춰 닫는다. 누르고 있거나 끌어서.
//   open(탈형): 이장이 굳은 몰드에서 조각을 옆으로 끌어 하나씩 빼면 파츠가 드러난다.
import * as THREE from 'three';
import { getRenderer } from '../renderer.js';
import config from '../config.js';
import SPEC from '../moulds.js';
import { section, row, meter, dropdown, holdButton } from '../ui.js';
import { load } from '../data.js';
import { pieceLines, lineUniforms, matrixFrom } from '../lines.js';
import { createKeyMarker, makeGlyph, makePositive, carveEdgeLines, SCALE } from '../keymark.js'; // [임시] 경첩 표시 도구

const MM = 0.001;
const KEY_TOOL = false; // 경첩 표시 도구 UI 켜기/끄기
const keyGlyphs = []; // 영구 경첩 선 (임시 표시 도구가 켜져 있으면 숨김)

export function create(mode) {
  const closing = mode === 'close';
  let cleanup = null;

  function mount(stageEl, body) {
    stageEl.classList.add('grab');
    const renderer = getRenderer();
    const ac = new AbortController(); // 렌더러를 돌려 쓰니 이 단계에서 단 이벤트는 나갈 때 뗀다
    stageEl.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.005, 10);
    const world = new THREE.Group(); scene.add(world);

    // 패널
    const names = Object.keys(config.moulds);
    let cur = names[0];
    const s1 = section(body);
    dropdown(s1, names.map((k) => ({ value: k, text: config.pieces[k] })), cur, (v) => { cur = v; build(); });
    const mt = meter(s1, closing ? '맞춘 조각' : '뺀 조각');
    const s2 = section(body);
    const rSplit = row(s2, '나눈 방향'); rSplit.el.classList.add('wrap');
    const rPour = row(s2, '주입구'); rPour.el.classList.add('wrap');
    const s3 = section(body);
    const hold = holdButton(s3, closing ? '맞추기' : '빼기');
    let curBox = { lo: [0, 0, 0], dim: [1, 1, 1] };
    // [임시] 경첩 위치 표시 도구. 화면에서는 숨겨 둔다. 다시 쓰려면 KEY_TOOL 을 true 로 (표시 데이터 tools/key_marks.json, 서버 vite.config.js 는 그대로 남아 있음)
    const km = KEY_TOOL ? createKeyMarker({
      section: section(body), getEl: () => renderer.domElement, getCamera: () => camera, getBlocks: () => blocks, getPiece: () => cur, getBox: () => curBox,
    }) : { active: false, click() {}, rebuild() {}, dispose() {} };

    let data = null, all = null, blocks = [], master = null, hole = null;
    const U = lineUniforms();
    let k = 0, t = 0; // k: 끝난 조각 수, t: 지금 조각의 진행(0~1)
  hold.onSkip(() => { if (km.active) return; k = blocks.length; t = 0; if (!closing) trim = 1; });   // 엔터 두 번: 끝으로
    let size = 0.1;

    function clear() {
      for (const o of [...world.children]) { world.remove(o); o.traverse((x) => { x.material?.dispose(); if (x.geometry && x.geometry.index == null) x.geometry.dispose(); }); }
      blocks = [];
    }
    function build() {
      if (!data) return;
      clear();
      const info = data.pieces[cur];
      const lo = info.box[0].map((x) => x * MM), hi = info.box[1].map((x) => x * MM);
      const dim = hi.map((x, i) => x - lo[i]);
      const ctr = lo.map((x, i) => x + dim[i] / 2);
      curBox = { lo: info.box[0], dim: info.box[1].map((x, i) => x - info.box[0][i]) };
      size = Math.max(...dim);
      world.position.set(-ctr[0], -ctr[1], -ctr[2]);
      // 출력물(탈형에서는 이장으로 뜬 파츠): 조립 위치 데이터를 몰드 좌표로 옮긴다
      master = pieceLines(all, all.meshMeta.pieces[cur].index, U);
      master.matrixAutoUpdate = false; master.matrix.copy(matrixFrom(info.matrix));
      world.add(master);
      // 몰드 조각
      for (const sp of SPEC[cur]) {
        let poly = sp.poly;
        if (poly === 'gap') poly = info.gap.slice(0, -1).map(([x, y]) => [x, y < 0.2 ? 0 : y]);
        if (poly === 'notch') {
          // V 골: 왼쪽 아래 점에서 위쪽 점들을 거쳐 오른쪽 아래 점까지
          const gp = info.gap.slice(0, -1), n = gp.length;
          const bot = gp.map((p, i) => [p, i]).filter(([p]) => p[1] < 0.2).sort((a, b) => a[0][0] - b[0][0]);
          const iL = bot[0][1], iR = bot[bot.length - 1][1];
          const walk = (step) => { const out = []; for (let i = iL; ; i = (i + step + n) % n) { out.push(gp[i]); if (i === iR) break; } return out; };
          let path = walk(1);
          if (Math.max(...path.map((p) => p[1])) < Math.max(...walk(-1).map((p) => p[1]))) path = walk(-1);
          poly = [[0, 0], [path[0][0], 0], ...path.slice(1, -1), [path[path.length - 1][0], 0], [1, 0], [1, 1], [0, 1]];
        }
        // 축에 맞춰 단면 평면(x,y)과 밀어내는 방향(z)을 정한다
        const [ax, ay, az] = sp.axis === 'v' ? [0, 2, 1] : [0, 1, 2];
        const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(lo[ax] + x * dim[ax], lo[ay] + y * dim[ay])));
        const depth = (sp.range[1] - sp.range[0]) * dim[az];
        const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
        geo.translate(0, 0, lo[az] + sp.range[0] * dim[az]);
        if (sp.axis === 'v') geo.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1));
        const grp = new THREE.Group();
        const line = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 1), new THREE.LineBasicMaterial({ color: 0xffffff }));
        line.renderOrder = 4;
        const face = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false }));
        grp.add(face, line);
        const d = new THREE.Vector3(...sp.dir).normalize();
        geo.computeBoundingBox();
        const c = geo.boundingBox.getCenter(new THREE.Vector3());
        const L = size * 0.32, hd = L * 0.22;
        const side = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
        const tip = c.clone().addScaledVector(d, L * 1.4), base = c.clone().addScaledVector(d, L * 0.4);
        const back = tip.clone().addScaledVector(d, -hd);
        const ap = [base, tip, tip, back.clone().addScaledVector(side, hd * 0.7), tip, back.clone().addScaledVector(side, -hd * 0.7)].flatMap((p) => [p.x, p.y, p.z]);
        const arrow = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ap, 3)),
          new THREE.LineBasicMaterial({ color: 0xffffff }));
        arrow.renderOrder = 5;
        grp.add(arrow);
        grp.userData = { dir: d, name: sp.name, line, face, arrow, poly, axis: sp.axis, range: sp.range };
        world.add(grp);
        blocks.push(grp);
      }
      keyGlyphs.length = 0;
      // 경첩(키): 작가가 표시한 자리(public/models/keys.json). 표시한 조각에는 음각 홈, 맞닿는 조각에는 양각 돌기
      for (const kk of all.keys.pieces[cur]?.marks ?? []) {
        const n = new THREE.Vector3(...kk.n), rq = (kk.rot || 0) / 90, sc = SCALE[cur] ?? 1;
        const bn = blocks.find((b) => b.userData.name === kk.block), bp = blocks.find((b) => b.userData.name === kk.positive.block);
        const gs = [bn && [bn, makeGlyph(kk.type, 'groove', new THREE.Vector3(...kk.p).multiplyScalar(MM), n, rq, 0xffffff, sc)], bp && [bp, makePositive(kk.type, new THREE.Vector3(...kk.positive.p).multiplyScalar(MM), n, rq, 0xffffff, sc)]];
        for (const [blk, g] of gs.filter(Boolean)) { g.material.dispose(); g.material = blk.userData.line.material; g.renderOrder = blk.userData.line.renderOrder; blk.add(g); keyGlyphs.push(g); (blk.userData.keyGs ||= []).push(g); }
      }
      for (const blk of blocks) if (blk.userData.keyGs) carveEdgeLines(blk.userData.line, blk.userData.keyGs);
      // 주입구: 윗면의 동그라미 + 짧은 관
      const r = info.holeR * MM, hp = [];
      const [hx, hz] = info.hole.map((x) => x * MM), top = hi[1];
      const tubeBot = info.holeTop != null ? info.holeTop * MM - 0.0005 : top - 0.008; // 주입구 관은 반드시 모델 표면까지 내려와 닿는다
      for (let i = 0; i < 32; i++) {
        const a0 = (i / 32) * Math.PI * 2, a1 = ((i + 1) / 32) * Math.PI * 2;
        for (const y of [top + 0.0003 - tubeBot, 0]) hp.push(hx + Math.cos(a0) * r, y, hz + Math.sin(a0) * r, hx + Math.cos(a1) * r, y, hz + Math.sin(a1) * r);
      }
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; hp.push(hx + Math.cos(a) * r, top - tubeBot, hz + Math.sin(a) * r, hx + Math.cos(a) * r, 0, hz + Math.sin(a) * r); }
      hole = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)), new THREE.LineBasicMaterial({ color: 0xffffff }));
      hole.renderOrder = 4; hole.position.y = tubeBot; hole.userData.bot = tubeBot; // 바닥(모델 표면)을 기준으로 줄여서 자른다
      world.add(hole);
      const m = config.moulds[cur];
      rSplit.set(m.split); rPour.set(m.pour);
      k = 0; t = 0; trim = 0; resize(); km.rebuild();
    }

    load().then((d) => { if (disposed) return; data = d.mould; all = d; build(); });

    // 끌기: 탈형에서는 지금 조각을 빠지는 방향으로, 몰드에서는 제자리로. 빈 곳은 회전.
    let yaw = 0.7, pitch = 0.42, idle = 0, dist = 0.5, drag = null;
    const el = renderer.domElement;
    const screenDir = (blk) => { // 조각이 빠지는 방향의 화면 위 단위 벡터
      const p0 = new THREE.Vector3(0, 0, 0).applyMatrix4(world.matrixWorld).project(camera);
      const p1 = blk.userData.dir.clone().multiplyScalar(size * 0.5).applyMatrix4(world.matrixWorld).project(camera);
      const v = new THREE.Vector2((p1.x - p0.x) * el.clientWidth / 2, -(p1.y - p0.y) * el.clientHeight / 2);
      const len = v.length(); return len < 1e-3 ? null : { v: v.divideScalar(len), px: len };
    };
    // 한 번 끌 때 처음 몇 px 의 방향으로 정한다: 조각이 빠지는 방향과 비슷하면 조각을 움직이고, 아니면 회전
    el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, sx: 0, sy: 0, mode: null, total: 0 }; el.setPointerCapture(e.pointerId); idle = 0; }, { signal: ac.signal });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.total += Math.hypot(dx, dy);
      const blk = blocks[closing ? k : blocks.length - 1 - k];
      const sd = blk && k < blocks.length ? screenDir(blk) : null;
      if (!drag.mode) {
        drag.sx += dx; drag.sy += dy;
        if (Math.hypot(drag.sx, drag.sy) < 6) return;
        const along = sd ? Math.abs(drag.sx * sd.v.x + drag.sy * sd.v.y) / Math.hypot(drag.sx, drag.sy) : 0;
        drag.mode = along > 0.45 && !km.active ? 'move' : 'rotate';
      }
      if (drag.mode === 'move' && sd) {
        const along = (dx * sd.v.x + dy * sd.v.y) / (sd.px * 2.2); // 조각 크기의 두 배쯤 끌면 끝
        t = Math.max(0, Math.min(1, t + (closing ? -along : along)));
      } else {
        yaw -= dx * 0.005; pitch = Math.max(-0.2, Math.min(1.2, pitch + dy * 0.004));
      }
    }, { signal: ac.signal });
    const up = (e) => { if (drag && km.active && e.type === 'pointerup' && drag.total < 5) km.click(e); drag = null; };
    el.addEventListener('pointerup', up, { signal: ac.signal }); el.addEventListener('pointercancel', up, { signal: ac.signal });

    const wide = () => innerWidth > 720;
    function resize() {
      const w = stageEl.clientWidth, h = stageEl.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.setViewOffset(w, h, wide() ? 170 : 0, 0, w, h);
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const tanH = tanV * camera.aspect * (wide() ? (w - 340) / w : 1);
      dist = Math.max(size * 1.9 / (2 * tanV), size * 2.1 / (2 * tanH));
      camera.updateProjectionMatrix();
    }
    addEventListener('resize', resize); resize();

    let last = performance.now(), raf, disposed = false, trim = 0, wasDone = false; // trim: 탈형 뒤 주입구 정리 (0~1)
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000); last = now; idle += dt;
      for (const g of keyGlyphs) g.visible = !km.active;
    if (!drag && idle > 2.5 && !km.active) yaw += dt * 0.1;
      camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
      camera.lookAt(0, 0, 0);
      world.updateMatrixWorld();

      hold.enable(!km.active);
      if (blocks.length && km.active) { // [임시] 경첩 표시 모드: 조각을 펼쳐 맞닿는 면이 보이게 한다
        blocks.forEach((blk) => {
          blk.position.copy(blk.userData.dir).multiplyScalar(size * 0.5); blk.visible = true;
          blk.userData.line.material.color.setScalar(1); blk.userData.face.material.opacity = 0.07; blk.userData.arrow.visible = false;
        });
        master.userData.setBrightness(0.5, 0.08); hole.material.color.setScalar(0.5);
        mt.set(0, '표시 모드'); hold.progress(0); hold.label('표시 모드'); hold.hint('면을 클릭해 경첩 자리를 표시 · 드래그로 회전');
        master.userData.update(camera); renderer.render(scene, camera); return;
      }
      if (blocks.length) {
        const N = blocks.length;
        // 몰드: 맞출 순서대로 / 탈형: 반대 순서로
        const order = closing ? blocks : [...blocks].reverse();
        if (hold.pressed() && k >= N && (closing || trim >= 1)) { k = 0; t = 0; trim = 0; }
        if (hold.down && k < N) t = Math.min(1, t + hold.dt(dt) / 0.9);
        if (k < N && t >= 1) { k++; t = 0; }
        const far = size * 0.8;
        order.forEach((blk, i) => {
          // 0 = 제자리, 1 = 멀리
          let off;
          if (closing) off = i < k ? 0 : i === k ? 1 - easeOut(t) : 1;
          else off = i < k ? 1 : i === k ? easeIn(t) : 0;
          blk.position.copy(blk.userData.dir).multiplyScalar(off * far);
          const active = i === k;
          blk.userData.line.material.color.setScalar(closing ? (off > 0.99 ? 0.22 : active ? 1 : 0.7) : active ? 1 : 0.7);
          blk.userData.face.material.opacity = closing ? (off > 0.99 ? 0.015 : 0.05) : (off >= 1 ? 0 : 0.06);
          blk.visible = !(!closing && off >= 1);
          // 화살표: 탈형에서 지금 뺄 조각에만, 깜빡이듯
          blk.userData.arrow.visible = !closing && active && k < N;
          blk.userData.arrow.material.color.setScalar(0.55 + 0.45 * Math.sin(now / 180));
        });
        // 몰드 안: 몰드에서는 출력물이 처음부터 보이고, 탈형에서는 조각을 뺄수록 드러난다
        const reveal = closing ? 1 : 0.3 + 0.7 * ((k + t) / N);
        master.userData.setBrightness(reveal, 0.16 * reveal);
        // 탈형: 뽑은 직후 파츠에 붙어 나온 주입구(굳은 줄기)를 잘라 정리한다
        if (!closing && k >= N) trim = Math.min(1, trim + dt / 1.6);
        const cut = easeIn(Math.max(0, (trim - 0.25) / 0.75)); // 잠깐 두었다가 줄기가 위에서부터 사라진다
        hole.material.color.setScalar(closing ? (k >= N ? 1 : 0.3) : (k === 0 ? 1 : 0.3 + 0.7 * ((k + t) / N)));
        hole.scale.y = closing ? 1 : Math.max(0.0001, 1 - cut); hole.visible = closing || cut < 1;
        // 패널
        mt.set((k + t) / N, `${Math.min(k, N)} / ${N}`);
        const next = order[Math.min(k, N - 1)].userData.name.replace(/\s*[ㄱㄴ]$/, '');   // 조각 이름 끝의 ㄱ·ㄴ 은 데이터 구분용이라 화면에는 쓰지 않는다
        hold.progress(k >= N ? 1 : t);
        if (k >= N) { hold.label(closing || trim >= 1 ? '처음부터' : '주입구 정리'); hold.hint(''); hold.enable(closing || trim >= 1); }
        else { hold.label(`${closing ? '맞추기' : '빼기'} · ${next}`); hold.hint(closing ? '누르고 있거나 몰드 쪽으로 끌기' : '조각을 옆으로 끌어서 빼기'); }
      }
      if (master) master.userData.update(camera);
      renderer.render(scene, camera);
    }
    raf = requestAnimationFrame(frame);

    cleanup = () => { km.dispose(); disposed = true; ac.abort(); cancelAnimationFrame(raf); removeEventListener('resize', resize); hold.dispose(); clear(); };
  }
  const easeOut = (x) => 1 - (1 - x) ** 3;
  const easeIn = (x) => x * x;
  return { mount, unmount: () => cleanup?.() };
}
