// WebGL 렌더러는 하나만 만들어 단계끼리 돌려 쓴다 (단계를 넘길 때마다 새로 만들면 멈칫한다)
import * as THREE from 'three';
let r = null;
export function getRenderer() {
  if (!r) {
    r = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
  }
  return r;
}
