"""Rest-pose correction measured on the DJ glove, in wrist-local centimetres."""

import bpy
from mathutils import Vector


LANDMARKS = {
    "Left": {
        "Index": [(1.96, 6.72, -.149), (2.02, 8.38, -.019), (2.02, 10.08, .044), (2, 11.93, -.024)],
        "Middle": [(.52, 6.86, -.338), (.64, 8.78, -.243), (.74, 10.66, -.193), (.92, 12.38, -.201)],
        "Ring": [(-.63, 6.73, -.214), (-.65, 8.55, -.180), (-.57, 10.22, -.127), (-.52, 11.95, -.213)],
        "Pinky": [(-1.96, 6.20, -.004), (-2, 7.50, -.025), (-1.93, 8.87, -.008), (-1.82, 10.23, -.040)],
    },
    "Right": {
        "Index": [(1.85, 6.90, -.193), (1.93, 8.58, -.029), (2.06, 10.25, .037), (2.12, 12.05, -.050)],
        "Middle": [(.53, 7.01, -.377), (.62, 9.05, -.249), (.72, 10.89, -.190), (.78, 12.69, -.249)],
        "Ring": [(-.61, 6.86, -.240), (-.59, 8.81, -.183), (-.55, 10.48, -.155), (-.45, 12.14, -.219)],
        "Pinky": [(-1.97, 6.39, -.036), (-1.95, 7.76, -.035), (-1.90, 9.09, 0), (-1.82, 10.50, -.052)],
    },
}


def transition(point, joint, radius):
    t = max(0, min(1, (point - joint + radius) / (2 * radius)))
    return t * t * (3 - 2 * t)


def lane_at(joints, y):
    for a, b in zip(joints, joints[1:]):
        if y <= b[1]:
            blend = max(0, (y - a[1]) / (b[1] - a[1]))
            return (a[0] + (b[0] - a[0]) * blend, a[2] + (b[2] - a[2]) * blend)
    return joints[-1][0], joints[-1][2]


def correct_finger_bind(rig, mesh):
    """Move each hinge to the glove's crease and rebuild only its hand weights."""
    bones = rig.data.bones
    world = rig.matrix_world.copy()
    armature_space = world.inverted()
    hand_frames = {}
    edits = {}
    for side, digits in LANDMARKS.items():
        prefix = "mixamorig:" + side + "Hand"
        wrist = world @ bones[prefix].head_local
        index = world @ bones[prefix + "Index1"].head_local
        pinky = world @ bones[prefix + "Pinky1"].head_local
        y = ((index + pinky) * .5 - wrist).normalized()
        x = (index - pinky - y * (index - pinky).dot(y)).normalized()
        z = y.cross(x)
        if z.dot(world @ bones[prefix + "Thumb1"].head_local - wrist) < 0:
            z.negate()
        hand_frames[side] = (wrist, x, y, z)
        for digit, landmarks in digits.items():
            points = [armature_space @ (wrist + (x * a + y * b + z * c) / 100)
                      for a, b, c in landmarks]
            for i, point in enumerate(points):
                name = prefix + digit + str(i + 1)
                bone = bones[name]
                tail = points[i + 1] if i < 3 else point + bone.tail_local - bone.head_local
                edits[name] = (point, tail)

    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name in edits:
        rig.data.edit_bones[name].use_connect = False
    for name, (head, tail) in edits.items():
        bone = rig.data.edit_bones[name]
        normal = bone.matrix.to_3x3() @ Vector((0, 0, 1))
        bone.head, bone.tail = head, tail
        bone.align_roll(normal)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()

    groups = mesh.vertex_groups
    mesh_world = mesh.matrix_world.copy()
    changed = 0
    for side, digits in LANDMARKS.items():
        prefix = "mixamorig:" + side + "Hand"
        wrist_group = groups[prefix].index
        finger_groups = {digit: [groups[prefix + digit + str(i)].index for i in (1, 2, 3)]
                         for digit in digits}
        writable = {wrist_group, *(i for chain in finger_groups.values() for i in chain)}
        wrist, across, forward, palm = hand_frames[side]
        for vertex in mesh.data.vertices:
            weights = {g.group: g.weight for g in vertex.groups if g.group in writable}
            available = sum(weights.values())
            if available < .15:
                continue
            offset = (mesh_world @ vertex.co - wrist) * 100
            x, y, z = (offset.dot(axis) for axis in (across, forward, palm))
            if y < 5.65:
                continue
            def lane_score(digit):
                cx, cz = lane_at(digits[digit], y)
                old_support = sum(weights.get(i, 0) for i in finger_groups[digit])
                return (x - cx) ** 2 + .22 * (z - cz) ** 2 - .16 * old_support

            digit = min(digits, key=lane_score)
            cx, cz = lane_at(digits[digit], y)
            if abs(x - cx) > .85 or abs(z - cz) > 1.45:
                continue
            chain = finger_groups[digit]
            base, middle, end = (joint[1] for joint in digits[digit][:3])
            first = transition(y, base, .55)
            if first < .002:
                continue
            second = transition(y, middle, .38)
            third = transition(y, end, .34)
            desired = {
                wrist_group: 1 - first,
                chain[0]: first * (1 - second),
                chain[1]: second * (1 - third),
                chain[2]: third,
            }
            for group in {*weights, *desired}:
                weight = desired.get(group, 0) * available
                if weight > .0001:
                    groups[group].add([vertex.index], weight, "REPLACE")
                elif group in weights:
                    groups[group].remove([vertex.index])
            changed += 1
    print(f"DJ finger bind: {len(edits)} pivots/endpoints and {changed} reweighted vertices", flush=True)
