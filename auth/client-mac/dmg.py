"""Puts a folder's apps in a disk image with a link to Applications: dmg.py <folder> <image>. An ISO with Rock Ridge names in a
compressed image (UDIF with zlib, what Apple calls UDZO), which a Mac opens like any other .dmg."""
import io
import os
import plistlib
import struct
import sys
import time
import zlib

import pycdlib

folder, image = sys.argv[1:]
# The same app gives the same image, whenever and wherever it's built, so GitHub can check the one that's offered: ../client-files/README.md.
os.environ["TZ"] = "UTC"
time.tzset()
time.time = lambda: 1767225600.0  # Jan 1, 2026
iso = pycdlib.PyCdlib()
iso.new(interchange_level=3, rock_ridge="1.09", joliet=None, vol_ident="HETU_CLIENT")
count = 0


def short(directory):
    """A plain name of its own for the ISO layer. The real one is in Rock Ridge."""
    global count
    count += 1
    return f"D{count:07d}" if directory else f"F{count:07d}.;1"


def add(path, at):
    for name in sorted(os.listdir(path)):
        full = os.path.join(path, name)
        inside = f"{at}/{short(os.path.isdir(full))}"
        if os.path.isdir(full):
            iso.add_directory(inside, rr_name=name, file_mode=0o040755)
            add(full, inside)
        else:
            iso.add_file(full, inside, rr_name=name, file_mode=0o100755 if os.access(full, os.X_OK) else 0o100644)


add(folder, "")
iso.add_symlink(f"/{short(False)}", rr_symlink_name="Applications", rr_path="/Applications")
whole = io.BytesIO()
iso.write_fp(whole)
iso.close()
whole = whole.getvalue()

SECTOR, CHUNK = 512, 512 * 512
whole += bytes(-len(whole) % SECTOR)


def checksum(value):
    return struct.pack(">II", 2, 32) + struct.pack(">I", value) + bytes(124)  # a CRC-32


packed, runs = bytearray(), b""
for at in range(0, len(whole), CHUNK):
    piece = whole[at:at + CHUNK]
    small, kind = zlib.compress(piece, 9), 0x80000005
    if len(small) >= len(piece):
        small, kind = piece, 1  # as it is
    runs += struct.pack(">IIQQQQ", kind, 0, at // SECTOR, len(piece) // SECTOR, len(packed), len(small))
    packed += small
sectors = len(whole) // SECTOR
runs += struct.pack(">IIQQQQ", 0xFFFFFFFF, 0, sectors, 0, len(packed), 0)

crc = zlib.crc32(whole)
table = struct.pack(">4sIQQQII", b"mish", 1, 0, sectors, 0, CHUNK // SECTOR + 8, 0) + bytes(24) + checksum(crc) + struct.pack(">I", len(runs) // 40) + runs
name = "whole disk (unknown partition : 0)"
listing = plistlib.dumps({"resource-fork": {"blkx": [{"Attributes": "0x0050", "CFName": name, "Data": table, "ID": "0", "Name": name}]}})
end = (struct.pack(">4sIII", b"koly", 4, 512, 1) + struct.pack(">QQQQQ", 0, 0, len(packed), 0, 0) + struct.pack(">II", 1, 1)
       + zlib.crc32(packed).to_bytes(4, "big") * 4 + checksum(zlib.crc32(packed)) + struct.pack(">QQ", len(packed), len(listing)) + bytes(120)
       + checksum(zlib.crc32(struct.pack(">I", crc))) + struct.pack(">IQ", 1, sectors) + bytes(12))
assert len(end) == 512
with open(image, "wb") as f:
    f.write(packed + listing + end)
