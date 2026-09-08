"""Run with Blender --background --factory-startup --python scripts/prepare_models.py."""
import bpy
import json
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'assets/source/renderpeople'
OUT = ROOT / 'public/models'
OUT.mkdir(parents=True, exist_ok=True)
catalog = []

for name, asset in [('Eric', 'rp_eric_rigged_001'), ('Carla', 'rp_carla_rigged_001'), ('Claudia', 'rp_claudia_rigged_002')]:
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for image in list(bpy.data.images):
        bpy.data.images.remove(image)
    folder = SOURCE / asset
    # Some vendor archives use Windows separators in their ZIP entry names.
    for path in list(folder.iterdir()):
        if '\\' in path.name:
            dest = folder / path.name.replace('\\', '/')
            dest.parent.mkdir(parents=True, exist_ok=True)
            path.rename(dest)
    bpy.ops.import_scene.fbx(filepath=str(folder / (asset + '_u3d.fbx')))
    arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for mesh in meshes:
        mat = bpy.data.materials.new(name=name + '_Surface')
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get('Principled BSDF')
        bsdf.inputs['Roughness'].default_value = 0.78
        bsdf.inputs['Metallic'].default_value = 0
        bsdf.inputs['Specular'].default_value = 0.25
        for suffix, color_space in [('dif', 'sRGB'), ('norm', 'Non-Color')]:
            path = folder / 'tex' / (asset + '_' + suffix + '.jpg')
            image = bpy.data.images.load(str(path), check_existing=True)
            image.colorspace_settings.name = color_space
            image.scale(2048, 2048)
            image.filepath_raw = str(OUT / (name.lower() + '_' + suffix + '.jpg'))
            image.file_format = 'JPEG'
            image.save()
            tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
            tex.image = image
            if suffix == 'dif':
                mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
            else:
                normal = mat.node_tree.nodes.new('ShaderNodeNormalMap')
                normal.inputs['Strength'].default_value = 0.55
                mat.node_tree.links.new(tex.outputs['Color'], normal.inputs['Color'])
                mat.node_tree.links.new(normal.outputs['Normal'], bsdf.inputs['Normal'])
        mesh.data.materials.clear()
        mesh.data.materials.append(mat)
        for p in mesh.data.polygons:
            p.material_index = 0
            p.use_smooth = True
    bpy.context.view_layer.update()
    vertices = sum(len(m.data.vertices) for m in meshes)
    triangles = sum(sum(len(p.vertices) - 2 for p in m.data.polygons) for m in meshes)
    unweighted = sum(sum(not v.groups for v in m.data.vertices) for m in meshes)
    bones = [{'name': b.name, 'parent': b.parent.name if b.parent else None} for b in arm.data.bones]
    filepath = OUT / (name.lower() + '.glb')
    bpy.ops.export_scene.gltf(filepath=str(filepath), export_format='GLB', export_animations=False, export_yup=True, export_skins=True, export_all_influences=False)
    entry = {'id':name.lower(), 'name':name, 'asset':asset, 'url':'/models/' + filepath.name, 'vertices':vertices, 'triangles':triangles, 'bones':len(bones), 'unweightedVertices':unweighted, 'bytes':filepath.stat().st_size, 'includedAnimations':0}
    catalog.append(entry)
    (OUT / (name.lower() + '.rig.json')).write_text(json.dumps({'model':entry, 'skeleton':bones}, indent=2))
    print('EXPORTED', json.dumps(entry), flush=True)

(OUT / 'catalog.json').write_text(json.dumps(catalog, indent=2))
