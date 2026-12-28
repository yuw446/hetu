package front

// Keeping the computer awake for Hetu: its row in General, and the question that offers it once.

// Awake is whether that's on, and whether someone here chose already. nil in List: it can't be done on this system.
type Awake struct{ On, Asked bool }

func awake(l List, sys System) []Row {
	if l.Awake == nil {
		return nil
	}
	r := tick("Keep "+sys.Here+" awake", "awake", l.Awake.On)
	r.Note = "While it’s plugged in. A closed lid still puts it to sleep"
	return []Row{r}
}

// works: whether Hetu may have something done here, which a computer that sleeps can't do.
func works(l List) bool {
	if l.Browser || l.Cards || l.Google != nil && l.Google.On || l.Render != nil && len(l.Render.Scenes) > 0 || l.Hands != nil && l.Hands.On {
		return true
	}
	for _, m := range l.Models {
		if m.Shared {
			return true
		}
	}
	if l.Agent != nil {
		for _, m := range l.Agent.Models {
			if m.On {
				return true
			}
		}
	}
	for _, o := range l.Others {
		for _, m := range o.Models {
			if o.On && !o.Gone && m.On {
				return true
			}
		}
	}
	return false
}

// offerAwake asks once, when whoever sits here has just let Hetu use this computer, or opened Settings where it already may. Either answer is
// kept, so it doesn't come again. It never comes by itself.
func (a *App) offerAwake() {
	_, l, _ := a.Service.Look()
	if !l.Paired || l.Awake == nil || l.Awake.Asked || a.offered || !works(l) || a.UI.Busy() {
		return
	}
	a.offered = true // also when the answer can't be kept
	here := a.System.Here
	answer := "off"
	if a.UI.Sure("Keep "+here+" awake for Hetu?", "Your boards can’t use it while it sleeps. Hetu Client can keep it awake while it’s plugged in, until you pause or quit.\n\nThe screen can still turn off, and a closed lid still puts it to sleep. You can change this in Settings, under General.", "Not Now", "Keep Awake") {
		answer = "on"
	}
	a.say("awake "+answer, "awake", answer)
}
