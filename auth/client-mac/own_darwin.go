package main

import (
	"errors"
	"os"
	"os/exec"
	"time"

	"hetu-client-front"
)

// What only the Mac's app has: boards without the internet, and an update that puts itself in place.

func (a *app) own(do string) bool {
	switch do {
	case "update":
		a.update()
	case "offline":
		_, list, _ := a.front.Service.Look()
		a.front.Run(do, func() error {
			at, err := a.offline.Open(list.Home)
			if err != nil {
				return err
			}
			return exec.Command("/usr/bin/open", at).Run()
		})
	case "boards off":
		a.keepNone(do)
	default:
		return false
	}
	return true
}

// keepNone takes the boards off this Mac. The offline program ends first, which writes down the last changes, so that they count too.
func (a *app) keepNone(do string) {
	go func() {
		a.offline.Stop()
		list, err := a.front.Service.Read()
		a.Main(func() {
			if err != nil {
				a.Said(do)
				a.Tell("That didn’t work", "Hetu Client couldn’t see whether changes to your boards are only on this Mac, so it kept the boards. Try again.")
				return
			}
			if words := onlyHere(list); words != "" && !a.Sure("Stop keeping boards here?", words, "Cancel", "Delete Them") {
				a.Said(do)
				return
			}
			a.front.Run(do, func() error {
				a.offline.Stop() // opened again meanwhile
				return a.front.Service.Do("boards", "off")
			})
		})
	}()
}

// update asks first, with what the signed text says, and only then downloads anything.
func (a *app) update() {
	if a.front.Updating {
		return
	}
	now, _, _ := a.front.Service.Look()
	if words := front.Busy(now, a.front.System); words != "" {
		a.Tell("Not now", words)
		return
	} else if words := front.OpenFiles(now, a.front.System); words != "" && !a.Sure("Update anyway?", words, "Cancel", "Update Anyway") {
		return
	}
	a.front.Updating = true
	a.front.Draw()
	go func() {
		var v NewVersion
		err := a.front.Service.Get(&v, a.front.Service.Update()...)
		a.Main(func() {
			// macOS's own window, as for all that puts a program on this Mac
			if err == nil && a.alert("Update to version "+v.Version+"?", v.about(), []string{"Not Now", "Update"}, false) == 1 {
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

// replace downloads and installs it. The folder stays only when the person has to use the file by hand.
func (a *app) replace(v NewVersion) error {
	folder, err := os.MkdirTemp("", "hetu-update-") // for this person alone
	if err != nil {
		return err
	}
	var got struct{ File string }
	if err = a.front.Service.Get(&got, a.front.Service.Update(v.Version, folder)...); err == nil {
		now, _, running := a.front.Service.Look()
		if words := front.Busy(now, a.front.System); words != "" {
			err = front.NotNow{Words: words}
		} else {
			a.offline.Stop()
			a.mine.Stop()
			a.front.Service.Stop()
			if err = a.updater.Install(got.File, v.Version, !running); err != nil && running {
				a.front.Service.Start()
			}
		}
	} else {
		err = no("Download the new version", err.Error()+untouched, "", nil)
	}
	if hand := (byHand{}); errors.As(err, &hand) {
		if _, shut := command("/usr/bin/open", got.File); shut != nil {
			err = no(hand.Step, hand.Words+" The download couldn’t be opened either.", "Get the new version in Hetu’s Settings, under this Mac.", hand.Cause)
			_ = os.RemoveAll(folder)
		}
		return err
	}
	_ = os.RemoveAll(folder)
	return err
}

func (a *app) updated(to string, err error, installed bool) {
	a.front.Updating = false
	a.front.Draw()
	if err == nil {
		if installed { // the new one runs already, and says so
			a.Quit()
		}
		return
	}
	r := front.Report{Title: "Not updated", From: a.updater.version(a.updater.app), To: to, Place: a.updater.app, System: "macOS " + system(), When: time.Now(), Err: err}
	wait, own := front.NotNow{}, byHand{}
	if errors.As(err, &wait) {
		a.Tell("Not now", wait.Words)
		return
	}
	more := []string{}
	if errors.As(err, &own) {
		r.Title = "One step by hand"
		own.Next = "The new version is checked and open in the Finder. Quit Hetu Client, then drag the new one to Applications and choose Replace."
		more = append(more, "Quit Hetu Client")
	}
	switch a.put(r.Ask(more...), false) {
	case 1:
		a.Copy(r.Details())
	case 2:
		a.front.Do("quit")
	}
}

func system() string {
	v, _ := command("/usr/bin/sw_vers", "-productVersion")
	return v
}
