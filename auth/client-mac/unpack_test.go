package main

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

// testdata/small.dmg was made by dmg.py, from a small folder that stands for the app.
const small = "testdata/small.dmg"

func TestUnpack(t *testing.T) {
	to := t.TempDir()
	image := copied(t, small)
	if err := unpack(image, appName, to); err != nil {
		t.Fatal(err)
	}
	big := make([]byte, 300_000)
	for i := range big {
		big[i] = byte(i * i % 251)
	}
	want := map[string]string{"MacOS/Hetu Client": "program", "Info.plist": "plist", "Resources/nothing": "", "Resources/河图.txt": "wish",
		"Resources/" + strings.Repeat("n", 230) + ".txt": "long", "Resources/big": string(big)}
	for i := range 60 {
		want["Resources/many/file-with-a-name-"+strconv.Itoa(i)+".js"] = strings.Repeat(strconv.Itoa(i), i)
	}
	files := 0
	_ = filepath.WalkDir(to, func(_ string, d os.DirEntry, _ error) error {
		if !d.IsDir() {
			files++
		}
		return nil
	})
	if files != len(want) {
		t.Error(files, "files, not", len(want))
	}
	for name, text := range want {
		at := filepath.Join(to, "Contents", name)
		b, err := os.ReadFile(at)
		if err != nil || string(b) != text {
			t.Error(name, "came out wrong:", len(b), err)
			continue
		}
		if is, _ := os.Stat(at); (is.Mode()&0o111 != 0) != (name == "MacOS/Hetu Client") {
			t.Error(name, is.Mode())
		}
	}
	if is, err := os.Stat(filepath.Join(to, "Contents", "Resources", "empty")); err != nil || !is.IsDir() {
		t.Error("the empty folder:", err)
	}
	if left, _ := os.ReadDir(filepath.Dir(image)); len(left) != 1 {
		t.Error("left beside the image:", left)
	}
	if err := unpack(image, "Other.app", t.TempDir()); !errors.Is(err, errImage) {
		t.Error("no app of that name:", err)
	}
	if err := unpack(image, "Applications", t.TempDir()); !errors.Is(err, errImage) {
		t.Error("the link to Applications:", err)
	}
}

func copied(t *testing.T, from string) string {
	b, err := os.ReadFile(from)
	if err != nil {
		t.Fatal(err)
	}
	return written(t, b)
}

func written(t *testing.T, b []byte) string {
	at := filepath.Join(t.TempDir(), "Hetu-Client.dmg")
	if err := os.WriteFile(at, b, 0o600); err != nil {
		t.Fatal(err)
	}
	return at
}

// wrapped is an image around a disk, not packed.
func wrapped(disk []byte) []byte {
	run := func(kind uint32, start, count, from, size int) (b []byte) {
		b = binary.BigEndian.AppendUint32(b, kind)
		b = binary.BigEndian.AppendUint32(b, 0)
		for _, n := range []int{start, count, from, size} {
			b = binary.BigEndian.AppendUint64(b, uint64(n))
		}
		return b
	}
	table := append([]byte("mish"), make([]byte, 200)...)
	table = append(table, run(1, 0, len(disk)/sector, 0, len(disk))...)
	table = append(table, run(0xFFFFFFFF, len(disk)/sector, 0, len(disk), 0)...)
	list := []byte("<data>\n" + base64.StdEncoding.EncodeToString(table) + "\n</data>")
	end := make([]byte, sector)
	copy(end, "koly")
	binary.BigEndian.PutUint64(end[216:], uint64(len(disk)))
	binary.BigEndian.PutUint64(end[224:], uint64(len(list)))
	return append(append(bytes.Clone(disk), list...), end...)
}

func TestUnpackRefuses(t *testing.T) {
	image := copied(t, small)
	raw, _ := os.ReadFile(image)
	f, err := os.CreateTemp(t.TempDir(), "")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := inflate(image, f); err != nil {
		t.Fatal(err)
	}
	disk, _ := os.ReadFile(f.Name())
	if err := unpack(written(t, wrapped(disk)), appName, t.TempDir()); err != nil {
		t.Fatal("one that isn’t packed:", err)
	}
	// Names and kinds are changed in place, at the same length.
	change := func(from, to string) []byte {
		if len(from) != len(to) || !bytes.Contains(disk, []byte(from)) {
			t.Fatal("nothing to change:", from)
		}
		return wrapped(bytes.ReplaceAll(disk, []byte(from), []byte(to)))
	}
	// A file's mode stands in both byte orders.
	program, link := "\xed\x81\x00\x00\x00\x00\x81\xed", "\xed\xa1\x00\x00\x00\x00\xa1\xed"
	for why, b := range map[string][]byte{
		"a way out":              change("Info.plist", "../../../x"),
		"a way to elsewhere":     change("Info.plist", "/tmp/plist"),
		"a link":                 change(program, link),
		"nothing":                nil,
		"text":                   []byte(strings.Repeat("no image ", 200)),
		"one that is cut":        raw[len(raw)/2:],
		"no ISO in it":           wrapped(make([]byte, 40*block)),
		"a disk that is cut":     wrapped(disk[:len(disk)/2/block*block]),
		"a folder in itself":     loop(disk),
		"a piece that is broken": func() []byte { b := bytes.Clone(raw); copy(b[40:], "broken broken broken"); return b }(),
	} {
		top := t.TempDir()
		to := filepath.Join(top, "a", "b", "c")
		_ = os.MkdirAll(to, 0o755)
		if err := unpack(written(t, b), appName, to); err == nil {
			t.Error(why, "was taken")
		}
		if left, _ := os.ReadDir(top); len(left) != 1 {
			t.Error(why, "got out:", left)
		}
	}
}

// loop makes every folder on the disk the first one, so that it holds itself.
func loop(disk []byte) []byte {
	b := bytes.Clone(disk)
	top := b[16*block+156+2 : 16*block+156+18]
	at := int(binary.LittleEndian.Uint32(top)) * block
	for i := at; i < at+block && b[i] != 0; i += int(b[i]) {
		copy(b[i+2:], top)
	}
	return wrapped(b)
}

func FuzzUnpack(f *testing.F) {
	b, _ := os.ReadFile(small)
	f.Add(b, 0, byte(0))
	f.Fuzz(func(t *testing.T, b []byte, at int, to byte) {
		if at >= 0 && at < len(b) {
			b[at] = to
		}
		top := t.TempDir()
		in := filepath.Join(top, "in")
		_ = os.Mkdir(in, 0o755)
		_ = unpack(written(t, b), appName, in)
		if left, _ := os.ReadDir(top); len(left) != 1 {
			t.Error("got out:", left)
		}
	})
}
