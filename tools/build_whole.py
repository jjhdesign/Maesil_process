# 가마에 들어가는 한 덩어리 모델: 9개 파츠를 합쳐(불리언 합집합) 접합 자리 선이 없는 하나의 몸으로 만든다.
#   tools/whole.pkl (원본 해상도) -> build_lines.py 가 'whole' 로 선과 메시를 만든다
import numpy as np, pickle, trimesh, pymeshfix, time
P = pickle.load(open('tools/pieces_full.pkl', 'rb'))
ms = []
for k, (v, f) in P.items():
    m = trimesh.Trimesh(v, f, process=True)
    if not m.is_watertight:
        t = time.time(); mf = pymeshfix.MeshFix(np.asarray(m.vertices, float), np.asarray(m.faces, int)); mf.repair()
        m = trimesh.Trimesh(mf.points, mf.faces); print(k, 'repaired', m.is_watertight, round(time.time() - t, 1), 's')
    trimesh.repair.fix_normals(m)
    ms.append(m)
t = time.time()
w = trimesh.boolean.union(ms, engine='manifold')
print('union faces', len(w.faces), 'wt', w.is_watertight, 'vol cm3', round(w.volume * 1e6, 1), round(time.time() - t, 1), 's')
pickle.dump((w.vertices, w.faces), open('tools/whole.pkl', 'wb'))
