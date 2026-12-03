# 이음매 선: 접합하는 두 파츠가 맞닿는 면의 테두리. 06 접합에서 생기고, 07·08 사포질로 다듬는다.
#   public/models/seams.bin  float32 x10: x1 y1 z1 x2 y2 z2 nx ny nz step   (GLB 좌표, m; n = 겉면 법선)
#   step: config.join 의 몇 번째 접합에서 생기는지 (0부터)
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, pickle, trimesh
from scipy.spatial import cKDTree
P = {k: trimesh.Trimesh(v, f, process=True) for k, (v, f) in pickle.load(open('tools/pieces_full.pkl', 'rb')).items()}
# (붙는 쪽, 받는 쪽, 접합 단계)
PAIRS = [('head_1', 'head_2', 0), ('foot_f', 'body', 1), ('foot_b', 'body', 1), ('head_2', 'body', 2),
         ('tail_l', 'tail_u', 3), ('tail_u', 'body', 4), ('tail_l', 'body', 4), ('wing_r', 'body', 5), ('wing_l', 'body', 5)]
rows = []
from collections import defaultdict
def chains(edges):
    adj = defaultdict(list)
    for i, (a, b) in enumerate(edges): adj[a].append((b, i)); adj[b].append((a, i))
    used = np.zeros(len(edges), bool); out = []
    for s in [v for v in adj if len(adj[v]) != 2] + list(adj.keys()):
        for nb, ei in adj[s]:
            if used[ei]: continue
            path = [s, nb]; used[ei] = True; cur = nb
            while len(adj[cur]) == 2:
                nxt = [(n, e) for n, e in adj[cur] if not used[e]]
                if not nxt: break
                n, e = nxt[0]; used[e] = True; path.append(n); cur = n
            out.append(path)
    return out
def rdp_idx(pts, tol, lo=0, hi=None):
    hi = len(pts) - 1 if hi is None else hi
    if hi - lo < 2: return [lo, hi]
    a, b = pts[lo], pts[hi]; ab = b - a; L = np.linalg.norm(ab)
    seg = pts[lo + 1:hi]
    d = np.linalg.norm(np.cross(seg - a, ab), axis=1) / L if L > 1e-12 else np.linalg.norm(seg - a, axis=1)
    k = int(np.argmax(d))
    if d[k] <= tol: return [lo, hi]
    m = lo + 1 + k
    return rdp_idx(pts, tol, lo, m)[:-1] + rdp_idx(pts, tol, m, hi)
for a, b, step in PAIRS:
    A = P[a]
    ref, _ = trimesh.sample.sample_surface(P[b], 250000, seed=3)
    d, _ = cKDTree(ref).query(A.triangles_center)
    sel = d < 0.0012
    if sel.sum() == 0: print(a, b, 'no contact'); continue
    # 선택한 면들의 테두리 = 맞닿는 면이 끝나는 곳 = 이음매
    fe = A.faces_unique_edges[sel].ravel()
    ids, cnt = np.unique(fe, return_counts=True)
    edges = A.edges_unique[ids[cnt == 1]]
    # 이어지는 선으로 묶어 단순화하고, 3mm 보다 짧은 부스러기는 버린다
    vn = A.vertex_normals; n0 = 0
    for path in chains([tuple(e) for e in edges]):
        pts = A.vertices[path]
        if np.linalg.norm(np.diff(pts, axis=0), axis=1).sum() < 0.003: continue
        keep = rdp_idx(pts, 0.0001)
        for i, j in zip(keep[:-1], keep[1:]):
            n = vn[path[i]] + vn[path[j]]; n /= np.linalg.norm(n) + 1e-12
            rows.append((*pts[i], *pts[j], *n, step)); n0 += 1
    print(f'{a:7s} -> {b:7s} step {step} contact faces {sel.sum():6d} seam segs {n0}')
np.array(rows, np.float32).tofile('public/models/seams.bin')
print(len(rows), 'segs')
