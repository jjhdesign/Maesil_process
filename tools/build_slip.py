# 이장 주입 단계 데이터. 파츠마다 주입구가 있는 면(몸통과 닿는 면 등)이 위를 보게 세운 뒤,
# 주입구를 지나는 세로 단면을 잘라 2D 로 만든다 -> public/models/slip.json (mm, y 위)
#   cavity: 석고 몰드 안의 빈 공간(파츠 단면) / walls: 벽 두께 0~3mm 오프셋 / block: 몰드 블록 / hole: 주입구
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
import trimesh, numpy as np, json
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union, polygonize
from casting import POUR, load, frame
P = load()
PRINT = json.load(open('public/models/pieces.json'))
# 위에서 본 실루엣을 쓰는 파츠. 날개 L 은 R 과 좌우가 뒤집힌 모양으로 보이게
TOPVIEW = ['wing_r', 'wing_l', 'tail_u', 'foot_f', 'foot_b']
FLIP = {'wing_l': -1}
MARGIN, HOLE_R = 14.0, 4.5
def rings(g):
    out = []
    for p in (g.geoms if hasattr(g, 'geoms') else [g]):
        if p.is_empty or p.area < 0.5: continue
        out.append([[round(x, 2), round(y, 2)] for x, y in p.exterior.coords])
        for r in p.interiors: out.append([[round(x, 2), round(y, 2)] for x, y in r.coords])
    return out
res = {}
for name, nb in POUR.items():
    m, R, c, up, left = frame(P, name)
    # 단면: c 를 지나는 세로면 중 단면적이 가장 큰 것
    def cut(a):
        nrm = np.array([np.cos(a), 0, np.sin(a)]); uax = np.array([-np.sin(a), 0, np.cos(a)])
        sec = m.section(plane_origin=c, plane_normal=nrm)
        if sec is None: return None, uax, []
        lines = [LineString([(float(np.dot(p, uax)), float(p[1])) for p in d]) for d in sec.discrete if len(d) > 1]
        polys = list(polygonize(unary_union(lines)))
        g = None
        for p in sorted(polys, key=lambda p: -p.area): g = p if g is None else g.symmetric_difference(p)
        return g, uax, polys
    if name in TOPVIEW:
        # 출력 단계에서 위에서 본 모양(출력 판에 놓인 면 방향으로 본 실루엣)을 쓴다
        import pickle
        small = trimesh.Trimesh(*pickle.load(open('tools/pieces.pkl', 'rb'))[name], process=False)
        small.apply_transform(R)
        pose = np.array(PRINT['pieces'][name]['pose']).reshape(4, 4).T
        up = R[:3, :3] @ (np.linalg.inv(pose[:3, :3]) @ np.array([0, 1.0, 0]))   # 출력 판의 위 방향 (주물 자세에서)
        nrm = up.copy(); nrm[1] = 0
        if np.linalg.norm(nrm) < 0.2:   # 위에서 본 방향이 세로와 거의 같으면 가장 얇은 수평 방향으로
            ev, EV = np.linalg.eigh(np.cov((small.vertices[:, [0, 2]] - small.vertices[:, [0, 2]].mean(0)).T))
            nrm = np.array([EV[0, 0], 0, EV[1, 0]])
        nrm /= np.linalg.norm(nrm)
        uax = np.cross([0, 1.0, 0], nrm)
        P2 = np.column_stack([small.vertices @ uax, small.vertices[:, 1]])
        tri = [Polygon(t) for t in P2[small.faces] if Polygon(t).area > 1e-12]
        g = unary_union(tri).buffer(0.00005).buffer(-0.00005).simplify(0.0001)
        if g.geom_type == 'MultiPolygon': g = max(g.geoms, key=lambda q: q.area)
        g = Polygon(g.exterior)   # 투영에서 생긴 안쪽 구멍은 없앰
        polys = [g]
    else:
        best = max((cut(a) for a in np.radians(np.arange(0, 180, 6))), key=lambda r: r[0].area if r[0] is not None else 0)
        g, uax, polys = best
    # mm 로, 주입구 쪽 꼭대기를 기준으로
    from shapely.affinity import scale as sscale
    g = sscale(g, 1000, 1000, origin=(0, 0)).buffer(0)
    hx = float(np.dot(c, uax) * 1000)
    minx, miny, maxx, maxy = g.bounds
    hx = float(np.clip(hx, minx + HOLE_R + 1, maxx - HOLE_R - 1))
    seg = g.intersection(LineString([(hx, maxy + 50), (hx, miny - 50)]))
    tops = [q.bounds[3] for q in getattr(seg, 'geoms', [seg]) if not q.is_empty]
    entry = max(tops) if tops else maxy
    blk = (minx - MARGIN, miny - MARGIN, maxx + MARGIN, maxy + MARGIN)
    channel = box(hx - HOLE_R, entry - 4, hx + HOLE_R, blk[3])
    # 벽: 이장이 닿는 석고 면(빈 공간 + 주입구 관)을 따라 굳는다. 주입구 위쪽은 공기라 벽이 생기지 않게
    # 관을 블록 위로 길게 늘인 모양에서 안쪽으로 줄인 뒤 실제 이장 영역으로 자른다 -> 주입구 자리에 구멍이 남는다
    liquid = unary_union([g, channel])
    ext = unary_union([g, box(hx - HOLE_R, entry - 4, hx + HOLE_R, blk[3] + 40)])
    walls = [{'t': round(float(t), 2), 'rings': rings(liquid.intersection(ext.difference(ext.buffer(-t, join_style=2))) if t > 0 else Polygon())}
             for t in np.arange(0, 3.01, 0.25)]
    res[name] = {'cavity': rings(g), 'liquid': rings(liquid), 'walls': walls,
                 'block': [round(v, 2) for v in blk], 'hole': [round(hx, 2), HOLE_R],
                 'cavityTop': round(maxy, 2), 'cavityBottom': round(miny, 2), 'area': round(g.area, 1)}
    print(f'{name:7s} polys {len(polys)} area {g.area:7.0f}mm2 size {maxx-minx:5.1f}x{maxy-miny:5.1f} hole@{hx:6.1f} entry {entry:5.1f}/{maxy:5.1f}')
# 날개 L: R 과 같은 방향으로 보이면 구분이 안 되니, R 을 좌우로 뒤집은 모습이 되도록 맞춘다
def mirror(o):
    if isinstance(o, list) and len(o) == 2 and all(isinstance(x, (int, float)) for x in o): return [-o[0], o[1]]
    return [mirror(x) for x in o] if isinstance(o, list) else o
for name in FLIP:
    r = res[name]; sx = np.sign(r['hole'][0]) * np.sign(res['wing_r']['hole'][0])
    if sx > 0:  # R 과 같은 쪽을 보고 있으면 뒤집기
        r['cavity'] = mirror(r['cavity']); r['liquid'] = mirror(r['liquid'])
        for w in r['walls']: w['rings'] = mirror(w['rings'])
        x0, y0, x1, y1 = r['block']; r['block'] = [-x1, y0, -x0, y1]
        r['hole'] = [-r['hole'][0], r['hole'][1]]
json.dump(res, open('public/models/slip.json', 'w'), separators=(',', ':'))
