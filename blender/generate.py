"""Build and export the Patrol artwork using Blender's glTF 2.0 exporter."""
from pathlib import Path
import argparse
import json
import sys
import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent


def linear(channel):
    v = int(channel, 16) / 255.0
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def rgba(hex_color):
    return tuple(linear(hex_color[i:i + 2]) for i in (1, 3, 5)) + (1.0,)


def point(item):
    return Vector((item[0], item[2], item[1]))


def make_material(kind, glow):
    key = f"{kind}.{glow}"
    found = bpy.data.materials.get(key)
    if found:
        return found
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    mat.use_backface_culling = False
    tree = mat.node_tree
    bsdf = tree.nodes.get("Principled BSDF")
    paint = tree.nodes.new("ShaderNodeVertexColor")
    paint.layer_name = "Paint"
    tree.links.new(paint.outputs["Color"], bsdf.inputs["Base Color"])
    hull = kind in ("", "airframe", "control")
    bsdf.inputs["Roughness"].default_value = 0.47 if kind == "airframe" else 0.55 if hull else 0.84
    bsdf.inputs["Metallic"].default_value = 0.43 if kind == "airframe" else 0.34 if hull else 0.035
    if kind == "canopy":
        bsdf.inputs["Metallic"].default_value = 0.62
        bsdf.inputs["Roughness"].default_value = 0.19
        bsdf.inputs["Coat Weight"].default_value = 1.0
        bsdf.inputs["Coat Roughness"].default_value = 0.12
    if glow:
        tint = {"head": "#ff8651", "fin": "#ae318e", "navRed": "#e84851", "navGreen": "#58d4ae"}
        strength = {"head": 0.56, "fin": 0.14, "navRed": 0.81, "navGreen": 0.81}
        bsdf.inputs["Emission Color"].default_value = rgba(tint.get(kind, "#f68c53"))
        bsdf.inputs["Emission Strength"].default_value = strength.get(kind, 0.39)
        bsdf.inputs["Roughness"].default_value = 0.51
    return mat


def empty(name, parent=None):
    node = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(node)
    node.parent = parent
    return node


def create_part(description, parent, name=None):
    root = empty(name or description["name"], parent)
    root.location = point(description["pivot"])
    root["part"] = description["name"]
    shades = sorted({face.get("glow", 0) for face in description["faces"]})
    for glow in shades:
        coords, triangles, colors = [], [], []
        for face in description["faces"]:
            if face.get("glow", 0) != glow:
                continue
            points = face["points"]
            for i in range(1, len(points) - 1):
                index = len(coords)
                coords.extend(point(points[k]) for k in (0, i + 1, i))
                triangles.append((index, index + 1, index + 2))
                colors.append(rgba(face["color"]))
        mesh = bpy.data.meshes.new(root.name + "_Geo")
        mesh.from_pydata(coords, [], triangles)
        mesh.update()
        node = bpy.data.objects.new(root.name + "_Surface", mesh)
        bpy.context.collection.objects.link(node)
        node.parent = root
        mesh.materials.append(make_material(description["kind"], glow))
        paint = mesh.color_attributes.new(name="Paint", type="FLOAT_COLOR", domain="CORNER")
        for polygon, color in zip(mesh.polygons, colors):
            for i in polygon.loop_indices:
                paint.data[i].color = color
    return root


def create_fighter(data):
    root = empty("Fighter")
    for part in data["fighter"]:
        create_part(part, root)


def create_kaiju(data):
    root = empty("Kaiju")
    parts = {part["name"]: part for part in data["kaiju"]}
    copies = {}
    for entry in data["kaijuLayout"]:
        part = entry["part"]
        count = copies.get(part, 0)
        copies[part] = count + 1
        label = part if not count else f"{part}_{count}"
        obj = create_part(parts[part], root, label)
        basis = entry["b"]
        matrix = Matrix(tuple(point(basis[key]) * entry["size"] for key in ("right", "forward", "up"))).transposed()
        obj.matrix_local = matrix.to_4x4()
        obj.location = point(entry["p"])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=HERE.parent / "assets")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    target = args.out.resolve()
    target.mkdir(parents=True, exist_ok=True)
    data = json.loads((HERE / "blueprints.json").read_text(encoding="utf-8"))
    for name, build in (("fighter", create_fighter), ("kaiju", create_kaiju)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        build(data)
        bpy.ops.export_scene.gltf(filepath=str(target / (name + ".glb")), export_format="GLB",
                                  export_extras=True, export_yup=True)
        print(f"Exported {target / (name + '.glb')}")


if __name__ == "__main__":
    main()
