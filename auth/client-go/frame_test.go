package main

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func drawnFrame(w, h int) []byte {
	p := image.NewRGBA(image.Rect(0, 0, w, h))
	for x := range w {
		p.Set(x, 0, color.RGBA{uint8(x), 80, 40, 255})
	}
	var b bytes.Buffer
	_ = png.Encode(&b, p)
	words := []byte("tEXtFile\x00/secret") // as Blender adds
	part := binary.BigEndian.AppendUint32(nil, uint32(len(words)-4))
	part = binary.BigEndian.AppendUint32(append(part, words...), crc32.ChecksumIEEE(words))
	end := b.Len() - 12
	return slices.Concat(b.Bytes()[:end], part, b.Bytes()[end:])
}

func TestFrameOf(t *testing.T) {
	dir, out := t.TempDir(), filepath.Join(t.TempDir(), "out.png")
	_ = os.WriteFile(out, drawnFrame(9, 9), 0o600)
	put := func(name string, b []byte) { _ = os.WriteFile(filepath.Join(dir, name), b, 0o600) }
	put("f_0001.png", drawnFrame(9, 9))
	put("f_0002.png", drawnFrame(9, 9)[:70])
	put("f_0003.exr", []byte("x"))
	put("f_0006.png", []byte("GIF89a"))
	_ = os.Mkdir(filepath.Join(dir, "f_0005.png"), 0o700)
	if err := os.Symlink(out, filepath.Join(dir, "f_0004.png")); err != nil {
		t.Skip(err)
	}
	for frame, says := range map[int]string{1: "", 2: "isn’t finished", 3: "OpenEXR", 4: "ordinary file", 5: "ordinary file", 6: "isn’t finished", 7: "isn’t there yet"} {
		_, err := frameOf(dir, frame, 9, 9)
		if (err == nil) != (says == "") || err != nil && !strings.Contains(err.Error(), says) {
			t.Errorf("frame %d: %v", frame, err)
		}
	}
	if _, err := frameOf(dir, 1, 9, 8); err == nil {
		t.Error("one larger than was allowed was opened")
	}
	huge := drawnFrame(9, 9)
	copy(huge[16:], []byte{0, 0, 0x40, 0, 0, 0, 0x40, 0}) // it says 16384 a side
	sum := crc32.ChecksumIEEE(huge[12:29])
	copy(huge[29:], []byte{byte(sum >> 24), byte(sum >> 16), byte(sum >> 8), byte(sum)})
	put("f_0001.png", huge)
	if _, err := frameOf(dir, 1, 20000, 20000); err == nil {
		t.Error("a huge one was opened")
	}
}

func TestNoLarger(t *testing.T) {
	if b := noLarger(image.NewRGBA(image.Rect(0, 0, 5000, 100)), mostSendSide).Bounds(); b.Dx() != 3840 || b.Dy() != 76 {
		t.Errorf("%v", b)
	}
}
