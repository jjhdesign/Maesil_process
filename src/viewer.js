// 라인 모델 뷰어 (캡처용). 한 덩어리 / 9개 파츠, 자유 회전·확대·이동, 화각 조절, PNG 저장.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { load } from './data.js';
import { pieceLines, lineUniforms } from './lines.js';

const WHOLE = 9;
const host = document.getElementById('v');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 3));
renderer.setClearColor(0x000000, 1);
host.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.screenSpacePanning = true;
const $ = (id) => document.getElementById(id);

let whole = null, parts = [], centers = [], radius = 0.2, home = null, mode = 'whole';
const U = lineUniforms();

load().then((d) => {
  const pm = d.meshMeta.pieces, order = d.meshMeta.order;
  const box = new THREE.Box3(new THREE.Vector3(...pm[order[WHOLE]].min), new THREE.Vector3(...pm[order[WHOLE]].max));
  const c = box.getCenter(new THREE.Vector3()); radius = box.getSize(new THREE.Vector3()).length() / 2;
  whole = pieceLines(d, WHOLE, U); scene.add(whole);
  for (let i = 0; i < WHOLE; i++) {
    const g = pieceLines(d, i, U), b = new THREE.Box3(new THREE.Vector3(...pm[order[i]].min), new THREE.Vector3(...pm[order[i]].max));
    centers.push(b.getCenter(new THREE.Vector3()).sub(c)); g.visible = false; scene.add(g); parts.push(g);
  }
  scene.position.copy(c).negate();   // 모델 중심이 원점에 오게
  parts.forEach((g, i) => { g.userData.home = new THREE.Vector3(); });
  const dir = new THREE.Vector3(1, 0.55, 1.2).normalize();
  home = { pos: dir.multiplyScalar(radius * 3.2), target: new THREE.Vector3(0, 0, 0) };
  resetView(); resize();
});

function resetView() { if (!home) return; camera.position.copy(home.pos); controls.target.copy(home.target); controls.update(); }
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

function applyFov(v) { // 화각을 바꿔도 모델 크기가 비슷하게 보이도록 거리 보정
  const k = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(v / 2));
  const dir = camera.position.clone().sub(controls.target); dir.multiplyScalar(k);
  camera.fov = v; camera.position.copy(controls.target).add(dir); camera.updateProjectionMatrix(); $('fovv').textContent = `${v}°`;
}
$('fov').oninput = (e) => applyFov(+e.target.value);
$('mode').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; mode = b.dataset.v; [...$('mode').children].forEach((x) => x.classList.toggle('on', x === b)); };
let spin = false; $('spin').onclick = () => { spin = !spin; $('spin').textContent = spin ? '켬' : '끔'; controls.autoRotate = spin; controls.autoRotateSpeed = 1.2; };
$('reset').onclick = resetView;

function save(transparent) {
  const w = renderer.domElement;
  if (transparent) renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  const a = document.createElement('a'); a.download = `maesil_line_${Date.now()}.png`; a.href = w.toDataURL('image/png'); a.click();
  renderer.setClearColor(0x000000, 1);
}
$('png').onclick = () => save(false); $('pngt').onclick = () => save(true);
addEventListener('keydown', (e) => {
  if (e.key === 'h' || e.key === 'H') $('ui').classList.toggle('hide');
  if (e.key === 's' || e.key === 'S') save(false);
  if (e.key === 'r' || e.key === 'R') resetView();
});

(function frame() {
  requestAnimationFrame(frame);
  controls.update();
  const ex = +$('ex').value;
  if (whole) {
    whole.visible = mode === 'whole';
    parts.forEach((g, i) => { g.visible = mode === 'parts'; g.position.copy(centers[i]).multiplyScalar(ex * 1.2); });
    whole.userData.update(camera); parts.forEach((g) => g.visible && g.userData.update(camera));
  }
  renderer.render(scene, camera);
})();
