package main

import (
	"bytes"
	"context"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"
)

// The programs that may get a file from a File card, and how each is started. The list is fixed here: Hetu can only name one of them,
// and nothing that comes from Hetu ends up in a command, but for the path of a file this client wrote under a name of its own making.

//go:embed guard.py
var guard string

// A Program is one of them. Which files it may get matters as much as which program it is:
//   - A slicer gets no 3MF, since a project in one could carry a script that ran on export (CVE-2023-47268).
//   - OBJ, glTF and SVG can point at other files, so nothing gets those yet.
type Program struct {
	ID, Name string
	App      string   // where it is
	Ends     []string // the files it may get, by the end of their name
	Back     bool     // whether its saves go back to Hetu
	Apple    bool     // part of macOS: signed by Apple itself, with no team
	Tried    []string // of each version whose protection was tried, the first one that is safe to open a file in; for the others there's nothing to protect from
	args     []string // what it's started with, before the file
}

var programs = []Program{
	// --disable-autoexec: no script in the file runs. The line after that is guard.py, and without it Blender closes again. As a copy
	// of its own, so one that is open already, with its own settings, isn't used.
	{ID: "blender", Name: "Blender", App: "/Applications/Blender.app", Ends: []string{"blend"}, Back: true, Tried: []string{"4.5.15", "5.2.3", "5.3.1"}, // before those a file could attack Blender itself while it's read (CVE-2026-119722), which guard.py comes too late for
		args: []string{"--disable-autoexec", "--python-exit-code", "1", "--python-expr", guard}},
	{ID: "preview", Name: "Preview", App: "/System/Applications/Preview.app", Ends: []string{"png", "jpg", "jpeg"}, Back: true, Apple: true},
	{ID: "prusaslicer", Name: "PrusaSlicer", App: "/Applications/PrusaSlicer.app", Ends: []string{"stl"}},
	{ID: "orcaslicer", Name: "OrcaSlicer", App: "/Applications/OrcaSlicer.app", Ends: []string{"stl"}},
	{ID: "bambustudio", Name: "Bambu Studio", App: "/Applications/BambuStudio.app", Ends: []string{"stl"}},
}

func programOf(id string) (Program, bool) {
	i := slices.IndexFunc(programs, func(p Program) bool { return p.ID == id })
	if i < 0 {
		return Program{}, false
	}
	return programs[i], true
}

// Signed is who made a program, as it was when someone switched it on here.
type Signed struct {
	ID   string `json:"id"`
	Team string `json:"team,omitempty"`
}

// A desktop is what this client needs of the computer to open a file there. The tests have one of their own.
type desktop interface {
	Here(p Program) bool
	Version(p Program) (string, error)
	Signer(p Program) (Signed, error)
	Check(p Program, by Signed) error // whether it's still that maker's, and whole
	Mark(file string) error           // as something that came from elsewhere
	Start(p Program, file string) error
	Running() (string, error) // the commands of the programs that run
}

var here desktop = mac{}

type mac struct{}

var (
	bundleID = regexp.MustCompile(`^[A-Za-z0-9.-]{3,120}$`)
	teamID   = regexp.MustCompile(`^[A-Z0-9]{10}$`)
)

func (mac) Here(p Program) bool {
	info, err := os.Stat(p.App)
	return runtime.GOOS == "darwin" && err == nil && info.IsDir()
}

// tool runs one of macOS's own, by its whole path and without a shell, and gives everything it said.
func tool(name string, args ...string) (string, error) {
	ctx, stop := context.WithTimeout(context.Background(), 2*time.Minute)
	defer stop()
	var out bytes.Buffer
	c := exec.CommandContext(ctx, name, args...)
	c.Stdout, c.Stderr = &out, &out
	err := c.Run()
	return strings.TrimSpace(out.String()), err
}

func (mac) Version(p Program) (string, error) {
	return tool("/usr/bin/plutil", "-extract", "CFBundleShortVersionString", "raw", "-o", "-", filepath.Join(p.App, "Contents", "Info.plist"))
}

func (m mac) Signer(p Program) (Signed, error) {
	if p.Apple {
		s := Signed{ID: "com.apple." + p.Name}
		return s, m.Check(p, s)
	}
	said, err := tool("/usr/bin/codesign", "-d", "--verbose=2", p.App)
	if err != nil {
		return Signed{}, errors.New("nobody signed it")
	}
	s := Signed{}
	for line := range strings.Lines(said) {
		if v, ok := strings.CutPrefix(strings.TrimSpace(line), "Identifier="); ok {
			s.ID = v
		} else if v, ok := strings.CutPrefix(strings.TrimSpace(line), "TeamIdentifier="); ok {
			s.Team = v
		}
	}
	return s, m.Check(p, s)
}

func requirement(p Program, by Signed) (string, error) {
	if !bundleID.MatchString(by.ID) {
		return "", errors.New("its name is missing in its signature")
	}
	if p.Apple {
		return fmt.Sprintf(`=identifier "com.apple.%s" and anchor apple`, p.Name), nil
	}
	if !teamID.MatchString(by.Team) { // codesign says "not set" for a program that nobody vouches for
		return "", errors.New("its maker isn’t known to Apple")
	}
	return fmt.Sprintf(`=identifier "%s" and anchor apple generic and certificate leaf[subject.OU] = "%s"`, by.ID, by.Team), nil
}

func (mac) Check(p Program, by Signed) error {
	what, err := requirement(p, by)
	if err != nil {
		return err
	}
	said, err := tool("/usr/bin/codesign", "--verify", "--strict", "--verbose=4", "-R", what, p.App)
	if err == nil {
		return nil
	}
	if p.Tried != nil && onlyCaches(p.App, said) { // the program itself still has to be that maker's
		if _, err = tool("/usr/bin/codesign", "--verify", "--strict", "--ignore-resources", "-R", what, p.App); err == nil {
			return nil
		}
	}
	return errors.New("its signature doesn’t fit")
}

var pythonCache = regexp.MustCompile(`^[^/]+(/[^/]+)*/__pycache__/[^/]+\.pyc$`)

// onlyCaches: all that codesign found is what Python keeps beside the scripts it has read, inside the app. Blender may do that when it
// first runs, which breaks its seal by itself. Nothing may be changed or missing, and a line that isn't known counts against it.
func onlyCaches(app, said string) bool {
	found := false
	for line := range strings.Lines(said) {
		line = strings.TrimSpace(line)
		if line == "" || line == app+": a sealed resource is missing or invalid" || strings.HasPrefix(line, "--prepared:") || strings.HasPrefix(line, "--validated:") { // the last two: how far it is
			continue
		}
		at, ok := strings.CutPrefix(line, "file added: "+app+"/Contents/Resources/")
		if !ok || !pythonCache.MatchString(at) || strings.Contains(at, "/../") || strings.HasPrefix(at, "../") {
			return false
		}
		found = true
	}
	return found
}

func (mac) Mark(file string) error {
	_, err := tool("/usr/bin/xattr", "-w", "com.apple.quarantine", fmt.Sprintf("0081;%08x;Hetu;", time.Now().Unix()), file)
	return err
}

// Start has macOS open it, and not this client: a program that an app starts itself may use what that app was allowed, such as Documents.
func (mac) Start(p Program, file string) error {
	_, err := tool("/usr/bin/open", startWith(p, file)...)
	return err
}

func startWith(p Program, file string) []string {
	if len(p.args) == 0 {
		return []string{"-a", p.App, file}
	}
	return append(append([]string{"-n", "-a", p.App, "--args"}, p.args...), file)
}

// fits: whether a file's first bytes are what its name says. A packed .blend isn't unpacked to look further: Blender itself has to say
// that it opened it or wrote it (guard.py) before anything goes on.
func fits(end string, b []byte, size int64) bool {
	is := func(x string) bool { return bytes.HasPrefix(b, []byte(x)) }
	switch end {
	case "blend":
		return is("BLENDER") || is("\x28\xb5\x2f\xfd") || is("\x1f\x8b")
	case "png":
		return is("\x89PNG\r\n\x1a\n")
	case "jpg", "jpeg":
		return is("\xff\xd8\xff")
	case "stl": // in letters, or 80 bytes, a count and 50 bytes for each triangle
		return is("solid") || len(b) >= 84 && size == 84+50*(int64(b[80])|int64(b[81])<<8|int64(b[82])<<16|int64(b[83])<<24)
	}
	return false
}

// letOpen turns a program on or off: "open blender on".
func letOpen(s Settings, args []string) error {
	if len(args) != 2 || args[1] != "on" && args[1] != "off" {
		return errors.New("Say open blender on, or open blender off.")
	}
	p, ok := programOf(args[0])
	if !ok {
		return fmt.Errorf("Hetu can’t open files in %q.", args[0])
	}
	if args[1] == "off" {
		delete(s.Open, p.ID)
		show("Hetu can’t open files in %s on this computer.", p.Name)
		return save(s)
	}
	if !here.Here(p) {
		return fmt.Errorf("%s isn’t on this computer, at %s.", p.Name, p.App)
	}
	if err := triedVersion(p); err != nil {
		return err
	}
	by, err := here.Signer(p)
	if err != nil {
		return fmt.Errorf("%s can’t be used: %w.", p.Name, err)
	}
	if s.Open == nil {
		s.Open = map[string]Signed{}
	}
	s.Open[p.ID] = by
	if err := save(s); err != nil {
		return err
	}
	show("Files from your boards can open in %s here. It asks first.", p.Name)
	return nil
}

func triedVersion(p Program) error {
	if p.Tried == nil {
		return nil
	}
	v, err := here.Version(p)
	if err == nil && fixedIn(p.Tried, v) {
		return nil
	}
	if last := p.Tried[len(p.Tried)-1]; err == nil && later(last, v) {
		return fmt.Errorf("Update %s: a file could attack version %s. %s is safe.", p.Name, oneLine(v, 20), last)
	}
	var all []string
	for _, t := range p.Tried {
		all = append(all, t+" or a later "+t[:strings.LastIndex(t, ".")])
	}
	return fmt.Errorf("Hetu hasn’t been tried with this version of %s. It works with %s.", p.Name, strings.Join(all, ", "))
}

// fixedIn: v is one of these, or a later one with the same first two numbers.
func fixedIn(all []string, v string) bool {
	return slices.ContainsFunc(all, func(t string) bool {
		a, b := numbers(v), numbers(t)
		return a != nil && slices.Equal(a[:2], b[:2]) && a[2] >= b[2]
	})
}
