# 실제로 출력한 9개 파츠를 GLB 좌표(m, Y 위, 조립 위치)로 모은다
#   tools/pieces_full.pkl: 원본 해상도 (모서리선, 단면, 출력 층)
#   tools/pieces.pkl     : 줄인 것 (가림 처리용 면, 실루엣선)
#   머리 1(부리)/머리 2(목): 머리 분할 STL, 몸통/날개: STL, 꼬리·발: parrot.glb 의 노드
import trimesh, numpy as np, pickle
S = 'tools/source/'
glb = trimesh.load(S + 'parrot.glb')
body = trimesh.load(S + 'stl/body.stl')
# STL(mm 아님, m; z 위) -> GLB 좌표. 몸통 x 최소값으로 이동량을 맞춘다
dx = glb.geometry['body'].bounds[0][0] - body.bounds[0][0]
def to_glb(m, extra=(0, 0, 0)):
    v = m.vertices + np.array(extra)
    v = np.column_stack([v[:, 0] + dx, v[:, 2], -v[:, 1]])
    t = trimesh.Trimesh(v, m.faces[:, ::-1], process=True)  # 축 바꿈으로 뒤집힌 면 방향 되돌림
    t.merge_vertices(digits_vertex=6); t.update_faces(t.nondegenerate_faces()); t.remove_unreferenced_vertices()
    trimesh.repair.fix_normals(t)
    return t
def dec(m, n):
    if len(m.faces) <= n: return m.copy()
    import fast_simplification as fs
    v2, f2 = fs.simplify(m.vertices.astype(np.float32), m.faces.astype(np.int32), target_reduction=1 - n / len(m.faces), agg=3)
    t = trimesh.Trimesh(v2, f2, process=True); t.update_faces(t.nondegenerate_faces()); trimesh.repair.fix_normals(t)
    return t
head = trimesh.load(S + 'stl/head.stl')
hc = sorted(head.split(only_watertight=False), key=lambda c: -c.bounds[1][2])
beak, neck = hc[0], hc[1]          # 위로 띄워둔 쪽이 부리 쪽
# 부리 쪽을 목 쪽에 닿을 때까지 내린다 (원래 GLB 머리 꼭대기에 맞춤)
lift = (beak.bounds[1][2] - 0) - (glb.geometry['head'].bounds[1][1])
wings = sorted(trimesh.load(S + 'stl/wings.stl').split(only_watertight=False), key=lambda c: c.bounds[0][1])
pieces = {}
pieces['head_1'] = to_glb(beak, (0, 0, -lift))
pieces['head_2'] = to_glb(neck)
pieces['body'] = to_glb(body)
for w, name in zip(wings, ['wing_l', 'wing_r']):  # STL y<0 -> GLB z>0
    pieces[name] = to_glb(w)
g = glb.geometry
# 꼬리·발: 원본 전체 STL 에서 덩어리로 골라낸다
full = [c for c in trimesh.load(S + 'stl/full.stl').split(only_watertight=False) if len(c.faces) >= 12]
by = lambda f: [c for c in full if f(c)]
# 꼬리: 실제 출력 파일 new-tail-260722-top.stl / -bottom.stl (stl/tail_top.stl, stl/tail_bottom.stl)
pieces['tail_u'] = to_glb(trimesh.load(S + 'stl/tail_top.stl'))
tb = [c for c in trimesh.load(S + 'stl/tail_bottom.stl').split(only_watertight=False) if len(c.faces) >= 12]  # 가운데 맞닿는 면 2장은 버림
pieces['tail_l'] = to_glb(trimesh.boolean.union(tb, engine='manifold'))
pieces['foot_f'] = to_glb(by(lambda c: len(c.faces) == 2208)[0])
pieces['foot_b'] = to_glb(by(lambda c: len(c.faces) == 12)[0])
for k, m in pieces.items():
    b = m.bounds * 1000
    print(f'{k:8s} faces {len(m.faces):6d} min {b[0].round(1)} max {b[1].round(1)} wt {m.is_watertight}')
pickle.dump({k: (m.vertices, m.faces) for k, m in pieces.items()}, open('tools/pieces_full.pkl', 'wb'))
small = {k: dec(m, 14000 if k.startswith(('head', 'body', 'wing')) else 4000) for k, m in pieces.items()}
for k, m in small.items(): print('small', k, len(m.faces), 'wt', m.is_watertight)
pickle.dump({k: (m.vertices, m.faces) for k, m in small.items()}, open('tools/pieces.pkl', 'wb'))
