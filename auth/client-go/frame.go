package main

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"io"
	"os"
	"path/filepath"
)

// One finished frame of a render, read from the folder this client made for it.

const (
	mostSendSide  = 3840
	mostFrameFile = 200 << 20 // bytes
	mostFrameSide = 8192
)

// frameToSend is a frame as a JPEG in base64, encoded anew, so nothing goes along that Blender wrote into the file, such as where the scene lies.
// wide, high: the size that was allowed.
func frameToSend(dir string, frame, wide, high int) (string, error) {
	p, err := frameOf(dir, frame, wide, high)
	if err != nil {
		return "", err
	}
	return packed(noLarger(p, mostSendSide))
}

// frameOf reads one frame from a render's own folder, and follows nothing out of it.
func frameOf(dir string, frame, wide, high int) (image.Image, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, Trouble{"The folder of that render isn’t there any more.", true}
	}
	defer root.Close()
	name := frameName(frame)
	for _, end := range []string{".png", ".jpg"} {
		is, err := root.Lstat(name + end)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil || !is.Mode().IsRegular() || is.Size() > mostFrameFile {
			return nil, Trouble{"That frame’s file is too large, or isn’t an ordinary file.", true}
		}
		f, err := root.Open(name + end)
		if err != nil {
			return nil, Trouble{"That frame can’t be read just now.", false}
		}
		defer f.Close()
		if now, err := f.Stat(); err != nil || !os.SameFile(is, now) {
			return nil, Trouble{"That frame can’t be read just now.", false}
		}
		b, err := io.ReadAll(io.LimitReader(f, mostFrameFile))
		if err != nil {
			return nil, Trouble{"That frame can’t be read just now.", false}
		}
		if says, _, err := image.DecodeConfig(bytes.NewReader(b)); err == nil && (says.Width > min(wide, mostFrameSide) || says.Height > min(high, mostFrameSide)) {
			return nil, Trouble{fmt.Sprintf("That frame is larger than was allowed, or than %d on a side.", mostFrameSide), true}
		}
		p, err := opened(b, "png", "jpeg")
		if err != nil {
			return nil, Trouble{"That frame isn’t finished yet, or it’s larger than 40 million pixels.", false}
		}
		return p, nil
	}
	if _, err := root.Lstat(name + ".exr"); err == nil {
		return nil, Trouble{"That scene renders to OpenEXR, which can’t be sent. Set its output to PNG and add it again at that computer.", true}
	}
	return nil, Trouble{"That frame isn’t there yet, or its scene renders to something other than PNG or JPEG.", true}
}

func frameName(frame int) string { return fmt.Sprintf("f_%04d", frame) }

// frameBegun: whether Blender has got as far as that frame. Until then the one before may be half written.
func frameBegun(dir string, frame int) bool {
	for _, end := range []string{".png", ".jpg", ".exr"} {
		if _, err := os.Lstat(filepath.Join(dir, frameName(frame)+end)); err == nil {
			return true
		}
	}
	return false
}

// noLarger makes a picture smaller when a side is longer than that.
func noLarger(p image.Image, most int) image.Image {
	w, h := p.Bounds().Dx(), p.Bounds().Dy()
	long := max(w, h)
	if long <= most {
		return p
	}
	return fitted(p, max(w*most/long, 1), max(h*most/long, 1))
}
