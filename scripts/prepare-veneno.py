"""Build the personal edition's Veneno from the pinned Stunt Rally Y7 source.

Run from the repository root with blender -b --disable-autoexec -P scripts/prepare-veneno.py.
"""
from pathlib import Path
import hashlib
import json
import math
import struct
import urllib.request

import bpy
from mathutils import Matrix

root = Path(__file__).resolve().parents[1]
inbox = root / 'asset-inbox/veneno'
inbox.mkdir(parents=True, exist_ok=True)
blend_url = 'https://raw.githubusercontent.com/stuntrally/blendfiles/251bc67d5ff52ce535525e144a4a1304e3b2b5ef/cars/Y7/'
texture_url = 'https://raw.githubusercontent.com/stuntrally/stuntrally3/fe3ecd73fff671c3d75ecaeadccea5c5e6afe0d8/data/cars/Y7/textures/'
inputs = []
for prefix, names in [(blend_url, ['veneno.blend', 'wheel.blend', 'about.txt']),
                      (texture_url, ['Y7_body_red.png', 'Y7_Tire.png', 'Y7_interior.png'])]:
    for name in names:
        file = inbox / name
        if not file.exists():
            file.write_bytes(urllib.request.urlopen(prefix + name, timeout=60).read())
        inputs.append({'url': prefix + name, 'sha256': hashlib.sha256(file.read_bytes()).hexdigest()})

def surface(name, image=None, metal=0, rough=.35, coat=0, color=(1, 1, 1)):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    shader = tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Coat Weight'].default_value = coat
    if image:
        sampler = tree.nodes.new('ShaderNodeTexImage')
        sampler.image = image
        tree.links.new(sampler.outputs['Color'], shader.inputs['Base Color'])
    return material

bpy.ops.wm.read_factory_settings(use_empty=True)
def read_meshes(file, names):
    with bpy.data.libraries.load(str(inbox / file), link=False) as (source, target):
        assert all(name in source.objects for name in names)
        target.objects = names
    return target.objects

def atlas(name, maximum=1024):
    image = bpy.data.images.load(str(inbox / name))
    width, height = image.size
    if width > maximum:
        image.scale(maximum, round(height * maximum / width))
    image.pack()
    return image

parts = read_meshes('veneno.blend', ['Y7_body', 'Y7_interior', 'Y7_glass'])
wheels = read_meshes('wheel.blend', ['Y7_wheel_front', 'Y7_wheel_rear'])
interior = atlas('Y7_interior.png', 1536)
shell = surface('Paint 1 Veneno', atlas('Y7_body_red.png'), metal=.72, rough=.23, coat=1)
trim = surface('Carbon and cabin', interior, metal=.27, rough=.35)
glass = surface('Glass', metal=.18, rough=.08, color=(.09,.14,.17))
tire = surface('Forged wheels and tyres', atlas('Y7_Tire.png'), metal=.36, rough=.42)
head = surface('Headlight', metal=.22, rough=.16)
tail = surface('Brakelight', metal=.18, rough=.17, color=(.72,.008,.015))

# Blender -Y is forward. Centre the longitudinal extent and put the tyre contact plane at z=0.
body_transform = Matrix.Translation((0, .289, .725))
for part, material in zip(parts, [shell, trim, glass]):
    bpy.context.collection.objects.link(part)
    world = part.matrix_world.copy()
    part.parent = None
    part.data.transform(body_transform @ world)
    part.matrix_world = Matrix.Identity(4)
    part.data.materials.clear()
    part.data.materials.append(material)
    for face in part.data.polygons:
        face.material_index = 0
    if material == trim:
        part.data.materials.append(head)
        part.data.materials.append(tail)
        uv = part.data.uv_layers.active.data
        pixels = list(interior.pixels)
        width, height = interior.size
        for face in part.data.polygons:
            u = sum(uv[i].uv.x for i in face.loop_indices) / len(face.loop_indices)
            v = sum(uv[i].uv.y for i in face.loop_indices) / len(face.loop_indices)
            k = 4 * (min(height-1,max(0,int(v*height))) * width + min(width-1,max(0,int(u*width))))
            r,g,b = pixels[k:k+3]
            if face.center.y > 1.6 and r > .035 and r > max(g,b)*2.4:
                face.material_index = 2
            if face.center.y < -1.35 and abs(face.center.x) > .62 and .33 < face.center.z < .65 and min(r,g,b) > .12:
                face.material_index = 1

for source, axle, y, radius, x in zip(wheels, ['Front','Rear'], [-1.51,1.17], [.3305,.35545], [.926,.90]):
    mesh = source.data.copy()
    mesh.transform(source.matrix_world)
    mesh.materials.clear()
    mesh.materials.append(tire)
    # The visible disc is on the outside of the source wheel. Mirror the
    # opposite side with a half-turn, preserving normals and texture winding.
    for side, sign in [('L',-1),('R',1)]:
        pivot = bpy.data.objects.new('Wheel'+axle+side, None)
        bpy.context.collection.objects.link(pivot)
        pivot.location = (sign*x, y+.289, radius)
        wheel = bpy.data.objects.new('Tyre'+axle+side, mesh)
        bpy.context.collection.objects.link(wheel)
        wheel.parent = pivot
        wheel.rotation_euler.z = math.pi if sign > 0 else 0
    bpy.data.objects.remove(source, do_unlink=True)

outputs = []
for racing in [False, True]:
    if racing:
        for obj in list(bpy.context.scene.objects):
            if obj.type != 'MESH' or len(obj.data.polygons) < 500:
                continue
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            bpy.context.view_layer.objects.active = obj
            mod = obj.modifiers.new('Race detail', 'DECIMATE')
            mod.ratio = .48
            bpy.ops.object.modifier_apply(modifier=mod.name)
    path = root / 'public/assets' / ('veneno-lod.glb' if racing else 'veneno.glb')
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_animations=False, export_cameras=False, export_lights=False, export_yup=True)
    data = path.read_bytes()
    gltf = json.loads(data[20:20+struct.unpack_from('<I', data, 12)[0]])
    names = {n.get('name') for n in gltf['nodes']}
    assert all('Wheel'+a+s in names for a in ['Front','Rear'] for s in ['L','R'])
    outputs.append({'file':'assets/'+path.name, 'triangles':sum(gltf['accessors'][p['indices']]['count']//3 for m in gltf['meshes'] for p in m['primitives']), 'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
manifest = {'name':'Veneno community model','author':'hasapeta','upstreamAdaptation':'CryHam, Stunt Rally',
    'license':'CC BY (version unspecified by creator)','sourceCredit':(inbox/'about.txt').read_text(),
    'changes':'APEX RUSH fitted four wheel pivots, rebuilt paint, lamp, glass and interior materials, resized textures, and generated a race LOD.',
    'distribution':'Personal edition. Manufacturer authorization for public use has not been established.',
    'inputs':inputs,'assets':outputs}
(root/'public/licenses/veneno.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(outputs)
