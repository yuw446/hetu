package win

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

// Where the app lives: in this person's own programs folder, so nothing here needs an administrator. It copies itself there after a yes, with a line in
// the Start menu and one in the list of installed apps. It opens at sign-in only once that's ticked.

const (
	localMachine, currentUser = 0x80000002, 0x80000001

	runKey      = `Software\Microsoft\Windows\CurrentVersion\Run`
	approvedKey = `Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run` // Windows' own switch for it, in its Settings
	appKey      = `Software\Microsoft\Windows\CurrentVersion\Uninstall\Hetu Client`
	atLogin     = "--app-login"
)

func installed() string {
	base, err := os.UserCacheDir()
	if err != nil {
		return ""
	}
	return filepath.Join(base, "Programs", "Hetu Client", "Hetu-Client.exe")
}

func isInstalled() bool { _, err := os.Stat(installed()); return err == nil }

func samePlace(a, b string) bool {
	x, no := os.Stat(a)
	y, neither := os.Stat(b)
	return no == nil && neither == nil && os.SameFile(x, y)
}

func menuEntry() string {
	base, _ := os.UserConfigDir()
	return filepath.Join(base, "Microsoft", "Windows", "Start Menu", "Programs", title+".lnk")
}

// removeHere takes the app off this PC. What it knows stays, in case it comes back.
func removeHere(me string) error {
	if !it.Sure("Remove Hetu Client from this PC?", "If it’s running, it closes first. Its settings and pairing stay in "+`%APPDATA%\Hetu client`+". Delete that folder too if you won’t use it again, and remove this PC in Hetu’s Settings.", "Cancel", "Remove") {
		return nil
	}
	if it.swaps.name = it.only.name + swapping; !it.swaps.hold() {
		it.Tell("Hetu Client is being updated", "Wait until that’s done. Then remove it.")
		return nil
	}
	if x, is := it.other(); is && !it.leaves(x) {
		return nil
	}
	_ = it.SetAtLogin(false)
	_, _, _ = regDeleteTree.Call(currentUser, uintptr(unsafe.Pointer(utf(appKey))))
	_ = os.Remove(menuEntry())
	it.updater().tidy()
	_ = os.Remove(installed() + aside)
	// A program that runs can't be deleted, only moved. Windows clears out that folder by and by.
	if samePlace(me, installed()) {
		if dir, err := os.MkdirTemp("", "hetu-removed-"); err == nil {
			_ = os.Rename(me, filepath.Join(dir, "Hetu-Client.exe"))
		}
	}
	_ = os.Remove(filepath.Dir(installed()))
	it.Tell("Hetu Client was removed", "Its settings are still there, as said before.")
	return nil
}

// ---------- opening at sign-in ----------

func loginLine() string {
	me, _ := os.Executable()
	return `"` + me + `" ` + atLogin
}

func (a *app) AtLogin() bool {
	line, ok := readText(currentUser, runKey, title)
	if !ok || !strings.EqualFold(line, loginLine()) {
		return false
	}
	var how [12]byte
	size, kind := uint32(len(how)), uint32(0)
	const anyKind = 0xffff
	failed, _, _ := regGetValue.Call(currentUser, uintptr(unsafe.Pointer(utf(approvedKey))), uintptr(unsafe.Pointer(utf(title))), anyKind, uintptr(unsafe.Pointer(&kind)), uintptr(unsafe.Pointer(&how[0])), uintptr(unsafe.Pointer(&size)))
	return failed != 0 || how[0]&1 == 0 // odd: switched off in Windows' Settings
}

func (a *app) SetAtLogin(on bool) error {
	_, _, _ = regDeleteKeyValue.Call(currentUser, uintptr(unsafe.Pointer(utf(approvedKey))), uintptr(unsafe.Pointer(utf(title))))
	if !on {
		_, _, _ = regDeleteKeyValue.Call(currentUser, uintptr(unsafe.Pointer(utf(runKey))), uintptr(unsafe.Pointer(utf(title))))
		return nil
	}
	return writeText(runKey, title, loginLine())
}

// ---------- the registry ----------

func readText(root uintptr, key, name string) (string, bool) {
	var text [2048]uint16
	size := uint32(unsafe.Sizeof(text))
	const onlyText = 2
	failed, _, _ := regGetValue.Call(root, uintptr(unsafe.Pointer(utf(key))), uintptr(unsafe.Pointer(utf(name))), onlyText, 0, uintptr(unsafe.Pointer(&text[0])), uintptr(unsafe.Pointer(&size)))
	s := syscall.UTF16ToString(text[:])
	return s, failed == 0 && s != ""
}

func readNumber(key, name string) (n uint32, ok bool) {
	size := uint32(4)
	const onlyNumber = 0x10
	failed, _, _ := regGetValue.Call(currentUser, uintptr(unsafe.Pointer(utf(key))), uintptr(unsafe.Pointer(utf(name))), onlyNumber, 0, uintptr(unsafe.Pointer(&n)), uintptr(unsafe.Pointer(&size)))
	return n, failed == 0
}

func writeText(key, name, text string) error {
	b, _ := syscall.UTF16FromString(text)
	if failed, _, _ := regSetKeyValue.Call(currentUser, uintptr(unsafe.Pointer(utf(key))), uintptr(unsafe.Pointer(utf(name))), 1, uintptr(unsafe.Pointer(&b[0])), uintptr(2*len(b))); failed != 0 {
		return syscall.Errno(failed)
	}
	return nil
}

// ---------- the Start menu ----------

func shortcut(at, to string) error {
	link := guid{Data1: 0x00021401, Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
	asLink := guid{Data1: 0x000214F9, Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
	asFile := guid{Data1: 0x0000010b, Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
	var x, file *object
	if failed, _, _ := coCreate.Call(uintptr(unsafe.Pointer(&link)), 0, 1, uintptr(unsafe.Pointer(&asLink)), uintptr(unsafe.Pointer(&x))); int32(failed) < 0 || x == nil {
		return errors.New("The Start menu couldn’t be changed.")
	}
	defer x.call(release)
	const setFolder, setPath, save = 9, 20, 6
	path, folder, name := utf(to), utf(filepath.Dir(to)), utf(at)
	err := errors.Join(x.call(setPath, uintptr(unsafe.Pointer(path))), x.call(setFolder, uintptr(unsafe.Pointer(folder))), x.call(0, uintptr(unsafe.Pointer(&asFile)), uintptr(unsafe.Pointer(&file))))
	if err == nil && file != nil {
		err = file.call(save, uintptr(unsafe.Pointer(name)), 1)
		_ = file.call(release)
	}
	runtime.KeepAlive(path)
	runtime.KeepAlive(folder)
	runtime.KeepAlive(name)
	return err
}

// answered: whether a client answers for the settings folder. It holds the file "running" there: ../../client-go/one_windows.go.
func answered(folder string) bool {
	f, err := syscall.UTF16PtrFromString(filepath.Join(folder, "running"))
	if err != nil {
		return false
	}
	h, err := syscall.CreateFile(f, syscall.GENERIC_READ, 0, nil, syscall.OPEN_EXISTING, 0, 0)
	if err == nil {
		_ = syscall.CloseHandle(h)
	}
	return err == syscall.Errno(32) // ERROR_SHARING_VIOLATION
}

// anOlderOne says whether a client from before the file "running" (0.15 and earlier) is open in a terminal window. It can't be asked to leave, and two
// with one pairing push each other out of Hetu. One that runs for another settings folder looks the same from here, so it's only a reason to ask.
func anOlderOne(folder string) bool {
	if answered(folder) { // by one that can be asked
		return false
	}
	found := false
	each(func(p uint32, name string) { // the app's own file has that name too, also once it was replaced
		found = found || strings.EqualFold(name, "hetu-client.exe") && !strings.EqualFold(filepath.Dir(fileOf(p)), filepath.Dir(installed()))
	})
	return found
}

// fileOf is the program a process runs, or nothing.
func fileOf(process uint32) string {
	const limited = 0x1000 // PROCESS_QUERY_LIMITED_INFORMATION
	h, err := syscall.OpenProcess(limited, false, process)
	if err != nil {
		return ""
	}
	defer syscall.CloseHandle(h)
	var at [2048]uint16
	n := uint32(len(at))
	if ok, _, _ := processFile.Call(uintptr(h), 0, uintptr(unsafe.Pointer(&at[0])), uintptr(unsafe.Pointer(&n))); ok == 0 {
		return ""
	}
	return syscall.UTF16ToString(at[:])
}
