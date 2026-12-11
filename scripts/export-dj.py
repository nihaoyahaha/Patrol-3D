"""Retarget Patrol's Mixamo clips to dj.fbx and restore its matching GLB materials."""
import argparse
import json
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

from importlib.util import module_from_spec, spec_from_file_location


spec = spec_from_file_location("patrol_mixamo", Path(__file__).with_name("export-tiga.py"))
mixamo = module_from_spec(spec)
spec.loader.exec_module(mixamo)
finger_spec = spec_from_file_location("dj_finger_bind", Path(__file__).with_name("dj-finger-bind.py"))
finger_bind = module_from_spec(finger_spec)
finger_spec.loader.exec_module(finger_bind)

HERO_HEIGHT = 1.1422352
TOES = {side: "mixamorig:" + side + "ToeBase" for side in ("Left", "Right")}
DYING = "Dying"
IDLE = "Idle"
HIT_REACTIONS = ("Hit To Body", "Head Hit_left", "Head Hit_right")
FLYING_BACK = "FlyingBack"
GET_UP = "qisheng"
FORWARD_ROLL = "qianfangun"
STANDING = "zhanli"
THROW = "touzhi"
THROW_RELEASE_FRAME = 15


def surface_uv(mesh):
    return {tuple(round(n, 5) for n in datum.uv) for datum in mesh.uv_layers.active.data}


def load_target(fbx, material_source):
    bpy.ops.import_scene.fbx(filepath=str(fbx), use_anim=False, use_image_search=False)
    rig, = (obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
    mesh, = (obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    previous = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(material_source))
    reference_objects = set(bpy.data.objects) - previous
    reference, = (obj for obj in reference_objects if obj.type == "MESH")
    if len(reference.data.vertices) != len(mesh.data.vertices) or len(reference.data.polygons) != len(mesh.data.polygons):
        raise ValueError("The material donor must be the original mesh exported with the UV maps.")
    destination_uv, source_uv = surface_uv(mesh.data), surface_uv(reference.data)
    coverage = len(destination_uv.intersection(source_uv)) / len(destination_uv)
    if coverage < .97:
        raise ValueError(f"Material donor UV agreement {coverage:.1%} is too low for a reliable transfer.")
    print(f"DJ material UV agreement: {coverage:.2%}", flush=True)
    mesh.data.materials.clear()
    for material in reference.data.materials:
        mesh.data.materials.append(material)
    for obj in reference_objects:
        bpy.data.objects.remove(obj, do_unlink=True)

    # Keep the original silhouette and UV seams while skipping triangles too small to resolve in the game.
    bpy.context.view_layer.objects.active = mesh
    decimate = mesh.modifiers.new("Patrol browser geometry", "DECIMATE")
    decimate.ratio = min(1, 125000 / len(mesh.data.polygons))
    decimate.use_collapse_triangulate = True
    mesh.modifiers.move(len(mesh.modifiers) - 1, 0)
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    print(f"DJ browser mesh: {len(mesh.data.polygons)} triangles", flush=True)

    points = [mesh.matrix_world @ Vector(x) for x in mesh.bound_box]
    low, high = min(p.z for p in points), max(p.z for p in points)
    scale = HERO_HEIGHT / (high - low)
    rig.matrix_world = Matrix.Translation((0, 0, -low * scale)) @ Matrix.Scale(scale, 4) @ rig.matrix_world
    bpy.context.view_layer.update()
    rig.name, mesh.name = "Patrol DJ", "Patrol DJ Skin"
    return rig, mesh


def target_pose(rig):
    bind = {}
    for bone in rig.data.bones:
        p = bone.parent.name if bone.parent else None
        world = rig.matrix_world @ bone.matrix_local
        position, rotation, _ = world.decompose()
        if p:
            parent_position, parent_rotation, *_ = bind[p]
            inverse = parent_rotation.inverted()
            local_rotation = inverse @ rotation
            local_position = inverse @ (position - parent_position)
        else:
            local_rotation, local_position = rotation, position
        bind[bone.name] = (position, rotation, p, local_position, local_rotation)
    return bind


def write_curve(bag, path, values):
    for axis in range(len(values[0][1])):
        curve = bag.fcurves.new(data_path=path, index=axis)
        curve.keyframe_points.add(len(values))
        curve.keyframe_points.foreach_set("co", [number for frame, value in values for number in (frame, value[axis])])
        for point in curve.keyframe_points:
            point.interpolation = "LINEAR"
        curve.update()


def retarget(source, rig, bind, name, step):
    scene = bpy.context.scene
    reference_action = source.animation_data.action
    first, last = map(round, reference_action.frame_range)
    profile = None
    if name not in (DYING, GET_UP, FORWARD_ROLL, THROW):
        _, profile = mixamo.simplify_hip_motion(source, reference_action, name, step)
    source_bones = source.data.bones
    rest_corrections = {}
    up = Vector((0, 1, 0))
    use_calibrated_hands = name in (IDLE, FLYING_BACK, GET_UP, FORWARD_ROLL) or name in HIT_REACTIONS
    for key, (_, target_rotation, *_) in bind.items():
        # Idle and hit reactions use the calibrated DJ fingers at runtime.
        if key not in source_bones or (use_calibrated_hands and "Hand" in key and not key.endswith("Hand")):
            continue
        source_rotation = (source.matrix_world @ source_bones[key].matrix_local).to_quaternion()
        # Align the rest axes before adding motion: DJ has a T-pose while the
        # source's relaxed shoulders already point downward. Keep DJ's twist.
        swing = (target_rotation @ up).rotation_difference(source_rotation @ up)
        rest_corrections[key] = source_rotation.inverted() @ swing @ target_rotation
    source_hip = source.matrix_world @ source.data.bones[mixamo.HIPS].head_local
    destination_hip = (rig.matrix_world @ rig.data.bones[mixamo.HIPS].matrix_local).to_3x3().inverted()
    if name in (DYING, FORWARD_ROLL, THROW):
        scene.frame_set(first)
        initial_hip = source.matrix_world @ source.pose.bones[mixamo.HIPS].head
        scale = rig.matrix_world.to_scale().x / source.matrix_world.to_scale().x
    channels = {key: [] for key in bind}
    elevation, contacts, forward_travel = [], [], []
    contact_frames = dict(step[3]) if step else {}
    pose = source.pose.bones
    for frame in range(first, last + 1):
        scene.frame_set(frame)
        positions, orientations = {}, {}
        offset = source.matrix_world @ pose[mixamo.HIPS].head - source_hip
        if name == DYING:
            offset.x -= initial_hip.x - source_hip.x
            offset.y -= initial_hip.y - source_hip.y
            offset *= scale
        elif name in (FORWARD_ROLL, THROW):
            # Game forward is Blender -Y. Export that translation separately so
            # the character can stop at walls and at the opponent's collider.
            travel = (initial_hip.y - source_hip.y - offset.y) * scale
            forward_travel.append(round(max(forward_travel[-1] if forward_travel else 0, travel), 5))
            offset.x -= initial_hip.x - source_hip.x
            offset.y = 0
            offset *= scale
        for key, (_, _, parent, local_position, local_rotation) in bind.items():
            reference = pose.get(key)
            base_rotation = orientations[parent] @ local_rotation if parent else local_rotation
            correction = rest_corrections.get(key)
            desired = ((source.matrix_world @ reference.matrix).to_quaternion() @ correction
                       if reference and correction is not None else base_rotation)
            orientations[key] = desired
            positions[key] = positions[parent] + orientations[parent] @ local_position if parent else local_position + offset
            rotation = (base_rotation.inverted() @ desired).normalized()
            if channels[key]:
                rotation.make_compatible(channels[key][-1][1])
            channels[key].append((frame, rotation))
        if name not in (DYING, FORWARD_ROLL, THROW):
            original_floor = min((source.matrix_world @ pose[key].head).z for key in TOES.values())
            target_floor = min(positions[key].z for key in TOES.values())
            offset.z += max(-.15, min(.15, original_floor - target_floor))
        elevation.append((frame, destination_hip @ offset))
        if frame in contact_frames:
            toe = positions[TOES[contact_frames[frame]]]
            contacts.append([frame - first, round(-toe.x, 5), round(-toe.y, 5)])
    if profile:
        profile["contacts"] = contacts
    if name in (FORWARD_ROLL, THROW):
        profile = {"clip": name, "fps": 30, "first": first, "travel": forward_travel, "duration": (last - first) / 30}
    action = bpy.data.actions.new(name)
    slot = action.slots.new("OBJECT", rig.name)
    strip = action.layers.new(name).strips.new(type="KEYFRAME")
    bag = strip.channelbag(slot, ensure=True)
    for key, values in channels.items():
        bone = rig.pose.bones[key]
        bone.rotation_mode = "QUATERNION"
        write_curve(bag, bone.path_from_id("rotation_quaternion"), values)
    write_curve(bag, rig.pose.bones[mixamo.HIPS].path_from_id("location"), elevation)
    return action, slot, profile


def dying_profile(rig, mesh, action, slot):
    """Bake sole, knee and torso contact against the floor and track the fall."""
    scene = bpy.context.scene
    data = rig.animation_data_create()
    data.action, data.action_slot = action, slot
    hip = rig.pose.bones[mixamo.HIPS]
    to_local = (rig.matrix_world @ hip.bone.matrix_local).to_3x3().inverted()
    bag = action.layers[0].strips[0].channelbag(slot)
    path = hip.path_from_id("location")
    first, last = map(round, action.frame_range)
    samples, positions = [], []
    vertices = np.empty(len(mesh.data.vertices) * 3, dtype=np.float32)
    fps = 30
    for frame in range(first, last + 1):
        scene.frame_set(frame)
        lift = .002 - skinned_floor(mesh, vertices)
        samples.append((frame, hip.location + to_local @ Vector((0, 0, lift))))

        def point(name):
            x, y, z = rig.matrix_world @ rig.pose.bones["mixamorig:" + name].head
            return [-x, z + lift, -y]

        positions.append({name: point(name) for name in
                          ("Hips", "Spine2", "Head", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot",
                           "LeftHand", "RightHand")})
    data.action = None
    for curve in list(bag.fcurves):
        if curve.data_path == path:
            bag.fcurves.remove(curve)
    write_curve(bag, path, samples)
    def rounded(point):
        return [round(value, 5) for value in point]

    frames = [rounded([*row["Hips"], *row["Spine2"], *row["Head"], *row["LeftFoot"], *row["RightFoot"],
                       *row["LeftHand"], *row["RightHand"]])
              for row in positions]
    # Knees and chest meet the floor at these editorial beats in the supplied clip.
    knee = min(44 - first, last - first)
    chest = min(72 - first, last - first)
    cues = [
        {"at": knee / fps, "point": rounded(positions[knee]["LeftLeg"]), "kind": "knee"},
        {"at": chest / fps, "point": rounded(positions[chest]["Spine2"]), "kind": "body"}
    ]
    return {"clip": DYING, "fps": fps, "duration": (last - first) / fps, "frames": frames, "cues": cues}


def skinned_floor(mesh, vertices):
    evaluated = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    evaluated.data.vertices.foreach_get("co", vertices)
    world = evaluated.matrix_world
    return float((vertices.reshape(-1, 3) @ np.array(world[2][:3])).min() + world[2][3])


def ground_hip_motion(rig, mesh, action, slot, first, last):
    scene = bpy.context.scene
    data = rig.animation_data_create()
    data.action, data.action_slot = action, slot
    hip = rig.pose.bones[mixamo.HIPS]
    to_local = (rig.matrix_world @ hip.bone.matrix_local).to_3x3().inverted()
    vertices = np.empty(len(mesh.data.vertices) * 3, dtype=np.float32)
    grounded = []
    for frame in range(first, last + 1):
        scene.frame_set(frame)
        floor = skinned_floor(mesh, vertices)
        grounded.append((frame, hip.location + to_local @ Vector((0, 0, .002 - floor))))
    data.action = None
    path = hip.path_from_id("location")
    bag = action.layers[0].strips[0].channelbag(slot)
    for curve in list(bag.fcurves):
        if curve.data_path == path:
            bag.fcurves.remove(curve)
    write_curve(bag, path, grounded)


def throw_profile(rig, action, slot, profile):
    scene = bpy.context.scene
    data = rig.animation_data_create()
    data.action, data.action_slot = action, slot
    hand = rig.pose.bones["mixamorig:RightHand"]
    knuckle = rig.pose.bones["mixamorig:RightHandMiddle1"]
    first, last = map(round, action.frame_range)
    palms = []
    for frame in range(first, last + 1):
        scene.frame_set(frame)
        x, y, z = rig.matrix_world @ hand.head.lerp(knuckle.head, .62)
        palms.append([round(value, 5) for value in (-x, z, -y)])
    data.action = None
    profile["releaseFrame"] = THROW_RELEASE_FRAME - first
    profile["palms"] = palms
    return profile


def flying_back_path(source, mesh):
    scene = bpy.context.scene
    first, last = map(round, source.animation_data.action.frame_range)
    hip = source.pose.bones[mixamo.HIPS]
    scene.frame_set(first)
    origin = source.matrix_world @ hip.head
    vertices = np.empty(len(mesh.data.vertices) * 3, dtype=np.float32)
    travel, lift = [], []
    for frame in range(first, last + 1):
        scene.frame_set(frame)
        back = (source.matrix_world @ hip.head).y - origin.y
        travel.append(round(max(0, back, travel[-1] if travel else 0), 5))
        lift.append(round(max(0, skinned_floor(mesh, vertices) - .012), 5))
    peak = max(range(len(lift)), key=lift.__getitem__)
    landing = next((i for i in range(peak + 1, len(lift)) if lift[i] < .014), len(lift) - 1)
    lift[landing:] = [0] * (len(lift) - landing)
    return {"clip": FLYING_BACK, "fps": 30, "first": first, "travel": travel, "lift": lift, "landingAt": landing / 30}


def flying_back_recovery(rig, mesh, action, slot, animations, profile, get_up=None):
    """Join the landed pose to the get-up motion and ground the result."""
    scene = bpy.context.scene
    data = rig.animation_data_create()
    bones = tuple(rig.pose.bones)
    hip = rig.pose.bones[mixamo.HIPS]
    first, last = map(round, action.frame_range)

    def sample(clip, clip_slot, frame):
        data.action, data.action_slot = clip, clip_slot
        scene.frame_set(frame)
        return ([bone.rotation_quaternion.copy() for bone in bones], hip.location.copy())

    frames = [sample(action, slot, frame) for frame in range(first, last + 1)]
    _, idle, idle_slot = animations[0]
    standing = sample(idle, idle_slot, round(idle.frame_range[0]))
    hip_space = (rig.matrix_world @ hip.bone.matrix_local).to_3x3()
    to_local = hip_space.inverted()

    def blend_poses(a, b, count):
        for frame in range(1, count + 1):
            t = frame / count
            t = t * t * (3 - 2 * t)
            yield ([qa.slerp(qb, t) for qa, qb in zip(a[0], b[0])], a[1].lerp(b[1], t))

    start = frames[-1]
    if get_up:
        clip, clip_slot = get_up
        begin, end = map(round, clip.frame_range)
        rising = [sample(clip, clip_slot, frame) for frame in range(begin, end + 1)]
        # The source starts far from its origin. Anchor both ends, keeping the
        # horizontal hip movement inside the roll and the rise.
        offset_in = hip_space @ (start[1] - rising[0][1])
        offset_out = hip_space @ (standing[1] - rising[-1][1])
        offset_in.z = offset_out.z = 0
        rising = [(q, p + to_local @ offset_in.lerp(offset_out, i / max(1, end - begin)))
                  for i, (q, p) in enumerate(rising)]
        frames.extend([start] * 2)
        frames.extend(blend_poses(start, rising[0], 5))
        profile["getUpStart"] = (len(frames) - 1) / profile["fps"]
        frames.extend(rising[1:])
        profile["getUpEnd"] = (len(frames) - 1) / profile["fps"]
        frames.extend(blend_poses(rising[-1], standing, 9))
    else:
        defeat = next(((clip, clip_slot) for name, clip, clip_slot in animations if name == DYING), None)
        if defeat:
            clip, clip_slot = defeat
            kneeling = sample(clip, clip_slot, min(44, round(clip.frame_range[1])))
        else:
            kneeling = frames[min(5, len(frames) - 1)]
        frames.extend([start] * 3)
        frames.extend(blend_poses(start, kneeling, 13))
        frames.extend(blend_poses(kneeling, standing, 14))

    data.action = None
    bag = action.layers[0].strips[0].channelbag(slot)
    for curve in list(bag.fcurves):
        bag.fcurves.remove(curve)
    for index, bone in enumerate(bones):
        values = []
        is_digit = "Hand" in bone.name and not bone.name.endswith("Hand")
        for i, (rotations, _) in enumerate(frames, first):
            q = rotations[index].copy()
            if is_digit:
                q.identity()
            if values:
                q.make_compatible(values[-1][1])
            values.append((i, q))
        write_curve(bag, bone.path_from_id("rotation_quaternion"), values)
    path = hip.path_from_id("location")
    write_curve(bag, path, [(i, p) for i, (_, p) in enumerate(frames, first)])

    # Bake the low point at the floor. The simulation supplies the authored
    # vertical path above the local terrain as well as horizontal travel.
    ground_hip_motion(rig, mesh, action, slot, first, first + len(frames) - 1)
    profile["duration"] = (len(frames) - 1) / profile["fps"]
    data.action, data.action_slot = action, slot
    contact_bones = [rig.pose.bones["mixamorig:" + name] for name in
                     ("Hips", "Spine2", "Head", "LeftFoot", "RightFoot", "LeftHand", "RightHand")]
    profile["frames"] = []
    for frame in range(first, first + len(profile["travel"])):
        scene.frame_set(frame)
        points = []
        for bone in contact_bones:
            x, y, z = rig.matrix_world @ bone.head
            points.extend(round(v, 5) for v in (-x, z, -y))
        profile["frames"].append(points)
    data.action = None
    return profile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fbx", type=Path)
    parser.add_argument("material_source", type=Path)
    parser.add_argument("--standing-fbx", type=Path, default=mixamo.SOURCE / f"{STANDING}.fbx")
    parser.add_argument("--output", type=Path, default=mixamo.PROJECT / "assets")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rig, mesh = load_target(args.fbx.resolve(), args.material_source.resolve())
    finger_bind.correct_finger_bind(rig, mesh)
    bind = target_pose(rig)
    profiles, animations = {"fingerBind": 2}, []
    step_by_clip = {step[0]: (key, step) for key, step in mixamo.STEPS.items()}
    idle = IDLE if (mixamo.SOURCE / f"{IDLE}.fbx").is_file() else "Fighting Idle"
    clips = tuple(idle if name == "Fighting Idle" else name for name in mixamo.CLIPS)
    if (mixamo.SOURCE / f"{DYING}.fbx").is_file():
        clips = (*clips, DYING)
    clips = (*clips, *(name for name in (*HIT_REACTIONS, FLYING_BACK, FORWARD_ROLL, THROW) if (mixamo.SOURCE / f"{name}.fbx").is_file()))
    if args.standing_fbx.is_file():
        clips = (*clips, STANDING)
    for name in clips:
        objects, source, source_mesh = mixamo.import_clip(name, args.standing_fbx.resolve() if name == STANDING else None)
        flight = flying_back_path(source, source_mesh) if name == FLYING_BACK else None
        key, step = step_by_clip.get(name, (None, None))
        result = retarget(source, rig, bind, name, step)
        action, slot, profile = result
        if key:
            profiles[key] = profile
        if name == DYING:
            profiles["defeat"] = dying_profile(rig, mesh, action, slot)
        if name == FORWARD_ROLL:
            ground_hip_motion(rig, mesh, action, slot, *map(round, action.frame_range))
            profiles["forwardRoll"] = profile
        if name == STANDING:
            first, last = map(round, action.frame_range)
            ground_hip_motion(rig, mesh, action, slot, first, last)
            profiles["standing"] = {"clip": name, "first": first, "fps": 30, "duration": (last - first) / 30}
        if name == THROW:
            ground_hip_motion(rig, mesh, action, slot, *map(round, action.frame_range))
            profiles["energyThrow"] = throw_profile(rig, action, slot, profile)
        if flight:
            get_up = None
            if (mixamo.SOURCE / f"{GET_UP}.fbx").is_file():
                extra, recovery_source, _ = mixamo.import_clip(GET_UP)
                recovery_action, recovery_slot, _ = retarget(recovery_source, rig, bind, GET_UP, None)
                get_up = recovery_action, recovery_slot
                for obj in extra:
                    bpy.data.objects.remove(obj, do_unlink=True)
                print(f"DJ retargeted: {GET_UP}", flush=True)
            profiles["flyingBack"] = flying_back_recovery(rig, mesh, action, slot, animations, flight, get_up)
        animations.append((name, action, slot))
        for obj in objects:
            bpy.data.objects.remove(obj, do_unlink=True)
        print(f"DJ retargeted: {name}", flush=True)

    tracks = rig.animation_data_create().nla_tracks
    for name, action, slot in animations:
        track = tracks.new()
        track.name = name
        strip = track.strips.new(name, int(action.frame_range[0]), action)
        strip.action_slot = slot
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_set(1)
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(output / "giant-dj.glb"), export_format="GLB",
                             export_animation_mode="NLA_TRACKS", export_force_sampling=True,
                             export_optimize_animation_size=True)
    (output / "giant-dj-steps.json").write_text(json.dumps(profiles, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
