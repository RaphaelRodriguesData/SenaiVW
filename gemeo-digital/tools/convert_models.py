#!/usr/bin/env python3
"""Converte os modelos CAD do projeto em GLB leves para o gêmeo digital.

Uso: python tools/convert_models.py <pasta_cad> <robotic-arm-source.json.gz> <baseplate.stl> <saida>
- Braço: geometria recuperada do Robotic Arm.iam (via RoboticArmControlSystem), 5 grupos com pivôs.
- Peças: STL/STEP da bancada, normalizadas (mm, Y para cima, centradas em XZ, base em Y=0).
"""
import gzip, json, sys
from pathlib import Path
import numpy as np, trimesh

cad, armsrc, baseplate, out = map(Path, sys.argv[1:5])
out.mkdir(parents=True, exist_ok=True)
meta = {}

# ---------- braço ----------
m = json.loads(gzip.decompress(armsrc.read_bytes()))
scene = trimesh.Scene()
groups = {}
for g in m['groups']:
    v = np.array(g['vertices'], dtype=np.float64)
    tri = np.array(g['triangles'])
    for mat in np.unique(tri[:, 3]):
        f = tri[tri[:, 3] == mat][:, :3]
        name = f"{g['id']}_{int(mat)}"
        scene.add_geometry(trimesh.Trimesh(v, f, process=False), node_name=name, geom_name=name)
    groups[g['id']] = dict(name=g['name'], parent=g['parent'], pivot=g['pivot'], axis=g['axis'])
    if g['id'] == 'wrist':
        tip_pts = v[v[:, 0] < v[:, 0].min() + 1.2]
        tip = tip_pts.mean(0); tip[0] = v[:, 0].min()
        groups['wrist']['tip'] = tip.round(3).tolist()
    if g['id'] == 'fixed':
        groups['fixed']['bottomY'] = float(v[:, 1].min())
scene.export(out / 'arm.glb')
meta['arm'] = dict(units='cm', groups=groups, colors=m['colors'])

# ---------- peças da bancada ----------
def norm(mesh, up='y', scale=1.0):
    mesh = mesh.copy()
    if up == 'z':
        mesh.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0]))
    mesh.apply_scale(scale)
    b = mesh.bounds
    mesh.apply_translation([-(b[0][0] + b[1][0]) / 2, -b[0][1], -(b[0][2] + b[1][2]) / 2])
    return mesh

parts = {
    'body':       (cad / 'Body Repaired.stl', 'z', 0.65, 160000),
    'baseplate':  (baseplate, 'z', 1.0, None),
    'battery':    (cad / 'CORPOCASE .stl', 'y', 1.0, None),
    'device':     (cad / 'DISPOSITIVO DE MEDI#U00c7#U00c3O.stl', 'y', 1.0, None),
    'cradle':     (cad / 'BER#U00c7O CASE.stl', 'y', 1.0, None),
    'magazine':   (cad / 'BER#U00c7O CASE SARAH.stl', 'y', 1.0, None),
    'rack':       (cad / 'cremalheira carrinho.stl', 'y', 1.0, None),
    'capa':       (cad / 'capa_baseplate.stl', 'y', 1.0, None),  # 2º andar do carrinho (case de pilhas em cima)
}
pscene = trimesh.Scene()
for name, (path, up, scale, faces) in parts.items():
    mesh = trimesh.load(path, force='mesh')
    if faces and len(mesh.faces) > faces:
        mesh = mesh.simplify_quadric_decimation(face_count=faces)
    mesh = norm(mesh, up, scale)
    pscene.add_geometry(mesh, node_name=name, geom_name=name)
    meta.setdefault('parts', {})[name] = dict(size=mesh.extents.round(1).tolist())
    print(name, len(mesh.faces), mesh.extents.round(1))
# emblema VW em relevo, recortado do próprio CAD do dispositivo (para a tampa do case de pilhas)
dev = norm(trimesh.load(cad / 'DISPOSITIVO DE MEDI#U00c7#U00c3O.stl', force='mesh'))
fv = dev.vertices[dev.faces]  # (n, 3, 3)
inside = (np.abs(fv[:, :, 0]) < 15.5).all(1) & (fv[:, :, 2] > 15.5).all(1) & (fv[:, :, 2] < 47.5).all(1)
raised = (fv[:, :, 1] > 30.5).any(1)
logo = dev.submesh([np.where(inside & raised)[0]], append=True)
lb = logo.bounds
logo.apply_translation([-(lb[0][0] + lb[1][0]) / 2, -30.0, -(lb[0][2] + lb[1][2]) / 2])
pscene.add_geometry(logo, node_name='vwlogo', geom_name='vwlogo')
print('vwlogo', len(logo.faces), logo.extents.round(1))
pscene.export(out / 'parts.glb')
(out / 'models.json').write_text(json.dumps(meta, indent=1, ensure_ascii=False))

# ---------- GLB em base64 (.txt) ----------
# Hospedagens estáticas restritas (como o preview do Claude) não servem .glb nem permitem
# fetch de data: URIs. Em texto base64 o arquivo passa em qualquer servidor e o
# navegador decodifica sem nenhuma requisição extra.
import base64
for n in ('arm', 'parts'):
    (out / f'{n}.glb.txt').write_text(base64.b64encode((out / f'{n}.glb').read_bytes()).decode())
    (out / f'{n}.glb').unlink()
