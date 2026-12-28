package main

import (
	"bytes"
	"compress/zlib"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// Taking the app out of our own disk image, without macOS's help: the command for that failed on a Mac (Dec 2026), and Apple is taking it
// away. It reads only what dmg.py writes: one ISO with Rock Ridge names, in pieces of zlib. The file's signature was checked before, and
// still nothing in it can lead outside the folder: names are single, and a link or anything else that isn't a plain file is refused.

const (
	maxImage = 1 << 30 // unpacked
	maxFiles = 20_000
	maxDeep  = 16
	block    = 2048 // of the ISO
	sector   = 512  // of the image
)

var errImage = errors.New("its disk image isn’t as expected")

// unpack puts the folder with that name in the image, and all in it, into to, which exists and is empty. It needs room beside the image.
func unpack(image, name, to string) error {
	disk, err := os.CreateTemp(filepath.Dir(image), "disk-")
	if err != nil {
		return err
	}
	defer os.Remove(disk.Name())
	defer disk.Close()
	size, err := inflate(image, disk)
	if err != nil {
		return err
	}
	u := unpacker{disk: disk, size: size}
	first, err := u.read(16*block, block)
	if err != nil {
		return err
	}
	if first[0] != 1 || string(first[1:6]) != "CD001" {
		return errImage
	}
	top, err := u.entries(int64(binary.LittleEndian.Uint32(first[158:]))*block, int64(binary.LittleEndian.Uint32(first[166:])))
	if err != nil {
		return err
	}
	for _, e := range top {
		if e.name == name && e.folder && !e.odd {
			return u.folder(e, to, 0)
		}
	}
	return errImage
}

// inflate writes the disk that is in the image, and gives its size.
func inflate(image string, to *os.File) (int64, error) {
	f, err := os.Open(image)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	is, err := f.Stat()
	if err != nil {
		return 0, err
	}
	end := make([]byte, sector)
	if is.Size() < sector {
		return 0, errImage
	}
	if _, err := f.ReadAt(end, is.Size()-sector); err != nil {
		return 0, err
	}
	at, long := binary.BigEndian.Uint64(end[216:]), binary.BigEndian.Uint64(end[224:])
	if string(end[:4]) != "koly" || long > 16<<20 || at > uint64(is.Size()) || at+long > uint64(is.Size()) {
		return 0, errImage
	}
	list := make([]byte, long)
	if _, err := f.ReadAt(list, int64(at)); err != nil {
		return 0, err
	}
	_, rest, found := bytes.Cut(list, []byte("<data>"))
	text, rest, ended := bytes.Cut(rest, []byte("</data>"))
	if !found || !ended || bytes.Contains(rest, []byte("<data>")) {
		return 0, errImage
	}
	table, err := base64.StdEncoding.DecodeString(string(bytes.Join(bytes.Fields(text), nil)))
	const head, each = 204, 40
	if err != nil || len(table) < head || string(table[:4]) != "mish" || (len(table)-head)%each != 0 {
		return 0, errImage
	}
	done := uint64(0)
	for runs := table[head:]; len(runs) > 0; runs = runs[each:] {
		kind := binary.BigEndian.Uint32(runs)
		start, count := binary.BigEndian.Uint64(runs[8:]), binary.BigEndian.Uint64(runs[16:])
		from, size := binary.BigEndian.Uint64(runs[24:]), binary.BigEndian.Uint64(runs[32:])
		if kind == 0xFFFFFFFF {
			if len(runs) != each || start*sector != done {
				return 0, errImage
			}
			return int64(done), nil
		}
		if count == 0 || count > maxImage/sector || start*sector != done || done+count*sector > maxImage || from > at || size > at-from {
			return 0, errImage
		}
		var piece io.Reader = io.NewSectionReader(f, int64(from), int64(size))
		switch kind {
		case 1: // as it is
		case 0x80000005:
			if piece, err = zlib.NewReader(piece); err != nil {
				return 0, errImage
			}
		default:
			return 0, errImage
		}
		n, err := io.Copy(to, io.LimitReader(piece, int64(count*sector)+1))
		if done += count * sector; errors.Is(err, zlib.ErrChecksum) || errors.Is(err, zlib.ErrHeader) || errors.Is(err, io.ErrUnexpectedEOF) {
			return 0, errImage
		} else if err != nil {
			return 0, err
		} else if n != int64(count*sector) {
			return 0, errImage
		}
	}
	return 0, errImage // without its end
}

type unpacker struct {
	disk  io.ReaderAt
	size  int64
	files int
	bytes int64
}

type entry struct {
	name     string
	at, size int64
	folder   bool
	runs     bool // it's a program
	odd      bool // a link, or something else that isn't a plain file or folder
}

func (u *unpacker) read(at, size int64) ([]byte, error) {
	if at < 0 || size < 0 || at > u.size || size > u.size-at || size > 16<<20 {
		return nil, errImage
	}
	b := make([]byte, size)
	_, err := u.disk.ReadAt(b, at)
	return b, err
}

func (u *unpacker) entries(at, size int64) (all []entry, err error) {
	b, err := u.read(at, size)
	if err != nil {
		return nil, err
	}
	for i := 0; i < len(b); {
		long := int(b[i])
		if long == 0 { // the rest of this block is empty
			i = (i/block + 1) * block
			continue
		}
		if long < 34 || i+long > len(b) {
			return nil, errImage
		}
		r := b[i : i+long]
		i += long
		id := int(r[32])
		if 33+id > long {
			return nil, errImage
		}
		if id == 1 && r[33] < 2 { // this folder, and the one it's in
			continue
		}
		e := entry{at: int64(binary.LittleEndian.Uint32(r[2:])) * block, size: int64(binary.LittleEndian.Uint32(r[10:])), folder: r[25]&2 != 0, odd: r[25]&0x84 != 0}
		if err := u.rock(&e, r[min(33+id+(id+1)%2, long):], 0); err != nil {
			return nil, err
		}
		if e.name == "" || e.name == "." || e.name == ".." || strings.ContainsAny(e.name, "/\x00") {
			return nil, errImage
		}
		all = append(all, e)
	}
	return all, nil
}

// rock reads the real name and kind of an entry, which stand in small fields after it, or go on elsewhere.
func (u *unpacker) rock(e *entry, b []byte, again int) error {
	for len(b) >= 4 {
		long := int(b[2])
		if long < 4 || long > len(b) {
			break // what fills it up
		}
		f := b[4:long]
		switch string(b[:2]) {
		case "NM":
			if len(f) < 1 || f[0]&^1 != 0 {
				return errImage
			}
			e.name += string(f[1:])
		case "PX":
			if len(f) < 4 {
				return errImage
			}
			mode := binary.LittleEndian.Uint32(f)
			e.runs = mode&0o111 != 0
			if kind := mode & 0o170000; kind != 0o100000 && kind != 0o040000 || (kind == 0o040000) != e.folder {
				e.odd = true
			}
		case "SL", "PN", "CL", "PL", "RE", "SF":
			e.odd = true
		case "CE":
			if len(f) < 24 || again > 8 {
				return errImage
			}
			more, err := u.read(int64(binary.LittleEndian.Uint32(f))*block+int64(binary.LittleEndian.Uint32(f[8:])), int64(binary.LittleEndian.Uint32(f[16:])))
			if err != nil {
				return err
			}
			if err := u.rock(e, more, again+1); err != nil {
				return err
			}
		}
		b = b[long:]
	}
	return nil
}

func (u *unpacker) folder(e entry, to string, deep int) error {
	all, err := u.entries(e.at, e.size)
	if err != nil {
		return err
	}
	if deep > maxDeep {
		return errImage
	}
	for _, e := range all {
		if u.files++; e.odd || u.files > maxFiles {
			return errImage
		}
		at := filepath.Join(to, e.name)
		if e.folder {
			if err := os.Mkdir(at, 0o755); err != nil {
				return err
			}
			if err := u.folder(e, at, deep+1); err != nil {
				return err
			}
		} else if err := u.file(e, at); err != nil {
			return err
		}
	}
	return nil
}

func (u *unpacker) file(e entry, at string) (err error) {
	if u.bytes += e.size; e.at > u.size || e.size > u.size-e.at || u.bytes > maxImage {
		return errImage
	}
	mode := os.FileMode(0o644)
	if e.runs {
		mode = 0o755
	}
	f, err := os.OpenFile(at, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, f.Close()) }()
	if n, err := io.Copy(f, io.NewSectionReader(u.disk, e.at, e.size)); err != nil {
		return err
	} else if n != e.size {
		return fmt.Errorf("%s came out short", e.name)
	}
	return nil
}
