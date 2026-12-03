# 출력 단계 데이터. 파츠마다 잘 뽑힐 자세(가장 안정적으로 놓이는 면이 바닥)로 돌려 판 가운데에 놓는다.
#   public/models/print.bin  float32 x8: x1 y1 z1 x2 y2 z2 type piece   (m, Y 위, 파츠별 판 좌표)
#       type 0 층 윤곽(화면용 1.2mm 간격), 1 채움 격자. 겉 모서리선은 lines.bin + pose 행렬
#   public/models/pieces.json 파츠 순서, 높이, 예상 출력 시간
#
# 예상 출력 시간 가정 (FDM, PLA): 층 0.2mm, 노즐 0.4mm, 벽 2겹(약 0.9mm), 위아래 0.8mm, 채움 15%,
#   서포트 15%(45° 넘는 아랫면), 평균 압출 5 mm³/s, 층마다 이동·리트랙션 4초.
import trimesh, numpy as np, pickle, json
from shapely.geometry import LineString, MultiLineString
from shapely.affinity import rotate as srot
P = pickle.load(open('tools/pieces_full.pkl', 'rb'))
ORDER = ['head_1', 'head_2', 'body', 'wing_r', 'wing_l', 'tail_u', 'tail_l', 'foot_f', 'foot_b']
PITCH, SPACING, INFILL_EVERY = 0.0012, 0.0035, 3
LAYER, SHELL, TB, INFILL, SUPPORT, FLOW, PER_LAYER = 0.2, 0.9, 0.8, 0.15, 0.15, 5.0, 4.0
rows, meta = [], {}
for pi, name in enumerate(ORDER):
    v, f = P[name]; m = trimesh.Trimesh(v, f, process=True)
    # 자세: 볼록 껍질에서 가장 넓은 평면을 바닥으로 (판에 넓게 붙어 잘 뽑히는 자세)
    hull = m.convex_hull
    fa = [hull.area_faces[f].sum() for f in hull.facets]
    if fa: n_base = hull.facets_normal[int(np.argmax(fa))]
    else: n_base = hull.face_normals[int(np.argmax(hull.area_faces))]
    T = trimesh.geometry.align_vectors(n_base, [0, 0, -1])
    Rx = trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0])  # z 위 -> y 위
    m.apply_transform(Rx @ T)
    b = m.bounds; tr = np.array([-(b[0][0] + b[1][0]) / 2, -b[0][1], -(b[0][2] + b[1][2]) / 2]); m.apply_translation(tr)
    Tt = np.eye(4); Tt[:3, 3] = tr; POSE = Tt @ Rx @ T     # 조립 위치(GLB) -> 출력 판
    if name == 'wing_l':  # 날개 L 은 R 과 똑같이 놓이면 구분이 안 돼서 판 위에서 좌우를 뒤집어 놓는다
        Fx = np.diag([-1.0, 1, 1, 1]); m.apply_transform(Fx); POSE = Fx @ POSE
    H = m.bounds[1][1]
    # 예상 출력 시간
    area = m.area * 1e6; vol = abs(m.volume) * 1e9 if m.is_watertight else m.convex_hull.volume * 1e9 * 0.6
    shell = min(vol, area * SHELL)
    n = m.face_normals; down = (n[:, 1] < -0.7) & (m.triangles_center[:, 1] > 0.0005)
    sup = (m.area_faces[down] * 1e6 * np.abs(n[down, 1]) * m.triangles_center[down, 1] * 1000).sum() * SUPPORT
    extr = shell + max(0, vol - shell) * INFILL + sup
    layers = H * 1000 / LAYER
    minutes = (extr / FLOW + layers * PER_LAYER) / 60
    meta[name] = {'index': pi, 'pose': POSE.T.flatten().round(7).tolist(), 'heightMm': round(H * 1000, 1), 'printMin': round(minutes),
                  'sizeMm': [round(x, 1) for x in (m.bounds[1] - m.bounds[0]) * 1000]}
    print(f'{name:7s} H {H*1000:6.1f}mm vol {vol/1000:6.1f}cm3 area {area/100:6.0f}cm2 sup {sup/1000:5.1f}cm3 -> {minutes/60:4.1f} h')
    # 층 윤곽 + 채움
    ys = np.arange(PITCH * 0.5, H, PITCH)
    secs = m.section_multiplane(plane_origin=[0, 0, 0], plane_normal=[0, 1, 0], heights=ys)
    for li, (y, s2) in enumerate(zip(ys, secs)):
        if s2 is None: continue
        T3 = s2.metadata['to_3D']
        def put(pts2, t):
            p3 = trimesh.transform_points(np.column_stack([pts2, np.zeros(len(pts2))]), T3)
            for a, c in zip(p3[:-1], p3[1:]): rows.append((a[0], y, a[2], c[0], y, c[2], t, pi))
        for d in s2.discrete:
            if len(d) > 1: put(np.array(LineString(d).simplify(0.00025).coords), 0)
        if li % INFILL_EVERY: continue
        try: polys = s2.polygons_full
        except Exception: polys = []
        for poly in polys:
            inner = poly.buffer(-0.0012)
            if inner.is_empty: continue
            x0, y0, x1, y1 = inner.bounds; c = ((x0 + x1) / 2, (y0 + y1) / 2); R = max(x1 - x0, y1 - y0)
            k = int(R / SPACING) + 2
            fan = srot(MultiLineString([[(c[0] - R, c[1] + i * SPACING), (c[0] + R, c[1] + i * SPACING)] for i in range(-k, k + 1)]), (li // INFILL_EVERY % 2) * 90 + 45, origin=c)
            cut = inner.intersection(fan)
            for ln in getattr(cut, 'geoms', [cut]):
                if not ln.is_empty and ln.geom_type == 'LineString': put(np.array(ln.coords), 1)
arr = np.array(rows, np.float32); arr.tofile('public/models/print.bin')
json.dump({'order': ORDER, 'pieces': meta}, open('public/models/pieces.json', 'w'), indent=1)
tot = sum(v['printMin'] for v in meta.values())
print(len(arr), 'segs', arr.nbytes // 1024, 'KB | total', round(tot / 60, 1), 'h')
