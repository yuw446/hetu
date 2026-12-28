package main

import (
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

// holdsLent: whether a word of a command names the folder with friends' pictures, or one around it. A tool's server that gets such a folder could
// read them out to an AI. What a server finds by settings of its own can't be seen here.
func holdsLent(command []string) bool {
	dir, err := lentDir()
	if err != nil {
		return false
	}
	if _, err := os.Lstat(dir); err != nil {
		return false
	}
	same := func(p string) string {
		if real, err := filepath.EvalSymlinks(p); err == nil {
			p = real
		}
		return strings.ToLower(filepath.Clean(p))
	}
	within := func(of, p string) bool {
		in, err := filepath.Rel(of, p)
		return err == nil && in != ".." && !strings.HasPrefix(in, ".."+string(filepath.Separator))
	}
	dir = same(dir)
	for _, word := range command[min(1, len(command)):] {
		for _, p := range pathsIn(word) {
			if at := same(p); within(at, dir) || within(dir, at) {
				return true
			}
		}
	}
	return false
}

// pathsIn is every full path that a word of a command may stand for: the word itself, --root=path, src=path,dst=/x, path:/x, file:///path, on
// Windows /mnt/c/path, and any of them inside JSON. Rather one too many than one too few.
func pathsIn(word string) (all []string) {
	const cuts = "=,;\"'`[]{}()"
	try := func(p string) {
		p = strings.TrimSpace(p)
		plain := []string{p}
		var said string
		if strings.Contains(p, `\`) && json.Unmarshal([]byte(`"`+p+`"`), &said) == nil {
			plain = append(plain, said)
		}
		for i, x := range plain {
			plain[i] = fromFileURL(x)
		}
		if runtime.GOOS == "windows" {
			for _, x := range plain {
				if y := fromLinux(x); y != "" {
					plain = append(plain, y)
				}
			}
		}
		for _, x := range plain {
			// A mount has its target after a colon. The one after a drive's letter isn't that.
			for i, c := range x {
				if c == ':' && i > 1 && filepath.IsAbs(x[:i]) {
					all = append(all, x[:i])
				}
			}
			if filepath.IsAbs(x) {
				all = append(all, x)
			}
		}
	}
	try(word)
	for i := range word {
		if i > 0 && !strings.ContainsRune(cuts, rune(word[i-1])) {
			continue
		}
		rest := word[i:]
		try(rest) // a folder's own name can have a comma in it
		if end := strings.IndexAny(rest, cuts); end > 0 {
			try(rest[:end])
		}
	}
	return all
}

// fromFileURL is the path in a file: address, or the text as it was.
func fromFileURL(x string) string {
	if len(x) < 5 || !strings.EqualFold(x[:5], "file:") {
		return x
	}
	x = x[5:]
	if rest, ok := strings.CutPrefix(x, "//"); ok {
		x = rest
		if len(x) > 9 && strings.EqualFold(x[:9], "localhost") {
			x = x[9:]
		}
	}
	if p, err := url.PathUnescape(x); err == nil {
		x = p
	}
	if len(x) > 2 && x[0] == '/' && x[2] == ':' {
		x = x[1:] // /C:/…
	}
	return filepath.FromSlash(x)
}

var onDrive = regexp.MustCompile(`(?i)^/{1,2}(mnt/|host_mnt/|run/desktop/mnt/host/|cygdrive/)?([a-z])(/[^:]*)?(:.*)?$`)

// fromLinux is a Windows folder that was written the way WSL, Docker or Git's shell do, /mnt/c/Users or /c/Users, as Windows writes it, or "".
func fromLinux(x string) string {
	m := onDrive.FindStringSubmatch(strings.ReplaceAll(x, `\`, "/"))
	if m == nil || m[1]+m[3]+m[4] == "" { // the /c of "cmd /c" is no folder
		return ""
	}
	return strings.ToUpper(m[2]) + `:\` + strings.ReplaceAll(strings.TrimPrefix(m[3], "/"), "/", `\`) + m[4]
}
