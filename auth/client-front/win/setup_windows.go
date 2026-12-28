package win

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"hetu-client-front"
)

// Installing by hand: whoever opens a downloaded app gets asked, the one that runs closes, and the new one goes in its place with the steps of an
// update (update.go). So one that doesn't start goes away again, and the one before comes back.

const (
	closes = 20 * time.Second // lamps may have to be given back first
	ends   = 5 * time.Second
)

// other is a Hetu Client that runs for the same settings.
type other struct {
	thread, process uint32
	file            string
}

func (a *app) other() (x other, is bool) {
	h, _, _ := findWindow.Call(uintptr(unsafe.Pointer(utf(className))), uintptr(unsafe.Pointer(utf(a.only.name))))
	if h == 0 {
		return x, false
	}
	thread, _, _ := windowThread.Call(h, uintptr(unsafe.Pointer(&x.process)))
	x.thread, x.file = uint32(thread), fileOf(x.process)
	return x, thread != 0
}

// versionThere is the version of the installed app, or nothing. The app says it itself: Windows' list of apps can be behind.
func versionThere() string {
	if !isInstalled() {
		return ""
	}
	if f, err := openToRead(installed()); err == nil {
		v := versionIn(f)
		_ = f.Close()
		if v != "" && v != "0.0.0" { // the entry was empty before 0.15.25
			return v
		}
	}
	ctx, stop := context.WithTimeout(context.Background(), ends)
	defer stop()
	b, _ := exec.CommandContext(ctx, installed(), "help").Output()
	line, _, _ := strings.Cut(string(b), "\n")
	if v := strings.TrimSpace(strings.TrimPrefix(line, "Hetu client ")); isVersion(v) {
		return v
	}
	was, _ := readText(currentUser, appKey, "DisplayVersion")
	return was
}

// offers asks whether to install this version. A no runs it from where it is, if none runs yet.
func (a *app) offers(version string, runs bool) bool {
	ask, words, no, yes := "Install Hetu Client on this PC?", "It goes into your own programs folder and into the Start menu. It needs no administrator, and it doesn’t open at sign-in until you tick that.", "Only Run It Now", "Install"
	if isInstalled() {
		was := a.from
		ask, words, yes = "Replace "+strings.TrimSpace("Hetu Client "+was)+" with "+version+"?", "Your pairing and settings stay as they are.", "Replace"
		if was != "" && front.Older(version, was) {
			ask, words, yes = "Go back to an older Hetu Client?", version+" is older than "+was+", which is installed. It may lack what was put right since. Your pairing and settings stay as they are.", "Replace with the Older"
		}
	}
	if runs {
		words += "\n\nHetu Client is running now. It closes first, and an answer or a render that’s on its way there ends. Then the new version opens by itself."
		no, yes = "Cancel", "Close It and "+yes
	} else {
		words += "\n\nIf the Hetu client runs in a terminal window, close that first: a render there would end."
	}
	return a.Sure(ask, words, no, yes)
}

// setUp installs this version, and closes x first, if one runs.
func (a *app) setUp(me, version string, x other, runs bool) error {
	if a.swaps.name = a.only.name + swapping; !a.swaps.hold() {
		a.Tell("Hetu Client is being updated", "Wait until that’s done. Then open this file again if you still need it.")
		return nil
	}
	defer a.swaps.release()
	if runs {
		if x.thread == 0 { // it was only just opened, or is closing
			a.during("Looking for the Hetu Client that runs…", func() {
				for until := time.Now().Add(ends); x.thread == 0 && time.Now().Before(until); time.Sleep(100 * time.Millisecond) {
					x, _ = a.other()
				}
			})
		}
		if x.thread == 0 {
			a.Tell("Hetu Client is busy", "It’s just opening or closing, or this file is open twice. Wait a moment and open this file again.")
			return nil
		}
		if !a.offers(version, true) || !a.leaves(x) {
			return nil
		}
		if !a.only.hold() {
			a.Tell("Hetu Client was opened again", "Nothing was changed. Open this file again to install it.")
			return nil
		}
	}
	var err error
	a.during("Installing Hetu Client "+version+"…", func() { err = a.install(me, version) })
	if err != nil {
		if a.only.release(); runs { // as it was before
			_ = exec.Command(x.file).Start()
		}
		a.trouble("The new version isn’t installed", a.from, version, err)
		return err
	}
	if err := listed(version); err != nil {
		a.trouble("Installed, but one thing is missing", a.from, version, err)
	}
	return nil
}

// install copies the app beside its place and puts it there. It says itself that it runs: begin.
func (a *app) install(me, version string) error {
	u := a.updater()
	if err := os.MkdirAll(filepath.Dir(u.app), 0o700); err != nil {
		return no(getReady, "Windows doesn’t let the app make its folder."+untouched, "", err)
	}
	u.tidy()
	folder, err := u.folder()
	if err != nil {
		return no(getReady, "Windows doesn’t let the app write in its folder."+untouched, scanner, err)
	}
	defer os.RemoveAll(folder)
	file := filepath.Join(folder, "Hetu-Client.exe")
	sum, err := copyFile(me, file)
	if err != nil {
		return no(getReady, "The app couldn’t be copied."+untouched, "Look whether there’s room on the disk, and try again.", err)
	}
	return u.install(file, newVersion{Version: version, SHA256: sum}, false)
}

func copyFile(from, to string) (sum string, err error) {
	in, err := openToRead(from)
	if err != nil {
		return "", err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o700)
	if err != nil {
		return "", err
	}
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(out, h), in)
	for _, x := range []error{out.Sync(), out.Close()} {
		if err == nil {
			err = x
		}
	}
	return hex.EncodeToString(h.Sum(nil)), err
}

// listed puts the app in the Start menu and in Windows' list of installed apps.
func listed(version string) error {
	const step, next = "Put it in the Start menu and the list of apps", "Hetu Client runs all the same. Open this file again to put that right."
	to := installed()
	if err := shortcut(menuEntry(), to); err != nil {
		return no(step, "Hetu Client isn’t in the Start menu.", next, err)
	}
	for name, text := range map[string]string{"DisplayName": title, "DisplayVersion": version, "Publisher": "Hetu", "DisplayIcon": to, "InstallLocation": filepath.Dir(to), "UninstallString": `"` + to + `" --app-remove`} {
		if err := writeText(appKey, name, text); err != nil {
			return no(step, "Hetu Client isn’t in Windows’ list of installed apps.", next, err)
		}
	}
	return nil
}

// ---------- closing the one that runs ----------

const (
	mayWait, mayEnd, mayLook = 0x00100000, 0x0001, 0x1000
	wmQuit                   = 0x0012
)

// leaves closes x, as if someone had chosen Quit in its menu, and says whether it's gone. Every version since the first one hears that. One that hangs is
// ended, after a yes.
func (a *app) leaves(x other) bool {
	const step = "Close the Hetu Client that runs"
	stays := func(err error) bool {
		a.trouble("Hetu Client is still running", "", a.version, no(step, "It couldn’t be closed."+untouched, "Choose Quit Hetu Client in its menu by the clock. If there’s no icon, restart the PC. Then open this file again.", err))
		return false
	}
	h, err := syscall.OpenProcess(mayWait|mayEnd|mayLook, false, x.process)
	if err != nil {
		return stays(err)
	}
	defer syscall.CloseHandle(h) // while it's held, the number belongs to no other program
	if x.file == "" || fileOf(x.process) != x.file {
		return stays(nil)
	}
	if ok, _, err := postToThread.Call(uintptr(x.thread), wmQuit, 0, 0); ok == 0 {
		return stays(err)
	}
	gone := false
	a.during("Closing Hetu Client…", func() { gone = over(h, x.file, closes) })
	if gone {
		return true
	}
	if !a.Sure("Hetu Client doesn’t close. End it?", "Windows then ends it at once, with whatever it’s doing. Your pairing and settings stay.\n\nThe program is "+x.file, "Cancel", "End It") {
		return false
	}
	a.during("Ending Hetu Client…", func() {
		err = syscall.TerminateProcess(h, 1)
		for _, p := range running(x.file) { // its service, if that hangs too
			if s, no := syscall.OpenProcess(mayEnd|mayLook, false, p); no == nil {
				if fileOf(p) == x.file {
					_ = syscall.TerminateProcess(s, 1)
				}
				_ = syscall.CloseHandle(s)
			}
		}
		gone = over(h, x.file, ends)
	})
	if !gone {
		return stays(err)
	}
	return true
}

// over waits until the app has ended, and the service it started too.
func over(h syscall.Handle, file string, long time.Duration) bool {
	for until := time.Now().Add(long); time.Now().Before(until); time.Sleep(100 * time.Millisecond) {
		if is, err := syscall.WaitForSingleObject(h, 0); err == nil && is == syscall.WAIT_OBJECT_0 && len(running(file)) == 0 {
			return true
		}
	}
	return false
}

// running are the processes of that program, without this one.
func running(file string) (all []uint32) {
	each(func(p uint32, name string) {
		if int(p) != os.Getpid() && strings.EqualFold(name, filepath.Base(file)) && strings.EqualFold(fileOf(p), file) {
			all = append(all, p)
		}
	})
	return all
}

// each goes through all processes, with the name of each one's program.
func each(f func(process uint32, name string)) {
	all, err := syscall.CreateToolhelp32Snapshot(syscall.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return
	}
	defer syscall.CloseHandle(all)
	var p syscall.ProcessEntry32
	p.Size = uint32(unsafe.Sizeof(p))
	for err = syscall.Process32First(all, &p); err == nil; err = syscall.Process32Next(all, &p) {
		f(p.ProcessID, syscall.UTF16ToString(p.ExeFile[:]))
	}
}

// windows is the system's version, for whoever helps.
func windows() string {
	build, _ := readText(localMachine, `SOFTWARE\Microsoft\Windows NT\CurrentVersion`, "CurrentBuild")
	return "Windows, build " + build
}

// copyText puts words on the clipboard.
func copyText(words string) bool {
	const text, movable = 13, 2
	b, _ := syscall.UTF16FromString(strings.ReplaceAll(words, "\n", "\r\n"))
	for range 10 { // another program may hold it for a moment
		if ok, _, _ := openClipboard.Call(it.hwnd); ok != 0 {
			defer closeClipboard.Call()
			_, _, _ = emptyClipboard.Call()
			m, _, _ := globalAlloc.Call(movable, uintptr(2*len(b)))
			if m == 0 {
				return false
			}
			at, _, _ := globalLock.Call(m)
			if at == 0 {
				return false
			}
			copy(unsafe.Slice((*uint16)(unsafe.Add(unsafe.Pointer(nil), at)), len(b)), b)
			_, _, _ = globalUnlock.Call(m)
			ok, _, _ = setClipboard.Call(text, m) // Windows frees it
			return ok != 0
		}
		time.Sleep(50 * time.Millisecond)
	}
	return false
}
