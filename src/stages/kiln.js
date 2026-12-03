// 07 초벌 / 08 재벌 — 접합 자리를 다 정리한 한 덩어리 모델을 가마에 넣고 소성한 뒤, 꺼내서 사포질한다.
//   초벌: 가마에 넣기 → 850℃ → 꺼내기 → 사포질
//   재벌: 가마에 넣기 → 1250℃ 무유 → 꺼내기 → 다이아 사포 800방 → 1000방
// 가마: 새의 좌·우 벽에 열선, 뒤(꼬리 쪽) 벽에 경첩 문. 문이 열리면 모델이 밀려 들어가고, 소성 뒤에 다시 밀려 나온다.
// 크기: 몰드(=출력물) 크기를 1 로 볼 때, 건조 뒤 약 5%, 초벌 뒤 약 0.5% 더, 재벌 뒤 전체 12–13% 줄어든다.
//   점선은 몰드에서 막 나온 크기. 단계별 비율은 일반적인 예라 화면에 '약'으로 쓴다 (config.shrinkSplit).
// 사포질: 표면의 거친 결(짧은 선들)을 문지른 자리부터 지워진다. 실제보다 과장된 연출.
import * as THREE from 'three';
import { getRenderer } from '../renderer.js';
import config from '../config.js';
import { section, row, meter, segments, holdButton } from '../ui.js';
import { load } from '../data.js';
import { pieceLines, lineUniforms, decode } from '../lines.js';

const WHOLE = 9; // mesh.json 의 한 덩어리 모델 번호
// 사포질 완료 기준: 결의 70% 가 지워지면 (날개 안쪽처럼 손이 잘 안 닿는 곳이 있어서 100% 를 요구하지 않음)
const DONE = 0.7;

// 결(사포 자국) 선: 거칠기(attribute rough)만큼 밝게, 0 이면 안 보임. 자기 면에 가려 끊기지 않게 카메라 쪽으로 살짝 당긴다
const GRAIN_VS = `
attribute float rough; varying float vR;
void main() {
  vR = rough;
  vec4 w = modelMatrix * vec4(position, 1.0);
  w.xyz += normalize(cameraPosition - w.xyz) * 0.00035;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const GRAIN_FS = `
uniform float uGain; varying float vR;
void main() { if (vR < 0.02) discard; gl_FragColor = vec4(vec3(vR * uGain), 1.0); }`;

export function create(mode) {
  const glaze = mode === 'glaze';
  const F = config.firing, SP = config.shrinkSplit;
  const TMAX = glaze ? F.glazeC : F.bisqueC;
  const total = (config.shrinkPct[0] + config.shrinkPct[1]) / 200;          // 화면용 가운데 값
  const sDry = 1 - SP.dryingPct / 100, sBisque = sDry * (1 - SP.bisquePct / 100), sGlaze = 1 - total;
  const [scStart, scEnd] = glaze ? [sBisque, sGlaze] : [sDry, sBisque];              // 이 가마에서 시작·끝 크기
  // 사포질 단계: [이름, 결 길이(m), 결 밝기]
  const SAND = glaze
    ? [[F.finish[0].replace('다이아 사포 ', ''), 0.0011, 0.3], [F.finish[1].replace('다이아 사포 ', ''), 0.0006, 0.21]]
    : [['사포질', 0.0016, 0.35]];
  const NAMES = ['넣기', '소성', '꺼내기', ...SAND.map((s) => s[0])];
  let cleanup = null;

  function mount(stageEl, body) {
    const renderer = getRenderer();
    const ac = new AbortController();
    stageEl.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.005, 10);
    const world = new THREE.Group(); world.position.set(0, -0.1, 0); scene.add(world);
    const mover = new THREE.Group(); world.add(mover);   // 가마를 드나들 때 가로로 밀려 움직인다 (모델 + 점선)
    const model = new THREE.Group(); mover.add(model);
    const kiln = new THREE.Group(); world.add(kiln);

    // 패널
    const s1 = section(body);
    const segs = segments(s1, NAMES);
    const mt = meter(s1, '가마 온도', '℃');
    const s2 = section(body);
    row(s2, glaze ? '재벌' : '초벌').set(`${TMAX}℃${glaze ? ' · 무유' : ''}`);
    const rLen = row(s2, '작품 크기', 'mm');   // 가로 × 세로 × 높이
    if (glaze) row(s2, '수축률').set(`${config.shrinkPct[0]}–${config.shrinkPct[1]}%`);
    else row(s2, '초벌 수축').set(`약 ${SP.bisquePct}%`);
    if (glaze) { const r = row(s2, '마감'); r.el.classList.add('wrap'); r.set(F.finish.join(' → ')); }
    const s3 = section(body);
    const hold = holdButton(s3, '가마 켜기');

    // 사포 커서
    const brush = document.createElement('div');
    brush.style.cssText = 'position:fixed;width:84px;height:84px;margin:-42px 0 0 -42px;border:1px solid var(--fg);border-radius:50%;pointer-events:none;display:none;z-index:3';
    document.body.appendChild(brush);

    const U = lineUniforms();
    let whole = null, ghost = null, elements = null, grain = null, glow = null, rays = null, rayBase = null;
    const kilnMats = [];
    let dimsMm = [...config.model.sizeMm], XOUT = 0.45, door = null, doorMat = null;
    const el = renderer.domElement;

    load().then((d) => {
      if (disposed) return;
      whole = pieceLines(d, WHOLE, U); model.add(whole);
      // 몰드에서 막 나온 크기: 점선
      const L = d.lines, pos = [];
      for (let i = 0; i < L.length / 8; i++) { const o = i * 8; if (L[o + 7] !== WHOLE) continue; pos.push(L[o], L[o + 1], L[o + 2], L[o + 3], L[o + 4], L[o + 5]); }
      ghost = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)),
        new THREE.LineDashedMaterial({ color: 0x4a4a4a, dashSize: 0.002, gapSize: 0.002, depthTest: false }));
      ghost.computeLineDistances(); ghost.renderOrder = 0; mover.add(ghost);
      // 가마: 바닥 선반, 벽, 좌·우(새의 몸 양옆) 벽의 열선, 뒤(꼬리 쪽, +x) 벽의 경첩 문
      const p = d.meshMeta.pieces[d.meshMeta.order[WHOLE]];
      dimsMm = [0, 1, 2].map((i) => (p.max[i] - p.min[i]) * 1000);   // [x, y, z] mm
      const box = new THREE.Box3(new THREE.Vector3(...p.min), new THREE.Vector3(...p.max));
      box.expandByScalar(0.02); box.min.y = -0.004;
      const { min: a, max: b } = box, k = [];
      const rect = (y) => [a.x, y, a.z, b.x, y, a.z, b.x, y, a.z, b.x, y, b.z, b.x, y, b.z, a.x, y, b.z, a.x, y, b.z, a.x, y, a.z];
      k.push(...rect(a.y), ...rect(b.y));
      for (const [x, z] of [[a.x, a.z], [b.x, a.z], [b.x, b.z], [a.x, b.z]]) k.push(x, a.y, z, x, b.y, z);
      const shell = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(k, 3)),
        new THREE.LineBasicMaterial({ color: 0x2e2e2e }));
      kiln.add(shell); kilnMats.push([shell.material, 0.18]);
      // 열선: 좌·우 벽(z 양쪽)에 가로로 지그재그, 4줄
      const e = [], rows = 4, zig = 16;
      for (const z of [a.z + 0.003, b.z - 0.003]) for (let r = 0; r < rows; r++) {
        const y = a.y + (b.y - a.y) * (0.2 + 0.6 * r / (rows - 1));
        for (let i = 0; i < zig; i++) {
          const x0 = a.x + (b.x - a.x) * (0.08 + 0.84 * i / zig), x1 = a.x + (b.x - a.x) * (0.08 + 0.84 * (i + 1) / zig);
          e.push(x0, y + (i % 2 ? 0.003 : -0.003), z, x1, y + (i % 2 ? -0.003 : 0.003), z);
        }
      }
      elements = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(e, 3)),
        new THREE.LineBasicMaterial({ color: 0x333333 }));
      kiln.add(elements);
      // 열선이 달아오른 모습: 굵어 보이게 겹쳐 그린 선 + 열선에서 안쪽으로 뻗는 짧은 열기 선
      const ge = [];
      for (const dy of [-0.0014, 0.0014]) for (let i = 0; i < e.length; i += 3) ge.push(e[i], e[i + 1] + dy, e[i + 2]);
      glow = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ge, 3)), new THREE.LineBasicMaterial({ color: 0x000000 }));
      kiln.add(glow);
      rayBase = []; const zc = (a.z + b.z) / 2;
      for (let i = 0; i < e.length; i += 12) { const z = e[i + 2]; rayBase.push([e[i + 3], e[i + 4], z, z < zc ? 1 : -1, i]); }
      rays = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(rayBase.length * 6), 3)), new THREE.LineBasicMaterial({ color: 0x000000 }));
      rays.frustumCulled = false; kiln.add(rays);
      // 문: 뒤 벽(+x)을 덮는 판. 경첩은 z 가 작은 쪽 모서리의 세로축, 열리면 바깥(+x)으로 젖혀진다
      const W = b.z - a.z, Hh = b.y - a.y, pt = [];
      const quad = (z0, z1, y0, y1) => pt.push(0, y0, z0, 0, y0, z1, 0, y0, z1, 0, y1, z1, 0, y1, z1, 0, y1, z0, 0, y1, z0, 0, y0, z0);
      quad(0.004, W - 0.004, 0.004, Hh - 0.004);   // 문 테두리
      quad(0.016, W - 0.016, 0.016, Hh - 0.016);   // 안쪽 틀
      for (const y of [Hh * 0.2, Hh * 0.8]) pt.push(0, y, -0.004, 0, y, 0.012);                         // 경첩
      pt.push(0, Hh * 0.38, W - 0.03, 0, Hh * 0.62, W - 0.03, 0, Hh * 0.38, W - 0.036, 0, Hh * 0.62, W - 0.036); // 손잡이
      doorMat = new THREE.LineBasicMaterial({ color: 0x555555 });
      door = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pt, 3)), doorMat);
      door.position.set(b.x, a.y, a.z); kiln.add(door); kilnMats.push([doorMat, 0.33]);
      XOUT = (b.x - a.x) + 0.07; // 모델이 가마 밖(문 바깥)에 완전히 나오는 거리
      // 사포 자국: 표면에 고르게 흩뿌린 짧은 선
      grain = makeGrain(d, SAND[0][1]);
      grain.mesh.material.uniforms.uGain.value = SAND[0][2];
      model.add(grain.mesh);
      resize();
    });

    function makeGrain(d, len) {
      const { V, F: Fi } = decode(d, WHOLE);
      const nf = Fi.length / 3;
      // 면적에 비례해 점을 고른다
      const area = new Float64Array(nf); let tot = 0;
      const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), T = new THREE.Vector3();
      for (let f = 0; f < nf; f++) {
        A.fromArray(V, Fi[f * 3] * 3); B.fromArray(V, Fi[f * 3 + 1] * 3); C.fromArray(V, Fi[f * 3 + 2] * 3);
        tot += B.sub(A).cross(C.sub(A)).length() / 2; area[f] = tot;
      }
      const COUNT = 9000, pos = new Float32Array(COUNT * 6), centers = new Float32Array(COUNT * 3);
      for (let i = 0; i < COUNT; i++) {
        const r = Math.random() * tot; let lo = 0, hi = nf - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (area[m] < r) lo = m + 1; else hi = m; }
        A.fromArray(V, Fi[lo * 3] * 3); B.fromArray(V, Fi[lo * 3 + 1] * 3); C.fromArray(V, Fi[lo * 3 + 2] * 3);
        let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
        const P = A.clone().addScaledVector(B.clone().sub(A), u).addScaledVector(C.clone().sub(A), v);
        N.copy(B).sub(A).cross(C.clone().sub(A)).normalize();
        T.copy(B).sub(A).normalize().applyAxisAngle(N, Math.random() * Math.PI);  // 면 위의 아무 방향
        const h = len * (0.6 + Math.random() * 0.8) / 2;
        pos.set([P.x - T.x * h, P.y - T.y * h, P.z - T.z * h, P.x + T.x * h, P.y + T.y * h, P.z + T.z * h], i * 6);
        centers.set([P.x, P.y, P.z], i * 3);
      }
      const rough = new Float32Array(COUNT * 2).fill(1);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const ra = new THREE.BufferAttribute(rough, 1); ra.setUsage(THREE.DynamicDrawUsage); g.setAttribute('rough', ra);
      const mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({ vertexShader: GRAIN_VS, fragmentShader: GRAIN_FS, uniforms: { uGain: { value: 0.9 } } }));
      mesh.renderOrder = 3; mesh.frustumCulled = false;
      return { mesh, centers, rough, attr: ra, count: COUNT, sum: COUNT };
    }
    function resetGrain(len, gain) { // 다음 사포 단계: 더 고운 결로 다시 덮는다
      const g = grain.mesh.geometry.attributes.position.array, c = grain.centers;
      for (let i = 0; i < grain.count; i++) {
        const x = g[i * 6 + 3] - g[i * 6], y = g[i * 6 + 4] - g[i * 6 + 1], z = g[i * 6 + 5] - g[i * 6 + 2];
        const l = Math.hypot(x, y, z) || 1, h = len * (0.6 + Math.random() * 0.8) / 2;
        g.set([c[i * 3] - x / l * h, c[i * 3 + 1] - y / l * h, c[i * 3 + 2] - z / l * h, c[i * 3] + x / l * h, c[i * 3 + 1] + y / l * h, c[i * 3 + 2] + z / l * h], i * 6);
      }
      grain.mesh.geometry.attributes.position.needsUpdate = true;
      grain.rough.fill(1); grain.sum = grain.count; grain.attr.needsUpdate = true;
      grain.mesh.material.uniforms.uGain.value = gain;
    }
    // 화면 위치 (x, y) 둘레를 문지르면 그 근처 결이 줄어든다
    const tmp = new THREE.Vector3();
    function sandAt(x, y, amount) {
      if (!grain) return;
      const rect = el.getBoundingClientRect(), R = 42;
      mover.updateMatrixWorld(true);
      const M = model.matrixWorld;
      let sum = 0;
      for (let i = 0; i < grain.count; i++) {
        let r = grain.rough[i * 2];
        if (r > 0) {
          tmp.fromArray(grain.centers, i * 3).applyMatrix4(M).project(camera);
          const sx = (tmp.x + 1) / 2 * rect.width + rect.left, sy = (1 - tmp.y) / 2 * rect.height + rect.top;
          const dd = Math.hypot(sx - x, sy - y);
          if (dd < R && tmp.z < 1) { r = Math.max(0, r - amount * (1 - dd / R)); grain.rough[i * 2] = grain.rough[i * 2 + 1] = r; }
        }
        sum += r;
      }
      grain.sum = sum; grain.attr.needsUpdate = true;
    }

    // 끌기: 소성·꺼내기 단계에서는 회전, 사포질 단계에서는 문지르기
    let yaw = 0.55, pitch = 0.25, idle = 0, dist = 1, drag = null;
    const sanding = () => phase >= 3 && phase < NAMES.length;
    el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); idle = 0; }, { signal: ac.signal });
    el.addEventListener('pointermove', (e) => {
      if (sanding()) { brush.dataset.hover = '1'; brush.style.display = 'block'; brush.style.left = `${e.clientX}px`; brush.style.top = `${e.clientY}px`; }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY };
      if (sanding()) sandAt(e.clientX, e.clientY, Math.min(0.6, Math.hypot(dx, dy) * 0.02));
      else { yaw -= dx * 0.005; pitch = Math.max(-0.3, Math.min(1.2, pitch + dy * 0.004)); }
    }, { signal: ac.signal });
    el.addEventListener('pointerleave', () => { brush.dataset.hover = ''; brush.style.display = 'none'; }, { signal: ac.signal });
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
      dist = Math.max(0.42 / (2 * tanV), 0.6 / (2 * tanH));
      camera.updateProjectionMatrix();
    }
    addEventListener('resize', resize); resize();

    // phase 0 넣기, 1 소성(올리고 식힘), 2 꺼내기, 3.. 사포 단계, NAMES.length 끝
    let phase = 0, loadP = 0, heat = 0, cool = 0, out = 0, auto = 0;
    hold.onSkip(() => {   // 엔터 두 번: 중간 단계를 전부 건너뛰고 맨 끝(사포질까지 끝난 상태)으로
      if (phase >= NAMES.length) return;
      loadP = 1; heat = 1; cool = 1; out = 1; phase = NAMES.length;
      if (grain) { grain.rough.fill(0); grain.sum = 0; grain.attr.needsUpdate = true; }
      brush.style.display = 'none';
    });
    const easeInOut = (x) => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
    const seg = (x, a, b) => THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);

    let last = performance.now(), raf, disposed = false, camX = 0;
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000); last = now; idle += dt;
      if (!drag && idle > 2.5 && !sanding()) yaw += dt * 0.1;
      if (sanding() && !drag) yaw += dt * 0.04;

      const justPressed = hold.pressed();
      const progress = grain ? 1 - grain.sum / grain.count : 0;
      if (phase === 0) {            // 넣기: 문이 열리고 → 모델이 밀려 들어가고 → 문이 닫힌다
        if (hold.down) loadP = Math.min(1, loadP + hold.dt(dt) / 3.6);
        if (loadP >= 1) phase = 1;
      } else if (phase === 1) {     // 소성
        if (heat < 1) { if (hold.down) heat = Math.min(1, heat + hold.dt(dt) / 4); }
        else { cool = Math.min(1, cool + dt / 1.6); if (cool >= 1) phase = 2; }
      } else if (phase === 2) {     // 꺼내기: 문이 열리고 → 모델이 밀려 나온다
        if (hold.down) out = Math.min(1, out + hold.dt(dt) / 3.6);
        if (out >= 1) phase = 3;
      } else if (sanding()) {
        // 누르고 있으면 결 전체가 고르게 옅어진다 (약 3초). 사포 커서가 모델 위를 오가며 보여준다
        if (hold.down && grain) {
          auto += dt;
          let sum = 0;
          for (let i = 0; i < grain.count; i++) {
            const r = Math.max(0, grain.rough[i * 2] - dt * (0.22 + 0.2 * ((i * 0.618) % 1)));
            grain.rough[i * 2] = grain.rough[i * 2 + 1] = r; sum += r;
          }
          grain.sum = sum; grain.attr.needsUpdate = true;
          const r = el.getBoundingClientRect(), cx = r.left + r.width * (wide() ? 0.38 : 0.5), cy = r.top + r.height * 0.55;
          brush.style.display = 'block';
          brush.style.left = `${cx + Math.sin(auto * 3.1) * r.width * 0.18}px`;
          brush.style.top = `${cy + Math.sin(auto * 4.3) * r.height * 0.12}px`;
        }
        if (progress >= DONE) {
          phase++;
          if (sanding()) resetGrain(SAND[phase - 3][1], SAND[phase - 3][2]);
          else { grain.rough.fill(0); grain.sum = 0; grain.attr.needsUpdate = true; brush.style.display = 'none'; }
        }
      } else if (justPressed) { // 처음부터
        phase = 0; loadP = 0; heat = 0; cool = 0; out = 0;
        resetGrain(SAND[0][1], SAND[0][2]);
      }
      if (!sanding() || (!hold.down && !drag && brush.dataset.hover !== '1')) brush.style.display = 'none';

      // 문 각도와 모델의 가로 위치 (가마 바깥 = XOUT)
      let doorOpen = 0, off = 0;
      if (phase === 0) { doorOpen = easeInOut(seg(loadP, 0, 0.3)) * (1 - easeInOut(seg(loadP, 0.8, 1))); off = XOUT * (1 - easeInOut(seg(loadP, 0.3, 0.8))); }
      else if (phase >= 2) { doorOpen = easeInOut(seg(out, 0, 0.25)); off = XOUT * easeInOut(seg(out, 0.25, 0.8)); }
      if (door) door.rotation.y = doorOpen * 1.95;
      mover.position.x = off;

      // 카메라: 모델이 가마 밖에 있을 때는 둘 다 보이게 물러나고, 사포 단계에서는 모델을 가운데에 둔다
      const tx = phase === 0 ? off * 0.5 : phase === 1 ? 0 : off;
      const zoomF = 1 + 0.32 * (phase === 0 ? off / XOUT : phase === 2 ? Math.sin(Math.PI * off / XOUT) : 0);
      camX += (tx - camX) * (1 - Math.exp(-dt * 8));
      const dd = dist * zoomF;
      camera.position.set(camX + Math.sin(yaw) * Math.cos(pitch) * dd, Math.sin(pitch) * dd, Math.cos(yaw) * Math.cos(pitch) * dd);
      camera.lookAt(camX, 0, 0);

      const T = phase === 1 ? (heat < 1 ? heat : 1 - cool) : 0;
      // 크기: 높은 온도에서 대부분 줄어든다
      const k = phase === 1 ? THREE.MathUtils.smoothstep(heat, 0.55, 1) : phase >= 2 ? 1 : 0;
      const sc = scStart + (scEnd - scStart) * k;
      model.scale.setScalar(sc);
      // 꺼낸 뒤에는 가마를 흐리게 (모델에 시선이 가도록)
      const dim = phase >= 2 ? 1 - 0.55 * easeInOut(seg(out, 0.5, 1)) : 1;
      for (const [m, base] of kilnMats) m.color.setScalar(base * dim);
      if (elements) {
        const flick = 0.9 + 0.1 * Math.sin(now / 90) * Math.sin(now / 230); // 불이 일렁이듯 미세하게
        elements.material.color.setScalar((0.18 + 0.82 * Math.min(1, T * 1.15) * flick) * dim);
        glow.visible = rays.visible = T > 0.03;
        glow.material.color.setScalar(0.75 * T * flick * dim);
        rays.material.color.setScalar(0.85 * T * flick * dim);
        const ra = rays.geometry.attributes.position.array;
        rayBase.forEach(([x, y, z, sg], i) => { const L = T * (0.004 + 0.012 * (0.5 + 0.5 * Math.sin(now / 260 + i * 1.7))); ra.set([x, y, z, x, y, z + sg * L], i * 6); });
        rays.geometry.attributes.position.needsUpdate = true;
      }
      if (whole) { whole.userData.setBrightness(0.85 + 0.15 * T, 0.12); whole.userData.update(camera); }
      if (grain) grain.mesh.visible = phase < NAMES.length;
      // 수축 비교 점선: 불을 올리기 시작하면 나타나 줄어드는 것과 함께 보이고, 문 밖으로 나오면 사라진다
      if (ghost) {
        const gf = phase >= 3 ? 0 : phase === 0 ? 0 : phase === 1 ? seg(heat, 0.05, 0.35) : phase === 2 ? 1 - easeInOut(seg(out, 0.55, 0.9)) : 1;
        ghost.visible = gf > 0.01; ghost.material.color.setScalar(0.29 * gf);
      }

      // 패널
      segs.set(phase);
      rLen.set(`${Math.round(dimsMm[0] * sc)} × ${Math.round(dimsMm[2] * sc)} × ${Math.round(dimsMm[1] * sc)}`);   // 가로(x) × 세로(z) × 높이(y). 가마에서 줄어드는 만큼 바뀐다
      const lb = mt.el.querySelector('.lb'), u = mt.el.querySelector('.u');
      if (phase === 0) { lb.textContent = '넣기'; u.textContent = '%'; mt.set(loadP, `${Math.round(loadP * 100)}`); }
      else if (phase === 1) { lb.textContent = '가마 온도'; u.textContent = `/ ${TMAX} ℃`; mt.set(T, `${Math.round(T * TMAX)}`); }
      else if (phase === 2) { lb.textContent = '꺼내기'; u.textContent = '%'; mt.set(out, `${Math.round(out * 100)}`); }
      else if (sanding()) { lb.textContent = NAMES[phase]; u.textContent = '%'; mt.set(Math.min(1, progress / DONE), `${Math.min(100, Math.round(progress / DONE * 100))}`); }
      else { lb.textContent = '완료'; u.textContent = ''; mt.set(1, ''); }
      if (phase === 0) { hold.enable(true); hold.label('가마에 넣기'); hold.progress(loadP); hold.hint('누르고 있으면 문이 열리고 모델이 들어가요'); }
      else if (phase === 1) {
        hold.enable(heat < 1); hold.label(heat < 1 ? '가마 켜기' : '식히는 중'); hold.progress(heat < 1 ? heat : 1 - cool);
        hold.hint(heat < 1 ? '누르고 있으면 온도가 올라가요' : '');
      } else if (phase === 2) { hold.enable(true); hold.label('꺼내기'); hold.progress(out); hold.hint('누르고 있으면 문이 열리고 모델이 나와요'); }
      else if (sanding()) { hold.enable(true); hold.label(NAMES[phase]); hold.progress(Math.min(1, progress / DONE)); hold.hint('모델 위를 문지르면 결이 지워져요 · 누르고 있어도 돼요'); }
      else { hold.enable(true); hold.label('처음부터'); hold.progress(0); hold.hint(''); }
      stageEl.classList.toggle('grab', !sanding());
      stageEl.style.cursor = sanding() ? 'none' : '';
      renderer.render(scene, camera);
    }
    raf = requestAnimationFrame(frame);

    cleanup = () => {
      disposed = true; ac.abort(); cancelAnimationFrame(raf); removeEventListener('resize', resize); hold.dispose();
      brush.remove(); stageEl.style.cursor = '';
      scene.traverse((o) => { o.material?.dispose(); });
    };
  }
  return { mount, unmount: () => cleanup?.() };
}
