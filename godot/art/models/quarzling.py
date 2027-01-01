# Baut quarzling.glb: die eigene Probekreatur (eigener Entwurf, keine Vorlage), samt Skelett und vier Bewegungen.
#   pip install bpy numpy   (bpy = Blender als Python-Modul, hier 5.3)
#   python quarzling.py [ziel.glb]
# Blender: Z oben, Blick nach -Y. In Godot schaut die Figur nach +Z, Füße im Ursprung.
import math, os, random, sys
import bpy, bmesh
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "quarzling.glb")
FPS = 30
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS


def material(name, color, rough, metal=0.0, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Emission Color"].default_value = (*color, 1)
    b.inputs["Emission Strength"].default_value = glow
    return m


MATS = {
    "Haut": material("Haut", (0.045, 0.05, 0.085), 0.8),
    "Panzer": material("Panzer", (0.62, 0.53, 0.45), 0.5, 0.15),
    "Kristall": material("Kristall", (0.15, 0.75, 0.85), 0.12, 0.0, 0.22),   # Farbe setzt Godot nach dem Attribut
    "Glut": material("Glut", (0.15, 0.80, 1.0), 0.5, 0.0, 1.6),
}
parts = []   # (Objekt, Knochen oder None = automatische Gewichte)


def add(name, bm, mats, bone, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(MATS[m])
    for p in me.polygons:
        p.use_smooth = smooth
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    parts.append((ob, bone))
    return ob


def apply_mods(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    ob.data = me


# --- Skelett: Name -> (Kopf, Ende, Eltern) ---
B = {
    "wurzel": ((0, 0.5, 0.0), (0, 0.5, 0.25), None),
    "huefte": ((0, 0.55, 0.72), (0, 0.10, 0.78), "wurzel"),
    "brust": ((0, 0.10, 0.78), (0, -0.48, 0.80), "huefte"),
    "hals": ((0, -0.48, 0.80), (0, -0.82, 0.86), "brust"),
    "kopf": ((0, -0.82, 0.86), (0, -1.25, 0.70), "hals"),
    "schweif1": ((0, 0.60, 0.70), (0, 0.90, 0.62), "huefte"),
    "schweif2": ((0, 0.90, 0.62), (0, 1.15, 0.60), "schweif1"),
    "schweif3": ((0, 1.15, 0.60), (0, 1.38, 0.68), "schweif2"),
}
LEGS = {}
for s, sx in (("L", 1), ("R", -1)):
    LEGS["v" + s] = [(0.40 * sx, -0.38, 0.72), (0.56 * sx, -0.30, 0.38), (0.54 * sx, -0.46, 0.10), (0.54 * sx, -0.68, 0.06)]
    LEGS["h" + s] = [(0.34 * sx, 0.50, 0.66), (0.48 * sx, 0.40, 0.36), (0.48 * sx, 0.60, 0.10), (0.48 * sx, 0.38, 0.06)]
for n, (a, b, c, d) in LEGS.items():
    B["ober_" + n] = (a, b, "brust" if n[0] == "v" else "huefte")
    B["unter_" + n] = (b, c, "ober_" + n)
    B["fuss_" + n] = (c, d, "unter_" + n)

# --- Haut: Kugelketten entlang der Knochen, zu einer Fläche verschmolzen ---
bm = bmesh.new()
def chain(a, b, ra, rb, n=7, sx=1.0):
    a, b = Vector(a), Vector(b)
    for i in range(n):
        t = i / (n - 1)
        r = ra + (rb - ra) * t
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1, matrix=Matrix.Translation(a.lerp(b, t)) @ Matrix.Diagonal((r * sx, r, r, 1)))
chain((0, 0.55, 0.68), (0, 0.10, 0.74), 0.34, 0.40, sx=1.1)
chain((0, 0.10, 0.74), (0, -0.42, 0.78), 0.40, 0.42, sx=1.1)
chain((0, -0.42, 0.78), (0, -0.85, 0.85), 0.34, 0.20)
chain((0, -0.85, 0.84), (0, -1.12, 0.72), 0.19, 0.12)
chain((0, 0.60, 0.70), (0, 0.90, 0.62), 0.27, 0.16)
chain((0, 0.90, 0.62), (0, 1.38, 0.68), 0.16, 0.08, 10)
for n, (a, b, c, d) in LEGS.items():
    k = 1.0 if n[0] == "v" else 0.92
    chain(a, b, 0.27 * k, 0.15 * k)
    chain(b, c, 0.15 * k, 0.12 * k)
    chain(c, d, 0.14 * k, 0.11 * k, 5)
skin = add("haut", bm, ["Haut"], None, True)
m = skin.modifiers.new("r", "REMESH"); m.mode = "VOXEL"; m.voxel_size = 0.03
m = skin.modifiers.new("s", "SMOOTH"); m.factor = 0.6; m.iterations = 10
m = skin.modifiers.new("d", "DECIMATE"); m.ratio = 0.22
apply_mods(skin)
for p in skin.data.polygons:
    p.use_smooth = True


# --- Panzerplatten: gebogene Schalen, hinten ausgestellt und spitz, Rand leuchtet ---
EXTRA = {}   # zusätzliche Knochen: Platten und Kristalle fliegen bei der Zerstörung einzeln weg
def plate(name, y, z, rx, rz, length, parent, arc=100, flare=0.10, tip=0.14, thick=0.045):
    nu, nv = 14, 4
    bm = bmesh.new()
    grid = []
    for j in range(nv + 1):
        v = j / nv
        row = []
        for i in range(nu + 1):
            u = 2 * i / nu - 1
            a = math.radians(arc) * u
            f = 1 + flare * v ** 1.6 + 0.035 * (1 - min(1, abs(u) * 5))   # Grat in der Mitte
            yy = y + length * v + tip * v * (1 - abs(u) ** 1.3) - 0.10 * abs(u) ** 2 * (1 - v)
            row.append(bm.verts.new((rx * f * math.sin(a), yy, z + rz * f * math.cos(a))))
        grid.append(row)
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
    bone = "platte_" + name
    ob = add(bone, bm, ["Panzer", "Glut"], bone, True)
    m = ob.modifiers.new("s", "SOLIDIFY"); m.thickness = thick; m.offset = 1; m.material_offset_rim = 1
    apply_mods(ob)
    EXTRA[bone] = ((0, y, z + rz), (0, y + length, z + rz), parent)

plate("1", -0.72, 0.76, 0.33, 0.33, 0.24, "hals", 95)
plate("2", -0.52, 0.72, 0.52, 0.48, 0.30, "brust", 92)
plate("3", -0.24, 0.72, 0.54, 0.52, 0.30, "brust", 96)
plate("4", 0.05, 0.70, 0.53, 0.50, 0.30, "huefte", 98)
plate("5", 0.34, 0.68, 0.47, 0.44, 0.30, "huefte", 98)
plate("6", 0.64, 0.62, 0.31, 0.30, 0.24, "schweif1", 100, 0.08, 0.10)
plate("7", 0.90, 0.58, 0.21, 0.21, 0.20, "schweif2", 100, 0.08, 0.08)


def hull(name, pts, mats, bone, bevel=0.012):
    bm = bmesh.new()
    for p in pts:
        bm.verts.new(p)
    r = bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=list({v for v in r["geom_interior"] + r["geom_unused"] if isinstance(v, bmesh.types.BMVert)}), context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
    return add(name, bm, mats, bone)


# Maske: kantiger Steinkeil ohne Augen, ein senkrechter Lichtspalt
mir = lambda pts: pts + [(-x, y, z) for x, y, z in pts if x]
hull("maske", mir([(0, -1.30, 0.52), (0.09, -1.27, 0.60), (0.11, -1.22, 0.44), (0.24, -1.02, 0.84), (0.20, -0.84, 1.04), (0, -1.16, 0.96),
                   (0, -0.76, 1.12), (0.25, -0.90, 0.60), (0.15, -1.20, 0.80)]), ["Panzer"], "kopf", 0.016)
hull("spalt", mir([(0, -1.345, 0.56), (0.024, -1.26, 0.74), (0, -0.90, 1.115), (0, -1.0, 0.8), (0.030, -1.15, 0.94), (0, -1.20, 0.985)]), ["Glut"], "kopf", 0)
for sx in (1, -1):   # Wangenschilde, nach hinten außen gezogen
    hull("wange%d" % sx, [(x * sx, y, z) for x, y, z in ((0.15, -1.16, 0.66), (0.20, -1.06, 0.84), (0.40, -0.72, 0.74), (0.22, -1.00, 0.50), (0.17, -0.90, 0.70), (0.30, -0.80, 0.60))], ["Panzer"], "kopf", 0.012)


def crystal(name, base, direction, length, radius, parent, sides=6):
    d = Vector(direction).normalized()
    q = d.to_track_quat("Z", "Y")
    base = Vector(base)
    bm = bmesh.new()
    rings = []
    spin = random.random()
    for h, r in ((-0.12, 0.75), (0.15, 1.0), (0.66, 0.86)):
        rings.append([bm.verts.new(base + q @ Vector((math.cos(TAU * (i + spin) / sides) * radius * r, math.sin(TAU * (i + spin) / sides) * radius * r,
                      h * length + (random.uniform(-0.05, 0.05) * length if h > 0.5 else 0)))) for i in range(sides)])
    top = bm.verts.new(base + q @ Vector((radius * 0.25, 0, length)))
    for lo, hi in zip(rings, rings[1:]):
        for i in range(sides):
            bm.faces.new((lo[i], lo[(i + 1) % sides], hi[(i + 1) % sides], hi[i]))
    for i in range(sides):
        bm.faces.new((rings[-1][i], rings[-1][(i + 1) % sides], top))
    bm.faces.new(rings[0][::-1])
    bone = "kristall_" + name
    add(bone, bm, ["Kristall"], bone)
    EXTRA[bone] = (tuple(base), tuple(base + d * length), parent)

TAU = math.tau
crystal("a", (0, -0.34, 1.20), (0, 0.30, 1), 0.44, 0.085, "platte_2")
crystal("b", (0, -0.06, 1.24), (0, 0.42, 1), 0.60, 0.11, "platte_3")
crystal("c", (0, 0.24, 1.20), (0, 0.55, 1), 0.50, 0.10, "platte_4")
crystal("d", (0, 0.52, 1.10), (0, 0.75, 1), 0.36, 0.08, "platte_5")
for s, sx in (("l", 1), ("r", -1)):
    crystal("e" + s, (0.25 * sx, -0.16, 1.16), (0.55 * sx, 0.35, 1), 0.38, 0.075, "platte_3")
    crystal("f" + s, (0.24 * sx, 0.14, 1.13), (0.60 * sx, 0.55, 1), 0.34, 0.07, "platte_4")
    # Hörner: Kristalle an der Maske, nach hinten außen
    crystal("h" + s, (0.17 * sx, -0.90, 0.98), (0.60 * sx, 0.55, 0.75), 0.42, 0.06, "kopf", 5)
    crystal("s" + s, (0.03 * sx, 1.36, 0.68), (0.75 * sx, 0.75, 0.35), 0.28, 0.06, "schweif3", 5)
crystal("s0", (0, 1.36, 0.68), (0, 0.8, 0.9), 0.38, 0.075, "schweif3")

# Schulterschilde, Krallen
for n, (a, b, c, d) in LEGS.items():
    sx = 1 if a[0] > 0 else -1
    a, b, c, d = map(Vector, (a, b, c, d))
    o = Vector((0.15 * sx, 0, 0))
    k = 1.0 if n[0] == "v" else 0.85
    mid = a.lerp(b, 0.42) + o * 1.45
    hull("schild_" + n, [mid + Vector(p) * k for p in ((0.05 * sx, 0, 0.0), (0, -0.19, 0.06), (0, 0.19, 0.06), (-0.05 * sx, -0.10, 0.27), (-0.05 * sx, 0.10, 0.27),
         (0.05 * sx, 0, -0.27), (-0.08 * sx, 0, -0.18), (-0.06 * sx, 0, 0.1))], ["Panzer"], "ober_" + n, 0.014)
    mid = b.lerp(c, 0.45) + Vector((0.04 * sx, -0.10, 0)) * k   # Schiene vorn am Unterbein
    hull("schiene_" + n, [mid + Vector(p) * k for p in ((0.11 * sx, 0.03, 0.15), (-0.09 * sx, 0.03, 0.15), (0.02 * sx, -0.09, 0.20), (0.08 * sx, 0.02, -0.14), (-0.07 * sx, 0.02, -0.14), (0.01 * sx, -0.07, -0.13), (0.02 * sx, -0.02, 0.27))],
         ["Panzer"], "unter_" + n, 0.01)
    for i in (-1, 0, 1):
        p = d + Vector((i * 0.085, 0.03, 0.0))
        hull("kralle_%s%d" % (n, i), [p + Vector(q) * 1.35 for q in ((-0.04, 0.05, 0.05), (0.04, 0.05, 0.05), (0, 0.06, -0.055), (i * 0.02, -0.14, -0.055), (0, -0.02, 0.075))], ["Panzer"], "fuss_" + n, 0.008)

# --- Skelett anlegen ---
arm = bpy.data.objects.new("Skelett", bpy.data.armatures.new("Skelett"))
scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
for n, (h, t, p) in {**B, **EXTRA}.items():
    e = arm.data.edit_bones.new(n)
    e.head, e.tail = h, t
    e.parent = arm.data.edit_bones[p] if p else None
for n, (a, b, c, d) in LEGS.items():   # Fußziele: halten die Füße am Boden, werden nicht exportiert
    e = arm.data.edit_bones.new("ziel_" + n)
    e.head, e.tail = c, Vector(c) + Vector((0, -0.2, 0))
    e.use_deform = False
bpy.ops.object.mode_set(mode="OBJECT")

# Haut: Gewicht je Punkt nach Abstand zu den Körperknochen (weich gemischt)
def seg_dist(p, a, b):
    ab = b - a
    return (p - (a + ab * max(0, min(1, (p - a).dot(ab) / ab.length_squared)))).length
body = {n: (Vector(h), Vector(t)) for n, (h, t, p) in B.items() if n != "wurzel"}
for ob, bone in parts:
    if bone:
        ob.vertex_groups.new(name=bone).add(range(len(ob.data.vertices)), 1.0, "REPLACE")
        continue
    groups = {n: ob.vertex_groups.new(name=n) for n in body}
    for v in ob.data.vertices:
        w = {}
        for n, (a, b) in body.items():
            if n[-1] in "LR" and (v.co.x > 0) != (n[-1] == "L"):
                continue
            w[n] = 1 / (seg_dist(v.co, a, b) + 0.02) ** 5
        top = sorted(w.items(), key=lambda i: -i[1])[:4]
        total = sum(x for _, x in top)
        for n, x in top:
            groups[n].add([v.index], x / total, "REPLACE")

# --- Zusammenfügen, Schattierung in die Punktfarben rechnen ---
bpy.ops.object.select_all(action="DESELECT")
for ob, _ in parts:
    ob.select_set(True)
bpy.context.view_layer.objects.active = skin
bpy.ops.object.join()
skin.name = skin.data.name = "Quarzling"
me = skin.data
tree = BVHTree.FromPolygons([v.co for v in me.vertices], [p.vertices for p in me.polygons])
dirs = []
for i in range(48):   # gleichmäßig auf der Kugel
    z = 1 - 2 * (i + 0.5) / 48
    a = i * 2.399963
    r = math.sqrt(1 - z * z)
    dirs.append(Vector((r * math.cos(a), r * math.sin(a), z)))
ao = []
for v in me.vertices:
    o = v.co + v.normal * 0.012
    hemi = [d for d in dirs if d.dot(v.normal) > 0.1]
    free = sum(1 for d in hemi if tree.ray_cast(o, d, 0.55)[0] is None and not (d.z < 0 and o.z + d.z * 0.55 < 0.0))
    ao.append(0.25 + 0.75 * free / max(len(hemi), 1))
height = {}
for b, (h, t, _) in EXTRA.items():
    if b.startswith("kristall"):
        h, t = Vector(h), Vector(t)
        for v in me.vertices:
            if v.groups and skin.vertex_groups[v.groups[0].group].name == b:
                height[v.index] = (v.co - h).dot(t - h) / (t - h).length_squared
glow = {i for i, m in enumerate(me.materials) if m.name in ("Kristall", "Glut")}
col = me.color_attributes.new("Farbe", "FLOAT_COLOR", "CORNER")
for p in me.polygons:
    tone = random.uniform(0.88, 1.08) if me.materials[p.material_index].name == "Panzer" and not p.use_smooth else 1.0
    for li in p.loop_indices:
        vi = me.loops[li].vertex_index
        c = (0.35 + 0.65 * max(0, min(1, height[vi])) if vi in height else 1.0) if p.material_index in glow else min(1.0, ao[vi] ** 1.4 * tone)
        col.data[li].color = (c, c, c, 1)
me.color_attributes.render_color_index = me.color_attributes.active_color_index = 0
skin.parent = arm
skin.modifiers.new("Skelett", "ARMATURE").object = arm

# --- Bewegungen ---
pb = arm.pose.bones
for b in pb:
    b.rotation_mode = "XYZ"
for n in LEGS:
    ik = pb["unter_" + n].constraints.new("IK")
    ik.target, ik.subtarget, ik.chain_count = arm, "ziel_" + n, 2
    cr = pb["fuss_" + n].constraints.new("COPY_ROTATION")   # Fuß bleibt flach, kippt mit dem Ziel
    cr.target, cr.subtarget = arm, "ziel_" + n
    cr.mix_mode, cr.target_space, cr.owner_space = "BEFORE", "LOCAL_WITH_PARENT", "LOCAL_WITH_PARENT"


def world(bone, v):   # Verschiebung in Weltachsen -> Achsen des Knochens
    return pb[bone].bone.matrix_local.to_3x3().inverted() @ Vector(v)


def turn(bone, deg):   # Drehung um die Weltachsen (x = nicken, y = rollen, z = drehen)
    r = pb[bone].bone.matrix_local.to_3x3()
    return (r.inverted() @ Euler([math.radians(d) for d in deg]).to_matrix() @ r).to_euler()


ZERO = (0, 0, 0)
def clip(name, seconds, keys):   # keys: Knochen -> [(Sekunde, Verschiebung, Drehung[, Größe])]
    act = bpy.data.actions.new(name)
    arm.animation_data_create()
    arm.animation_data.action = act
    for b in pb:
        for t, loc, rot, *size in keys.get(b.name, [(0, ZERO, ZERO)]):
            f = round(t * FPS)
            b.location = world(b.name, loc)
            b.rotation_euler = turn(b.name, rot)
            b.scale = [size[0] if size else 1.0] * 3
            for path in ("location", "rotation_euler", "scale"):
                b.keyframe_insert(path, frame=f)
    act.use_frame_range = True
    act.frame_start, act.frame_end = 0, round(seconds * FPS)
    arm.animation_data.action = None
    tr = arm.animation_data.nla_tracks.new()
    tr.name = name
    st = tr.strips.new(name, 0, act)
    st.name = name
    tr.mute = True
    for b in pb:
        b.location, b.rotation_euler, b.scale = ZERO, ZERO, (1, 1, 1)


def wave(T, n, f):
    return [(T * i / n, *f(TAU * i / n)) for i in range(n + 1)]

S = math.sin
T = 2.4
idle = {
    "huefte": wave(T, 8, lambda a: ((0.012 * S(a), 0, 0.022 * S(a)), (1.0 * S(a + 0.6), 0, 0))),
    "brust": wave(T, 8, lambda a: (ZERO, (-1.6 * S(a), 0, 0))),
    "hals": wave(T, 8, lambda a: (ZERO, (2.5 * S(a - 0.5), 0, 5 * S(a)))),
    "kopf": wave(T, 8, lambda a: (ZERO, (3 * S(a - 1.0), 0, 5 * S(a - 0.4)))),
}
for i in (1, 2, 3):
    idle["schweif%d" % i] = wave(T, 8, lambda a, i=i: (ZERO, (2 * S(a - i * 0.5), 0, 9 * S(a - i * 0.7))))
for i, y in enumerate((1, 2, 3, 4, 5)):   # Platten heben sich beim Atmen nacheinander
    idle["platte_%d" % y] = wave(T, 8, lambda a, i=i: ((0, 0, 0.007 + 0.007 * S(a - i * 0.5)), ZERO))
clip("Ruhe", T, idle)

# Angriff: ducken, aufbäumen und losstürmen, Rammstoß bei 0,55 s (ATTACK_HIT in card_view.gd), zurück
hit = 0.55
clip("Angriff", 1.1, {
    "huefte": [(0, ZERO, ZERO), (0.28, (0, 0.20, -0.14), (-4, 0, 0)), (0.42, (0, 0.05, 0.02), (-20, 0, 0)), (hit, (0, -0.30, -0.04), (3, 0, 0)), (0.68, (0, -0.24, -0.07), (3, 0, 0)), (1.1, ZERO, ZERO)],
    "brust": [(0, ZERO, ZERO), (0.28, ZERO, (5, 0, 0)), (0.42, ZERO, (-14, 0, 0)), (hit, ZERO, (5, 0, 0)), (1.1, ZERO, ZERO)],
    "hals": [(0, ZERO, ZERO), (0.28, ZERO, (-16, 0, 0)), (0.42, ZERO, (-10, 0, 0)), (hit, ZERO, (10, 0, 0)), (0.68, ZERO, (8, 0, 0)), (1.1, ZERO, ZERO)],
    "kopf": [(0, ZERO, ZERO), (0.28, ZERO, (22, 0, 0)), (0.42, ZERO, (10, 0, 0)), (hit, ZERO, (12, 0, 0)), (0.68, ZERO, (9, 0, 0)), (1.1, ZERO, ZERO)],
    "schweif1": [(0, ZERO, ZERO), (0.28, ZERO, (18, 0, 0)), (hit, ZERO, (-22, 0, 0)), (1.1, ZERO, ZERO)],
    "schweif2": [(0, ZERO, ZERO), (0.30, ZERO, (22, 0, 0)), (hit + 0.06, ZERO, (-26, 0, 0)), (1.1, ZERO, ZERO)],
    "schweif3": [(0, ZERO, ZERO), (0.32, ZERO, (18, 0, 0)), (hit + 0.10, ZERO, (-24, 0, 0)), (1.1, ZERO, ZERO)],
    **{"ziel_v" + s: [(0, ZERO, ZERO), (0.28, ZERO, ZERO), (0.42, (0, -0.10, 0.36), (-35, 0, 0)), (hit, (0, -0.24, 0.03), ZERO), (0.75, (0, -0.22, 0), ZERO), (0.9, (0, -0.12, 0.10), ZERO), (1.1, ZERO, ZERO)] for s in "LR"},
    **{"platte_%d" % i: [(0, ZERO, ZERO), (0.28, (0, 0, 0.045), ZERO), (hit, ZERO, ZERO), (1.1, ZERO, ZERO)] for i in range(1, 6)},
})

# Treffer: Kopf fliegt hoch, Körper weicht zurück, Platten scheppern
clip("Treffer", 0.6, {
    "huefte": [(0, ZERO, ZERO), (0.08, (0.05, 0.20, -0.07), (-7, 9, 6)), (0.22, (-0.02, 0.15, -0.09), (-4, -4, 2)), (0.6, ZERO, ZERO)],
    "brust": [(0, ZERO, ZERO), (0.08, ZERO, (-10, 0, 8)), (0.25, ZERO, (4, 0, -3)), (0.6, ZERO, ZERO)],
    "hals": [(0, ZERO, ZERO), (0.08, ZERO, (-26, 0, 16)), (0.28, ZERO, (10, 0, -6)), (0.6, ZERO, ZERO)],
    "kopf": [(0, ZERO, ZERO), (0.08, ZERO, (-24, 0, 14)), (0.30, ZERO, (12, 0, -8)), (0.6, ZERO, ZERO)],
    "schweif1": [(0, ZERO, ZERO), (0.12, ZERO, (14, 0, -20)), (0.32, ZERO, (-6, 0, 10)), (0.6, ZERO, ZERO)],
    "schweif2": [(0, ZERO, ZERO), (0.14, ZERO, (14, 0, -24)), (0.34, ZERO, (-6, 0, 12)), (0.6, ZERO, ZERO)],
    **{"platte_%d" % i: [(0, ZERO, ZERO), (0.06, (0, 0, 0.09), (0, 7 * (-1) ** i, 0)), (0.16, (0, 0, 0.01), ZERO), (0.24, (0, 0, 0.035), ZERO), (0.6, ZERO, ZERO)] for i in range(1, 7)},
})

# Zerstörung: aufbäumen, dann platzt der Panzer ab, der Körper sackt zusammen und schrumpft weg
boom = 0.45
def fling(bone, out, up):
    h = Vector((B | EXTRA)[bone][0])
    side = h.x + random.uniform(-0.45, 0.45)
    # Kinder erben die Bewegung ihrer Platte, deshalb genügt für Kristalle ein kleiner eigener Stoß
    d = Vector((side * 1.6, (h.y - 0.1) * 0.9, 0)) * out
    spin = [random.uniform(-160, 160) for _ in range(3)]
    at = lambda k, z: (d.x * k, d.y * k, z)
    return [(0, ZERO, ZERO), (boom - 0.05, (0, 0, 0.05), ZERO), (boom + 0.18, at(0.55, up), [x * 0.45 for x in spin]),
            (boom + 0.45, at(0.85, up * 0.75), [x * 0.8 for x in spin], 0.85), (boom + 0.85, at(1.0, -0.25), spin, 0.01)]
gone = lambda t0, t1, loc=ZERO, rot=ZERO: [(t0, ZERO, ZERO), (t1, loc, rot, 0.01)]
clip("Zerstoerung", 1.35, {
    "huefte": [(0, ZERO, ZERO), (0.18, (0, 0.10, -0.10), (-4, 0, 0)), (boom, (0, 0.05, 0.10), (-14, 0, 0)), (0.75, (0, 0, -0.30), (4, 6, 0), 0.8), (1.05, (0, 0, -0.45), (6, 8, 0), 0.6), (1.35, (0, 0, -0.62), (6, 8, 0), 0.01)],
    "brust": [(0, ZERO, ZERO), (0.18, ZERO, (6, 0, 0)), (boom, ZERO, (-10, 0, 0)), (0.75, ZERO, (8, 0, 0))],
    "hals": [(0, ZERO, ZERO), (0.18, ZERO, (18, 0, 0)), (boom, ZERO, (-34, 0, 0)), (0.75, ZERO, (24, 0, 0))],
    "kopf": [(0, ZERO, ZERO), (0.18, ZERO, (18, 0, 0)), (boom, ZERO, (-28, 0, 0)), (0.75, ZERO, (26, 0, 0))],
    **{b: fling(b, 1.0, 0.85) for b in EXTRA if b.startswith("platte")},
    **{b: fling(b, 0.8, 0.30) for b in EXTRA if b.startswith("kristall")},
})

# --- Ausgabe ---
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_def_bones=True,
    export_animation_mode="NLA_TRACKS", export_force_sampling=True, export_optimize_animation_size=True,
    export_vertex_color="ACTIVE", export_apply=False, export_texcoords=False, export_tangents=False)
me.calc_loop_triangles()
print("QUARZLING", len(me.vertices), "Punkte", len(me.loop_triangles), "Dreiecke", len([b for b in pb if b.bone.use_deform]), "Knochen", os.path.getsize(OUT) // 1024, "KB", "Höhe %.2f" % max(v.co.z for v in me.vertices))
if "--blend" in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=OUT + ".blend")
