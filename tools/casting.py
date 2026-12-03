# 주물 자세: 파츠마다 주입구가 있는 면이 위(+y)를 보게 세운 좌표계. 이장 주입·몰드·탈형 단계가 같이 쓴다.
import trimesh, numpy as np, pickle
from scipy.spatial import cKDTree
# 주입구 면: 이웃 파츠와 닿는 면. 몸통은 배(바닥에 닿는 면)
POUR = {'head_1': 'head_2', 'head_2': 'body', 'body': None, 'wing_r': 'body', 'wing_l': 'body',
        'tail_u': 'body', 'tail_l': 'body', 'foot_f': 'body', 'foot_b': 'body'}
def load():
    P = {k: trimesh.Trimesh(v, f, process=True) for k, (v, f) in pickle.load(open('tools/pieces_full.pkl', 'rb')).items()}
    for m in P.values(): trimesh.repair.fix_normals(m)
    return P
def frame(P, name):
    """주물 자세로 돌린 메시, 회전 R, 주입구 중심 c(돌린 뒤), 파츠 원래 '위'와 '왼쪽'이 돌린 뒤 가리키는 방향"""
    m = P[name].copy(); nb = POUR[name]
    if nb is None:
        d = np.array([0, -1.0, 0]); c = np.array([m.centroid[0], m.bounds[0][1], m.centroid[2]])
    else:
        ref, _ = trimesh.sample.sample_surface(P[nb], 200000, seed=2)
        tree = cKDTree(ref)
        # 1) 절단면처럼 평평한 접합면: 이웃 파츠에 딱 붙어 있는 가장 넓은 평면
        best = None
        for fi_, fn in zip(m.facets, m.facets_normal):
            area = m.area_faces[fi_].sum()
            if area < 2e-5: continue
            dd, _ = tree.query(m.triangles_center[fi_])
            if dd.mean() < 0.0015 and (best is None or area > best[0]):
                best = (area, fn, (m.triangles_center[fi_] * m.area_faces[fi_, None]).sum(0) / area)
        if best is not None:
            d, c = np.array(best[1], float), best[2]
        else:  # 2) 곡면 접합: 붙어 있는 표면 점들의 평균
            pts, fi = trimesh.sample.sample_surface(m, 8000, seed=1)
            dist, _ = tree.query(pts)
            hit = dist < 0.0015
            if hit.sum() < 30: hit = dist < np.percentile(dist, 3)
            d = m.face_normals[fi[hit]].mean(0); c = pts[hit].mean(0)
        d /= np.linalg.norm(d)
        # 면 방향이 뒤집힌 메시도 있어서, 파츠 안쪽에서 바깥(이웃 쪽)을 보게 맞춘다
        if np.dot(d, c - m.vertices.mean(0)) < 0: d = -d
    # 판처럼 얇은 파츠(날개)는 판이 세로로 서도록 주입 방향을 판의 면 안으로 맞춘다
    ev, EV = np.linalg.eigh(np.cov((m.vertices - m.vertices.mean(0)).T))
    if ev[0] / ev[1] < 0.12:
        nt = EV[:, 0]; d = d - np.dot(d, nt) * nt; d /= np.linalg.norm(d)
    R = trimesh.geometry.align_vectors(d, [0, 1, 0])
    m.apply_transform(R); c = trimesh.transform_points([c], R)[0]
    up = R[:3, :3] @ np.array([0, 1.0, 0]); left = R[:3, :3] @ np.array([0, 0, 1.0])
    return m, R, c, up, left
