# What Blender is started with for a render (render.go), after --disable-autoexec and the client's own copy of a scene. It says what is in
# the scene, and refuses what a render doesn't need and what could read or write elsewhere on this computer without any script. That
# catches mistakes. A hostile file could attack Blender itself, so only files that someone here trusts are ever added.
# With HETU_SIZE it also sets the size, for a render. With HETU_STILL (still.go) it sets up one picture of the frame the file is at: a PNG,
# with sides of 3840 at most, by Cycles or EEVEE. All it's told comes from the client: nothing of Hetu's gets here but that number.
import bpy, json, os

still = os.environ.get("HETU_STILL") == "1"

def found():
    d, s, out = bpy.data, bpy.context.scene, []
    def no(what, name=""):
        out.append(what + (" (" + str(name)[:60] + ")" if name else ""))
    outside = lambda x: getattr(x, "packed_file", None) is None and not getattr(x, "packed_files", None)
    for x in d.libraries: no("a linked file", x.name)
    for x in d.images:
        if x.source in {"FILE", "SEQUENCE", "MOVIE", "TILED"} and outside(x): no("a picture that isn’t packed in", x.name)
    for x in d.sounds:
        if outside(x): no("a sound that isn’t packed in", x.name)
    for x in d.fonts:
        if x.filepath != "<builtin>" and outside(x): no("a font that isn’t packed in", x.name)
    for x in d.movieclips: no("a film clip", x.name)
    for x in d.cache_files: no("a cache on disk", x.name)
    for x in d.volumes:
        if x.filepath and outside(x): no("a volume on disk", x.name)
    for x in d.texts:
        if x.use_module: no("a script that is set to run", x.name)

    trees = list(d.node_groups)
    for kind in (d.materials, d.worlds, d.lights, d.textures, d.scenes, d.linestyles):
        trees += [x.node_tree for x in kind if getattr(x, "node_tree", None)]
    for tree in trees:
        for n in tree.nodes:
            if n.bl_idname == "CompositorNodeOutputFile": no("an output node", n.name)
            elif n.bl_idname == "ShaderNodeScript": no("a script node", n.name)
            elif n.bl_idname.startswith("GeometryNodeImport"): no("a node that reads a file", n.name)
            elif n.bl_idname == "ShaderNodeTexIES" and n.mode == "EXTERNAL" and n.filepath: no("a lamp file that isn’t packed in", n.name)

    for prop in d.bl_rna.properties:
        if prop.type != "COLLECTION": continue
        for x in getattr(d, prop.identifier):
            for y in (x, getattr(x, "node_tree", None), getattr(x, "shape_keys", None)):
                a = getattr(y, "animation_data", None)
                for f in (a.drivers if a else ()):
                    if f.driver.type == "SCRIPTED" and not f.driver.is_simple_expression: no("a driver in Python", x.name)

    on_disk = lambda p: p is not None and (p.use_disk_cache or p.use_external)
    for o in d.objects:
        for m in o.modifiers:
            if m.type == "FLUID": no("a fluid, which keeps its cache on disk", o.name)
            elif m.type == "OCEAN" and m.use_foam and m.is_cached: no("a cache on disk", o.name)
            elif m.type in {"MESH_CACHE", "MESH_SEQUENCE_CACHE"}: no("a cache on disk", o.name)
            elif on_disk(getattr(m, "point_cache", None)): no("a cache on disk", o.name)
            elif m.type == "NODES" and any(b.bake_target == "DISK" or b.use_custom_path for b in m.bakes): no("a bake on disk", o.name)
        for p in o.particle_systems:
            if on_disk(p.point_cache): no("a cache on disk", o.name)
    for x in d.scenes:
        if x.rigidbody_world and on_disk(x.rigidbody_world.point_cache): no("a cache on disk", x.name)
        if x.sequence_editor and len(getattr(x.sequence_editor, "strips_all", ())): no("a cut film", x.name)
        if x.render.use_freestyle and any(l.freestyle_settings.mode == "SCRIPT" for l in x.view_layers): no("line drawing by script", x.name)
        if getattr(x.cycles, "shading_system", False): no("script nodes switched on", x.name)
    if s.render.is_movie_format: no("a film as its output: choose pictures, such as PNG or OpenEXR")
    if s.camera is None: no("no camera")
    if s.render.engine != "CYCLES" and not (still and "EEVEE" in s.render.engine): no("another render engine than Cycles")
    return sorted(set(out))

s, r = bpy.context.scene, bpy.context.scene.render
if still:
    if hasattr(r.image_settings, "media_type"): r.image_settings.media_type = "IMAGE"
    r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = "PNG", "RGBA", "8"
    r.use_file_extension, r.use_multiview, r.use_border, r.use_stamp = True, False, False, False
said = {"no": found(), "first": s.frame_start, "last": s.frame_end, "step": s.frame_step,
        "wide": r.resolution_x * r.resolution_percentage // 100, "high": r.resolution_y * r.resolution_percentage // 100}
print("\n" + os.environ["HETU_SIGN"] + json.dumps(said), flush=True)
if said["no"]:
    raise RuntimeError("not a scene for a render")
size = os.environ.get("HETU_SIZE")
if size:
    r.resolution_x, r.resolution_y, r.resolution_percentage = max(4, said["wide"] * int(size) // 100), max(4, said["high"] * int(size) // 100), 100
    r.use_overwrite, r.use_placeholder, s.frame_step = True, False, 1
if still:
    now = min(max(s.frame_current, 0), 999999)
    fits = min(1, 3840 / max(said["wide"], said["high"], 1))
    r.resolution_x, r.resolution_y, r.resolution_percentage = max(4, int(said["wide"] * fits)), max(4, int(said["high"] * fits)), 100
    s.frame_start, s.frame_end, s.frame_step, r.use_overwrite, r.use_placeholder = now, now, 1, True, False
