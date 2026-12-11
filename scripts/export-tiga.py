"""Build a browser GLB and directional step timings from the Mixamo FBXs."""
import json
from pathlib import Path

import bpy
from mathutils import Vector


PROJECT = Path(__file__).resolve().parents[1]
SOURCE = PROJECT / "assets" / "tiga_fbx"
COMBAT_CLIPS = (
    "Fighting Idle", "Cross Punch", "Hook Punch",
    "Mma Kick (1)", "Roundhouse Kick", "Mma Kick", "Flying Kick",
)
STEPS = {
    "left": ("Long Left Side Step", 0, 1, ((12, "Left"), (25, "Right"))),
    "right": ("Medium Right Side Step", 0, -1, ((15, "Right"), (25, "Left"))),
    "back": ("Step_Backward", 1, 1, ((17, "Right"), (26, "Left"))),
    "forward": ("Medium Step Forward", 1, -1, ((18, "Left"), (28, "Right"))),
}
CLIPS = (*COMBAT_CLIPS, *(step[0] for step in STEPS.values()))
HIPS = "mixamorig:Hips"


def import_clip(name, path=None):
    previous = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=str(path if path is not None else SOURCE / f"{name}.fbx"),
                             use_anim=True, use_image_search=False)
    objects = set(bpy.data.objects) - previous
    rig, = (obj for obj in objects if obj.type == "ARMATURE")
    mesh, = (obj for obj in objects if obj.type == "MESH")
    return objects, rig, mesh


def simplify_hip_motion(rig, action, name, step=None):
    scene = bpy.context.scene
    hip = rig.pose.bones[HIPS]
    to_local = (rig.matrix_world @ hip.bone.matrix_local).to_3x3().inverted()
    slot = rig.animation_data.action_slot
    curves = action.layers[0].strips[0].channelbag(slot).fcurves
    channel = [next(f for f in curves if f.data_path == hip.path_from_id("location")
                    and f.array_index == i) for i in range(3)]
    first, last = map(round, action.frame_range)
    samples = []
    motion = []
    contacts = []
    contact_frames = dict(step[3]) if step else {}
    start = 0
    for frame in range(first, last + 1):
        scene.frame_set(frame)
        position = rig.matrix_world @ hip.head
        # The simulation supplies the dash and jump. Keep the hip crouch and a
        # little side-to-side weight transfer from the performance.
        extra_height = max(0, position.z - .62) if name == "Flying Kick" else 0
        removed = Vector((position.x * .78, position.y, extra_height))
        if step:
            _, axis, sign, _ = step
            removed[axis] = position[axis]
            if frame == first:
                start = position[axis]
            travel = (position[axis] - start) * sign
            motion.append(round(max(travel, motion[-1] if motion else 0), 6))
            if frame in contact_frames:
                toe = rig.pose.bones["mixamorig:" + contact_frames[frame] + "ToeBase"]
                point = rig.matrix_world @ toe.head - removed
                contacts.append([frame - first, round(-point.x, 5), round(-point.y, 5)])
        offset = to_local @ removed
        samples.append(hip.location.copy() - offset)

    for axis, curve in enumerate(channel):
        curve.keyframe_points.clear()
        curve.keyframe_points.add(len(samples))
        for frame, value in enumerate(samples, first):
            point = curve.keyframe_points[frame - first]
            point.co = frame, value[axis]
            point.interpolation = "LINEAR"
        curve.update()
    if step:
        return slot, {"clip": name, "first": first, "fps": scene.render.fps, "distance": motion, "contacts": contacts}
    return slot, None


def bind_signature(rig, mesh):
    return (
        len(mesh.data.vertices), len(mesh.data.polygons),
        tuple(
            (bone.name, bone.parent.name if bone.parent else None,
             tuple(round(x, 4) for row in bone.matrix_local for x in row))
            for bone in rig.data.bones
        ),
    )


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    model_rig = None
    clips = []
    profiles = {}
    by_clip = {step[0]: (key, step) for key, step in STEPS.items()}
    for name in CLIPS:
        objects, rig, mesh = import_clip(name)
        signature = bind_signature(rig, mesh)
        if model_rig is None:
            model_rig, model_mesh, model_signature = rig, mesh, signature
        elif signature != model_signature:
            raise ValueError(f"{name} does not have the same bind pose and mesh as {CLIPS[0]}")
        action = rig.animation_data.action
        action.name = name
        key, step = by_clip.get(name, (None, None))
        slot, profile = simplify_hip_motion(rig, action, name, step)
        if key:
            profiles[key] = profile
        action.use_fake_user = True
        rig.animation_data.action = None
        clips.append((name, action, slot))
        for obj in objects - {model_rig, model_mesh}:
            bpy.data.objects.remove(obj, do_unlink=True)

    for material in model_mesh.data.materials:
        if material and material.node_tree:
            for node in material.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image and not node.image.size[0]:
                    material.node_tree.nodes.remove(node)

    model_rig.name = "Tiga"
    model_mesh.name = "Tiga Skin"
    data = model_rig.animation_data
    for name, action, slot in clips:
        track = data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, int(action.frame_range[0]), action)
        strip.action_slot = slot
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_set(1)
    bpy.ops.export_scene.gltf(
        filepath=str(PROJECT / "assets" / "tiga.glb"), export_format="GLB",
        export_animation_mode="NLA_TRACKS", export_force_sampling=True,
        export_optimize_animation_size=True, export_image_format="JPEG",
        export_jpeg_quality=93,
    )
    with (PROJECT / "assets" / "tiga-steps.json").open("w", encoding="utf-8") as manifest:
        json.dump(profiles, manifest, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
