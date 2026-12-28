package win

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"

	"hetu-client-front"
)

// What the app does by itself on Windows: an update that puts itself in place. The steps with the files are in update.go.

const (
	stayPaused = "--app-paused"  // to a new app, from one that was
	triedKey   = "NotStarted"    // in the registry: a version that went back
	justNow    = "--app-updated" // to a new app, from the one it replaces, or from whoever installs it
	swapping   = " swap"         // the end of a name that is held while a version goes in another's place
)

func (a *app) own(do string) bool {
	if do != "update" {
		return false
	}
	a.update()
	return true
}

// only holds the name that lets one app run for each settings folder.
type only struct {
	name string
	held uintptr
}

// hold says whether this is the first with that name.
func (o *only) hold() bool {
	h, _, already := createMutex.Call(0, 0, uintptr(unsafe.Pointer(utf(`Local\`+o.name))))
	if errors.Is(already, syscall.ERROR_ALREADY_EXISTS) {
		_ = syscall.CloseHandle(syscall.Handle(h))
		return false
	}
	o.held = h
	return true
}

func (o *only) release() {
	if o.held != 0 {
		_ = syscall.CloseHandle(syscall.Handle(o.held))
		o.held = 0
	}
}

func (a *app) updater() updater {
	return updater{app: installed(), open: openToRead, start: a.startNew, wait: 2 * time.Minute, after: 10 * time.Second, retry: 10 * time.Second} // a virus scanner looks a new program over before its first start
}

// openToRead lets others read the file, rename and delete it, and not write to it.
func openToRead(file string) (*os.File, error) {
	const shareDelete = 4
	p, err := syscall.UTF16PtrFromString(file)
	if err != nil {
		return nil, err
	}
	h, err := syscall.CreateFile(p, syscall.GENERIC_READ, syscall.FILE_SHARE_READ|shareDelete, nil, syscall.OPEN_EXISTING, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(h), file), nil
}

// startNew starts what is installed now. Until it runs well, it's in a job object, to end it with all that it started.
func (a *app) startNew(paused bool) (*started, error) {
	job, _, err := createJob.Call(0, 0)
	if job == 0 {
		return nil, err
	}
	letGo := func() { _ = syscall.CloseHandle(syscall.Handle(job)) } // that ends nothing
	a.only.release()                                                 // for the new one
	words := []string{justNow}
	if paused {
		words = append(words, stayPaused)
	}
	if a.from != "" {
		words = append(words, came+a.from)
	}
	c := exec.Command(installed(), words...)
	c.Dir = filepath.Dir(installed())
	if err := c.Start(); err != nil {
		letGo()
		return nil, err
	}
	_, _, _ = allowForeground.Call(uintptr(c.Process.Pid)) // to say that it runs, in front
	if err := intoJob(job, uint32(c.Process.Pid)); err != nil {
		_ = c.Process.Kill()
		_ = c.Wait()
		letGo()
		return nil, err
	}
	ended := make(chan struct{})
	go func() {
		_ = c.Wait()
		close(ended)
	}()
	return &started{ended: ended, code: func() int { return c.ProcessState.ExitCode() }, letGo: letGo, end: func() {
		_, _, _ = terminateJob.Call(job, 1)
		<-ended
		letGo()
	}}, nil
}

func intoJob(job uintptr, process uint32) error {
	const setQuota, terminate = 0x0100, 0x0001
	p, err := syscall.OpenProcess(setQuota|terminate, false, process) // it can't be another one's number yet: c still holds the process
	if err != nil {
		return err
	}
	defer syscall.CloseHandle(p)
	if ok, _, err := assignToJob.Call(job, uintptr(p)); ok == 0 {
		return err
	}
	return nil
}

// serviceEnded waits until nobody answers for the settings folder any more. Lamps may have to be given back first.
func (a *app) serviceEnded() bool {
	for until := time.Now().Add(25 * time.Second); time.Now().Before(until); time.Sleep(50 * time.Millisecond) {
		if !answered(a.folder) {
			return true
		}
	}
	return false
}

// update asks first, with what the signed text says, and only then downloads anything.
func (a *app) update() {
	if a.front.Updating || a.front.System.Loose {
		return
	}
	if a.swaps.name = a.only.name + swapping; !a.swaps.hold() {
		a.Tell("Not now", "A Hetu Client is being installed. Wait until that’s done.")
		return
	}
	now, _, _ := a.front.Service.Look()
	if words := front.Busy(now, a.front.System); words != "" {
		a.swaps.release()
		a.Tell("Not now", words)
		return
	} else if words := front.OpenFiles(now, a.front.System); words != "" && !a.Sure("Update anyway?", words, "Cancel", "Update Anyway") {
		a.swaps.release()
		return
	}
	a.front.Updating = true
	a.front.Draw()
	go func() {
		var v newVersion
		err := a.front.Service.Get(&v, "update")
		a.Main(func() {
			// Windows' own window, as for all that puts a program on this PC
			if err == nil && a.dialog("Update to version "+v.Version+"?", v.about(), []string{"Not Now", "Update"}, false) == 1 {
				go func() {
					err := a.replace(v)
					a.Main(func() { a.updated(v.Version, err, err == nil) })
				}()
				return
			}
			a.updated(v.Version, err, false)
		})
	}()
}

// replace downloads and installs it.
func (a *app) replace(v newVersion) error {
	u := a.updater()
	folder, err := u.folder()
	if err != nil {
		return no(getReady, "Windows doesn’t let the app write in the folder it’s in."+untouched, scanner, err)
	}
	defer os.RemoveAll(folder)
	var got struct{ File, SHA256 string }
	if err := a.front.Service.Get(&got, "update", v.Version, folder); err != nil {
		return no("Download the new version", err.Error()+untouched, "", nil)
	}
	now, _, running := a.front.Service.Look()
	if words := front.Busy(now, a.front.System); words != "" {
		return front.NotNow{Words: words}
	}
	v.SHA256 = got.SHA256
	a.from = a.version
	a.front.Service.Stop() // two with one pairing would push each other out of Hetu
	if !a.serviceEnded() {
		err = no("Bring the old version to rest", "What the app was doing didn’t end."+untouched, "Quit Hetu Client in its menu by the clock, open it again, and try once more.", nil)
	} else if err = u.install(got.File, v, !running); err == nil {
		return nil
	}
	if a.only.held == 0 && !a.only.hold() {
		return no(starting, "The new version didn’t start as it should, and Hetu Client was opened a second time meanwhile.", "Quit both in their menus by the clock, and open it again.", err)
	}
	if running {
		a.front.Service.Start()
	}
	if n := (notStarted{}); errors.As(err, &n) {
		_ = writeText(appKey, triedKey, v.Version)
		a.Main(func() { a.front.System.Failed = v.Version })
	}
	return err
}

func (a *app) updated(to string, err error, installed bool) {
	a.front.Updating = false
	a.front.Draw()
	if err == nil && installed { // the new one runs already, and says so
		a.Quit()
		return
	}
	a.swaps.release()
	if wait := (front.NotNow{}); errors.As(err, &wait) {
		a.Tell("Not now", wait.Words)
	} else if err != nil {
		a.trouble("Not updated", a.version, to, err)
	}
}

// trouble shows what went wrong, with a button to copy that.
func (a *app) trouble(head, from, to string, err error) {
	r := front.Report{Title: head, From: from, To: to, Place: installed(), System: windows(), When: time.Now(), Err: err}
	if a.put(r.Ask(), false) == 1 && !copyText(r.Details()) {
		a.Tell("Not copied", "Another program holds the clipboard just now.\n\n"+r.Details())
	}
}

// begin is front.Begin for the installed app. An update has settled before the service starts, so a step back never ends a job or touches the settings.
func (a *app) begin(version string, paused, fresh bool) {
	works := a.front.Service.Do("help") == nil
	a.Main(func() { // in the loop that hears Windows, so that one runs too
		if works {
			a.runsWell(version)
		} else if fresh { // the one before it comes back
			_, _, _ = postQuit.Call(1)
			return
		}
		a.front.Draw()
		a.front.Begin(paused)
		if works && fresh {
			a.front.Updated(cameFrom(os.Args), version, paused, func(q front.Ask) { a.put(q, false) })
		}
	})
}

// runsWell is what a new app says once both halves of it work. Until then the one before it waits, to go back in its place.
func (a *app) runsWell(version string) {
	u := a.updater()
	u.settled()
	time.AfterFunc(20*time.Second, func() { _ = os.Remove(u.app + finished) }) // the one before has quit by then
	_, _, _ = regDeleteKeyValue.Call(currentUser, uintptr(unsafe.Pointer(utf(appKey))), uintptr(unsafe.Pointer(utf(triedKey))))
	a.front.System.Failed = ""
	if was, _ := readText(currentUser, appKey, "DisplayVersion"); was != version {
		_ = writeText(appKey, "DisplayVersion", version) // in Windows' list of installed apps
	}
}
