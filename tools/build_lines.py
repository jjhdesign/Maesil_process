# 선 데이터 (모든 단계 공용, GLB 좌표 m, 조립 위치)
#   public/models/lines.bin  모서리선: 원본 해상도에서 꺾인 각도 30° 이상 + 열린 가장자리.
#                            이어지는 선은 한 줄로 이어 0.03mm 오차로 단순화, 0.4mm 보다 짧은 조각은 버림.
#                            float32 x8: x1 y1 z1 x2 y2 z2 0 piece
#   public/models/mesh.bin   가림 처리용 면 + 곡면 윤곽 계산용 (줄인 메시, 30° 넘게 꺾인 곳은 꼭짓점을 나눠 법선이 섞이지 않게)
#                            용량을 줄이려고 꼭짓점은 파츠 상자 기준 uint16, 법선은 int8, 면은 uint16(넘치면 uint32). mesh.json 에 위치
import trimesh, numpy as np, pickle, json
from collections import defaultdict
ORDER = ['head_1', 'head_2', 'body', 'wing_r', 'wing_l', 'tail_u', 'tail_l', 'foot_f', 'foot_b', 'whole']  # whole: 가마용 한 덩어리 (build_whole.py)
FULL = pickle.load(open('tools/pieces_full.pkl', 'rb'))
SMALL = pickle.load(open('tools/pieces.pkl', 'rb'))
# 한 덩어리 모델 (build_whole.py)
FULL['whole'] = pickle.load(open('tools/whole.pkl', 'rb'))
# 가림·윤곽용 메시는 파츠별로 줄인 메시를 그냥 모은다 (합친 모델을 한 번에 줄이면 얇은 꼬리가 무너짐).
# 파츠 속에 묻힌 면은 바깥 면에 가려 보이지 않는다.
# (그래서 mesh.bin 에 따로 넣지 않고, 화면에서 파츠 메시들을 이어 붙여 쓴다: mesh.json 의 parts)
CREASE, TOL, MINLEN = 30.0, 0.00003, 0.0004

def rdp(pts, tol):
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]; ab = b - a; L = np.linalg.norm(ab)
    d = np.linalg.norm(np.cross(pts - a, ab), axis=1) / L if L > 1e-12 else np.linalg.norm(pts - a, axis=1)
    i = int(np.argmax(d))
    if d[i] <= tol: return np.array([a, b])
    return np.vstack([rdp(pts[:i + 1], tol)[:-1], rdp(pts[i:], tol)])

def chains(edges):
    adj = defaultdict(list)
    for i, (a, b) in enumerate(edges): adj[a].append((b, i)); adj[b].append((a, i))
    used = np.zeros(len(edges), bool); out = []
    starts = [v for v in adj if len(adj[v]) != 2] + list(adj.keys())
    for s in starts:
        for nb, ei in adj[s]:
            if used[ei]: continue
            path = [s, nb]; used[ei] = True; cur = nb
            while len(adj[cur]) == 2:
                nxt = [(n, e) for n, e in adj[cur] if not used[e]]
                if not nxt: break
                n, e = nxt[0]; used[e] = True; path.append(n); cur = n
            out.append(path)
    return out

rows = []
meshes, offs = [], {}
vo = fo = 0
for pi, name in enumerate(ORDER):
    v, f = FULL[name]; m = trimesh.Trimesh(v, f, process=False)
    ang = np.degrees(m.face_adjacency_angles)
    E = [tuple(e) for e in m.face_adjacency_edges[ang >= CREASE]]
    srt = np.sort(m.edges, axis=1); u, c = np.unique(srt, axis=0, return_counts=True)
    E += [tuple(e) for e in u[c == 1]]                      # 열린 가장자리
    n0 = 0
    for path in chains(E):
        pts = rdp(m.vertices[path], TOL)
        if np.linalg.norm(np.diff(pts, axis=0), axis=1).sum() < MINLEN: continue
        for a, b in zip(pts[:-1], pts[1:]): rows.append((*a, *b, 0, pi)); n0 += 1
    if name == 'whole':
        print(f'{name:7s} crease edges {len(E):6d} -> segments {n0:6d} | mesh = 파츠 0~8 이어 붙임'); continue
    sm = trimesh.graph.smooth_shade(trimesh.Trimesh(*SMALL[name], process=False), angle=np.radians(CREASE))
    sv, sf, sn = sm.vertices, sm.faces, sm.vertex_normals
    meshes.append((np.asarray(sv, np.float32), np.asarray(sf, np.uint32), np.asarray(sn, np.float32)))
    offs[name] = {'index': pi, 'v': [vo, len(sv)], 'f': [fo, len(sf)]}
    vo += len(sv); fo += len(sf)
    print(f'{name:7s} crease edges {len(E):6d} -> segments {n0:6d} | mesh faces {len(sf)}')
np.array(rows, np.float32).tofile('public/models/lines.bin')
buf = bytearray(); info = {}
def put(arr, align):
    global buf
    while len(buf) % align: buf += b'\0'
    off = len(buf); buf += arr.tobytes(); return off
for (name, (v, f, n)) in zip(ORDER, meshes):
    lo, hi = v.min(0), v.max(0); span = np.maximum(hi - lo, 1e-9)
    q = np.round((v - lo) / span * 65535).astype(np.uint16)
    nq = np.round(np.clip(n, -1, 1) * 127).astype(np.int8)
    big = len(v) > 65535
    info[name] = {'index': ORDER.index(name), 'count': [len(v), len(f)], 'min': lo.tolist(), 'max': hi.tolist(), 'big': big,
                  'v': put(q, 2), 'n': put(nq, 1), 'f': put(f.astype(np.uint32 if big else np.uint16), 4 if big else 2)}
allv = np.vstack([m[0] for m in meshes])
info['whole'] = {'index': ORDER.index('whole'), 'parts': list(range(len(meshes))), 'min': allv.min(0).tolist(), 'max': allv.max(0).tolist()}
open('public/models/mesh.bin', 'wb').write(bytes(buf))
json.dump({'order': ORDER, 'pieces': info}, open('public/models/mesh.json', 'w'), indent=1)
import os
print('lines', os.path.getsize('public/models/lines.bin') // 1024, 'KB  mesh', os.path.getsize('public/models/mesh.bin') // 1024, 'KB')
