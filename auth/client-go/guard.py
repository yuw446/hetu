# What Blender is started with when a file from Hetu is opened in it (open.go), after --disable-autoexec. The file may be a stranger's,
# and its saves go back to Hetu. Two things could put something private of this computer in a save without anyone asking for it:
# pictures from anywhere on the disk, when the file has "Automatically Pack Resources" on, and the small picture of the window that
# a .blend carries. Both are off for every save here. The person's own Blender settings stay as they are.
# After each save it leaves a sign beside the file, and the client sends nothing back that has none.
import bpy, os
from bpy.app.handlers import persistent

held = {"ok": False, "was": None}

def sign(text):
    place = os.path.join(os.path.dirname(bpy.data.filepath), ".hetu")
    if bpy.data.filepath and os.path.isfile(place) and not os.path.islink(place):
        with open(place, "w") as f:
            f.write(text)

@persistent
def before(*_):
    held["ok"] = False
    paths = bpy.context.preferences.filepaths
    held["was"] = paths.file_preview_type
    paths.file_preview_type = "NONE"
    bpy.data.use_autopack = False
    held["ok"] = paths.file_preview_type == "NONE" and not bpy.data.use_autopack

@persistent
def after(*_):
    if held["was"] is not None:
        bpy.context.preferences.filepaths.file_preview_type = held["was"]
        held["was"] = None
    if held["ok"]:
        s = os.stat(bpy.data.filepath)
        sign("saved %d %d" % (s.st_size, s.st_mtime_ns))
    held["ok"] = False

@persistent
def failed(*_):
    held["ok"] = False
    after()

@persistent
def opened(*_):
    sign("opened")

on = bpy.app.handlers
on.save_pre.append(before)
on.save_post.append(after)
on.save_post_fail.append(failed)
on.load_post.append(opened)
