# 몰드·탈형 단계 데이터. 주물 자세(주입구 면이 위)에서 파츠의 겉 모서리선과 몰드 블록 상자.
#   축: v = 위(주입구 방향), a = 파츠 원래 '위'를 수평으로 눕힌 방향(없으면 '왼쪽'), b = a×v
#        판 모양 파츠(날개, 꼬리 하단)는 b = 판의 두께 방향
#   public/models/mould.json      파츠별 상자(mm, [a,v,b]), 주입구 위치, 꼬리 하단 V 골
#   matrix: 조립 위치(GLB, m) -> 몰드 좌표(a, v, b, m). 파츠 선은 lines.bin / mesh.bin 을 이 행렬로 옮겨 그린다
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, json, trimesh
from shapely.geometry import Polygon, MultiPoint
from shapely.ops import unary_union
from casting import POUR, load, frame
P = load()
ORDER = list(POUR.keys())
rows, out = [], {}
for pi, name in enumerate(ORDER):
    m, R, c, up, left = frame(P, name)
    v = np.array([0, 1.0, 0])
    ev, EV = np.linalg.eigh(np.cov((m.vertices - m.vertices.mean(0)).T))
    plate = ev[0] / ev[1] < 0.12 or name == 'tail_l'
    if plate:
        b = EV[:, 0].copy(); b[1] = 0; b /= np.linalg.norm(b); a = np.cross(v, b)
    else:
        ref = up.copy(); ref[1] = 0
        if np.linalg.norm(ref) < 0.3: ref = left.copy(); ref[1] = 0
        # 상자를 수평 최소 사각형에 맞추고, 그중 파츠 '위'에 가까운 축을 a 로
        rect = np.array(MultiPoint(m.vertices[:, [0, 2]]).minimum_rotated_rectangle.exterior.coords)
        e = rect[1] - rect[0]; e /= np.linalg.norm(e)
        cands = [np.array([e[0], 0, e[1]]), np.array([-e[1], 0, e[0]])]
        a = max(cands, key=lambda e: abs(np.dot(e, ref)))
        if np.dot(a, ref) < 0: a = -a
        b = np.cross(a, v)
    if name == 'wing_l': a = -a              # 날개 L 은 R 의 좌우 반전으로 보이게 (왼손 좌표)
    B = np.stack([a, v, b], 1)               # 세계 -> (a, v, b)
    X = m.vertices @ B * 1000
    margin = 8.0 if plate else 10.0
    lo, hi = X.min(0) - margin, X.max(0) + margin
    hole = (np.array(c) @ B * 1000)[[0, 2]]
    M = np.eye(4); M[:3, :3] = B.T @ R[:3, :3]; M[:3, 3] = B.T @ R[:3, 3]
    info = {'index': pi, 'matrix': M.T.flatten().round(7).tolist(), 'box': [lo.round(2).tolist(), hi.round(2).tolist()], 'hole': hole.round(2).tolist(), 'holeR': 4.5}
    if name == 'tail_l':  # V 골: (a, v) 투영의 볼록 껍질에서 파츠를 뺀 가장 큰 빈 곳 -> 상자 기준 0~1
        tri = [Polygon(t) for t in X[m.faces][:, :, :2] if Polygon(t).area > 1e-6]
        shape = unary_union(tri).buffer(0.3)
        gap = MultiPoint(X[:, :2]).convex_hull.difference(shape)
        gap = max(getattr(gap, 'geoms', [gap]), key=lambda g: g.area).simplify(0.8)
        info['gap'] = [[round((x - lo[0]) / (hi[0] - lo[0]), 4), round((y - lo[1]) / (hi[1] - lo[1]), 4)] for x, y in gap.exterior.coords]
    out[name] = info
    info['dims'] = (hi - lo).round(2).tolist()
    print(f'{name:7s} plate {plate!s:5s} box {(hi-lo).round(1)} hole {hole.round(1)} ')
json.dump({'order': ORDER, 'pieces': out}, open('public/models/mould.json', 'w'), indent=1)
