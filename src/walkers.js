// 전시 공간을 걸어 다니는 관람객 — 3D 에셋 없이 코드로 만든 선 마네킹.
//   몸 부위를 타원 단면 고리(링)로 쌓아 부피를 만들고, 링 + 세로 선 4줄로 그린다 (이 프로젝트의 단면 선 스타일).
//   가려진 선은 흐리게(좌대·작품 뒤로 걸으면 가려짐): 깊이만 쓰는 검은 면 + 보이는 선(LessEqual) / 가려진 선(Greater).
//   실제 사람 비율: 키 약 1.7m (머리 ≈ 1/7.5), 어깨 너비 ≈ 0.4m. 걸음은 관절 각도를 사인 곡선으로 돌려 만든 보행 주기
//   (다리 번갈아 내딛고, 무릎은 내딛는 동안 접히고, 팔은 반대 다리와 엇갈려 흔들리고, 골반·어깨는 반대로 살짝 비틀림, 위아래로 살짝 출렁임).
//   각자 타원 경로를 따라 걷다가 가끔 멈춰 서서 좌대 쪽을 바라본다.
import * as THREE from 'three';

const SEG = 12;                       // 고리 하나의 점 수
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => x * x * (3 - 2 * x);
const wrapA = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

// 단면 목록 [{ y, rx, rz, cx?, cz? }] 을 한 번 더 잘게 나눈다 (사이에 보간한 고리 추가)
function subdivide(rings) {
  const out = [];
  rings.forEach((r, i) => {
    out.push(r);
    const n = rings[i + 1]; if (!n) return;
    out.push({ y: (r.y + n.y) / 2, rx: (r.rx + n.rx) / 2, rz: (r.rz + n.rz) / 2, cx: ((r.cx || 0) + (n.cx || 0)) / 2, cz: ((r.cz || 0) + (n.cz || 0)) / 2 });
  });
  return out;
}
// 고리 목록 → 선(고리 + 세로 4줄)과 깊이용 닫힌 면
function tube(rings) {
  const pts = rings.map((r) => Array.from({ length: SEG }, (_, k) => {
    const a = (k / SEG) * Math.PI * 2; return [(r.cx || 0) + r.rx * Math.cos(a), r.y, (r.cz || 0) + r.rz * Math.sin(a)];
  }));
  const L = [];
  pts.forEach((ring, i) => {
    for (let k = 0; k < SEG; k++) L.push(...ring[k], ...ring[(k + 1) % SEG]);
    if (i && true) for (let k = 0; k < SEG; k += 3) L.push(...pts[i - 1][k], ...ring[k]);
  });
  const V = [], F = [];
  pts.forEach((ring) => ring.forEach((p) => V.push(...p)));
  for (let i = 0; i + 1 < pts.length; i++) for (let k = 0; k < SEG; k++) {
    const a = i * SEG + k, b = i * SEG + (k + 1) % SEG, c = (i + 1) * SEG + k, d = (i + 1) * SEG + (k + 1) % SEG;
    F.push(a, b, c, b, d, c);
  }
  for (const [i, flip] of [[0, false], [pts.length - 1, true]]) { // 양 끝을 막는다
    const ci = V.length / 3, r = rings[i]; V.push(r.cx || 0, r.y, r.cz || 0);
    for (let k = 0; k < SEG; k++) { const a = i * SEG + k, b = i * SEG + (k + 1) % SEG; F.push(...(flip ? [ci, b, a] : [ci, a, b])); }
  }
  const lg = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(L, 3));
  const mg = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); mg.setIndex(F);
  return { lg, mg };
}

// 몸 부위 단면 (m). 로컬 원점 = 그 관절, 아래(-y) 또는 위(+y)로 뻗음. rx = 좌우 반지름, rz = 앞뒤 반지름
const R = {
  pelvis: [{ y: 0.03, rx: 0.150, rz: 0.095 }, { y: -0.04, rx: 0.170, rz: 0.108 }, { y: -0.11, rx: 0.150, rz: 0.100 }, { y: -0.15, rx: 0.100, rz: 0.080 }],
  torso: [{ y: 0, rx: 0.150, rz: 0.095 }, { y: 0.10, rx: 0.140, rz: 0.088 }, { y: 0.22, rx: 0.165, rz: 0.098 }, { y: 0.34, rx: 0.185, rz: 0.108 }, { y: 0.43, rx: 0.195, rz: 0.100 }, { y: 0.49, rx: 0.150, rz: 0.085 }],
  neck: [{ y: 0.47, rx: 0.048, rz: 0.048 }, { y: 0.56, rx: 0.044, rz: 0.046 }],
  head: [{ y: 0, rx: 0.035, rz: 0.045, cz: 0.02 }, { y: 0.04, rx: 0.068, rz: 0.078, cz: 0.015 }, { y: 0.10, rx: 0.084, rz: 0.095, cz: 0.01 }, { y: 0.17, rx: 0.082, rz: 0.092, cz: 0.005 }, { y: 0.21, rx: 0.058, rz: 0.068 }, { y: 0.235, rx: 0.02, rz: 0.03 }],
  upperArm: [{ y: 0, rx: 0.052, rz: 0.052 }, { y: -0.07, rx: 0.048, rz: 0.050 }, { y: -0.16, rx: 0.043, rz: 0.045 }, { y: -0.29, rx: 0.038, rz: 0.040 }],
  foreArm: [{ y: 0, rx: 0.038, rz: 0.038 }, { y: -0.07, rx: 0.040, rz: 0.040 }, { y: -0.20, rx: 0.032, rz: 0.032 }, { y: -0.27, rx: 0.026, rz: 0.026 }],
  hand: [{ y: 0, rx: 0.026, rz: 0.014 }, { y: -0.05, rx: 0.036, rz: 0.016 }, { y: -0.10, rx: 0.030, rz: 0.013 }, { y: -0.125, rx: 0.010, rz: 0.008 }],
  thigh: [{ y: 0, rx: 0.078, rz: 0.085 }, { y: -0.10, rx: 0.075, rz: 0.082 }, { y: -0.25, rx: 0.062, rz: 0.068 }, { y: -0.44, rx: 0.050, rz: 0.055 }],
  shin: [{ y: 0, rx: 0.050, rz: 0.055 }, { y: -0.10, rx: 0.052, rz: 0.060 }, { y: -0.20, rx: 0.043, rz: 0.048 }, { y: -0.36, rx: 0.034, rz: 0.036 }, { y: -0.42, rx: 0.030, rz: 0.032 }],
  foot: [{ y: 0, rx: 0.034, rz: 0.034 }, { y: -0.07, rx: 0.040, rz: 0.028 }, { y: -0.17, rx: 0.038, rz: 0.020 }, { y: -0.22, rx: 0.020, rz: 0.012 }],   // 발은 앞(+z)으로 눕혀 쓴다
};
const HIP_Y = 0.935;   // 서 있을 때 엉덩이 관절 높이 (m)

function makeFigure(mats) {
  const root = new THREE.Group();
  const add = (parent, rings, sub) => {
    const { lg, mg } = tube(sub ? subdivide(rings) : rings);
    const g = new THREE.Group();
    const depth = new THREE.Mesh(mg, mats.depth); depth.renderOrder = 0; depth.frustumCulled = false;
    const hid = new THREE.LineSegments(lg, mats.hid); hid.renderOrder = 1; hid.frustumCulled = false;
    const vis = new THREE.LineSegments(lg, mats.vis); vis.renderOrder = 2; vis.frustumCulled = false;
    g.add(depth, hid, vis); parent.add(g); g.userData.depth = depth; return g;
  };
  const joint = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const meshes = [];
  const body = joint(root, 0, HIP_Y, 0);                 // 엉덩이 중심 (위아래 출렁임·몸 비틀림)
  meshes.push(add(body, R.pelvis, false));
  const spine = joint(body, 0, 0, 0); meshes.push(add(spine, R.torso, false), add(spine, R.neck, false));
  const head = joint(spine, 0, 0.55, 0); meshes.push(add(head, R.head, false));
  const arms = [-1, 1].map((s) => {
    const sh = joint(spine, s * 0.215, 0.43, 0), fo = joint(sh, 0, -0.29, 0), hand = joint(fo, 0, -0.27, 0);
    meshes.push(add(sh, R.upperArm, false), add(fo, R.foreArm, false), add(hand, R.hand, false));
    return { sh, fo, hand, s };
  });
  const legs = [-1, 1].map((s) => {
    const th = joint(body, s * 0.095, -0.04, 0), sn = joint(th, 0, -0.44, 0), ft = joint(sn, 0, -0.42, -0.03);
    meshes.push(add(th, R.thigh, false), add(sn, R.shin, false), add(ft, R.foot, false));
    return { th, sn, ft, s };
  });
  // a: 걸음 세기(0 서 있음 ~ 1 걷는 중), ph: 보행 주기 위상
  function pose(a, ph) {
    legs.forEach((L, i) => {
      const f = 0.42 * a * Math.sin(ph + i * Math.PI);                        // 앞으로 내딛는 정도(+ 앞)
      L.th.rotation.x = -f;
      L.sn.rotation.x = a * (0.08 + 0.62 * Math.max(0, Math.cos(ph + i * Math.PI)));   // 내딛는 동안 무릎이 접힘
      L.ft.rotation.x = -Math.PI / 2 - 0.8 * (L.th.rotation.x + L.sn.rotation.x);       // 발바닥은 바닥을 향하도록 보정
    });
    arms.forEach((A, i) => {
      const sw = Math.sin(ph + i * Math.PI);                                  // 같은 쪽 다리가 앞이면 팔은 뒤로
      A.sh.rotation.x = 0.36 * a * sw; A.sh.rotation.z = A.s * 0.07;
      A.fo.rotation.x = -(0.16 + 0.30 * a * (0.5 - 0.5 * sw));
    });
    spine.rotation.y = 0.10 * a * Math.sin(ph); body.rotation.y = -0.07 * a * Math.sin(ph);   // 어깨와 골반은 반대로 살짝 비틀림
    body.position.y = HIP_Y + a * 0.014 * Math.cos(2 * ph); body.position.x = 0.012 * a * Math.sin(ph);
    head.rotation.x = 0.03 * a * Math.cos(2 * ph);
  }
  pose(0, 0);
  return { root, pose, meshes };
}

// 관람객 설정: 타원 경로 반지름(a: 좌우, b: 앞뒤), 속도(m/s), 방향, 시작 각도, 키 배율
const PEOPLE = [
  { a: 2.4, b: 1.9, v: 0.50, dir: 1, psi: 0.8, h: 1.0 },
  { a: 1.9, b: 1.5, v: 0.42, dir: -1, psi: 2.6, h: 0.93 },
  { a: 3.0, b: 2.4, v: 0.60, dir: 1, psi: 4.2, h: 1.04 },
  { a: 2.2, b: 1.7, v: 0.38, dir: -1, psi: 5.5, h: 0.97 },
  { a: 2.7, b: 2.1, v: 0.46, dir: -1, psi: 3.4, h: 0.99 },
];
const STRIDE = 1.35;   // 한 보행 주기(두 걸음)에 나아가는 거리 (m)

export function createWalkers(scene) {
  const group = new THREE.Group(); scene.add(group);
  const people = PEOPLE.map((cfg, idx) => {
    const mats = {
      vis: new THREE.LineBasicMaterial({ color: 0x000000, depthFunc: THREE.LessEqualDepth, depthWrite: false }),
      hid: new THREE.LineBasicMaterial({ color: 0x000000, depthFunc: THREE.GreaterDepth, depthWrite: false }),
      depth: new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 }),
    };
    const fig = makeFigure(mats); fig.root.scale.setScalar(cfg.h);
    const holder = new THREE.Group(); holder.add(fig.root); group.add(holder);
    const st = { cfg, fig, mats, holder, psi: cfg.psi, ph: idx * 1.7, yaw: 0, ramp: 1, mode: 'walk', t: 4 + idx * 2.3, wait: 0 };
    return st;
  });
  group.visible = false;
  const tmp = new THREE.Vector3();

  // vis: 0~1 (나타남 / 사라짐), 카메라에 너무 가까운 사람은 투명하게 (화면을 가리지 않게)
  function update(now, dt, camera, vis) {
    group.visible = vis > 0.01;
    if (!group.visible) return;
    for (const P of people) {
      const { cfg } = P;
      // 상태: 걷다가 가끔 멈춰 서서 좌대를 바라본다
      P.t -= dt;
      if (P.mode === 'walk' && P.t <= 0) { P.mode = 'stop'; P.wait = 3.5 + Math.random() * 3; }
      else if (P.mode === 'stop' && P.ramp <= 0.001) { P.wait -= dt; if (P.wait <= 0) { P.mode = 'go'; } }
      else if (P.mode === 'go' && P.ramp >= 0.999) { P.mode = 'walk'; P.t = 6 + Math.random() * 7; }
      const goal = P.mode === 'walk' || P.mode === 'go' ? 1 : 0;
      P.ramp += Math.sign(goal - P.ramp) * Math.min(Math.abs(goal - P.ramp), dt / 1.1);
      const sp = cfg.v * ease(clamp01(P.ramp));
      // 경로 위의 위치와 진행 방향
      const tx0 = -cfg.a * Math.sin(P.psi) * cfg.dir, tz0 = cfg.b * Math.cos(P.psi) * cfg.dir, tl = Math.hypot(tx0, tz0);
      P.psi += (sp / tl) * dt * cfg.dir;
      const x = cfg.a * Math.cos(P.psi), z = cfg.b * Math.sin(P.psi);
      const walking = ease(clamp01(P.ramp));
      P.ph += (sp / STRIDE) * Math.PI * 2 * dt;
      // 방향: 걸을 땐 진행 방향, 멈추면 좌대(원점) 쪽
      const yawWalk = Math.atan2(tx0, tz0), yawLook = Math.atan2(-x, -z);
      const target = walking > 0.5 ? yawWalk : yawLook;
      P.yaw += wrapA(target - P.yaw) * (1 - Math.exp(-dt * 3.5));
      P.holder.position.set(x, 0, z); P.holder.rotation.y = P.yaw;
      P.fig.pose(walking, P.ph);
      // 보이는 정도: 카메라와의 거리가 1.3m 안이면 투명, 2.6m 이상이면 정상 (가까이 지나가도 화면을 가리지 않게)
      tmp.set(x, 0.85, z); const d = tmp.distanceTo(camera.position);
      const f = vis * ease(clamp01((d - 1.3) / 1.3));
      P.mats.vis.color.setScalar(0.42 * f); P.mats.hid.color.setScalar(0.05 * f);   // 작품보다 한 단계 어둡게 (작품이 주인공)
      P.holder.visible = f > 0.02;
    }
  }
  return { update, group };
}
