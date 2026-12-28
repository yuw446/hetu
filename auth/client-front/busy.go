package front

import (
	"fmt"
	"strings"
)

// thing is something under way that ends with the service. It says what it is, and what to do before an update: nothing, for a file that
// is open in a program, because its saves go on with the next service.
type thing struct{ what, first string }

// underWay lists what ends with the service. What gets a new way to be busy belongs in it too.
//
// It can't know that a chain or a loop is between two answers. Copies of files that come here aren't in it: Hetu starts them again.
func underWay(now State, sys System) (all []thing) {
	add := func(is bool, what, first string) {
		if is {
			all = append(all, thing{what, first})
		}
	}
	const wait, orStop = "Update again when it’s done.", "Update again when it’s done, or stop it in this menu first."
	if now.Line > 1 {
		add(true, fmt.Sprintf("%d answers are on their way.", now.Line), "Update again when they’re done, or stop them in Hetu first.")
	} else {
		add(now.Model != "" || now.Line > 0, "An answer is on its way.", orStop)
	}
	rendering := "Blender is rendering " + name(now.Rendering) + "."
	if strings.HasSuffix(now.Rendering, " frames") { // of a scene that was added here. A File card gets one picture
		rendering += " The render ends too; the frames that are done stay."
	}
	add(now.Rendering != "", rendering, orStop)
	for _, f := range now.Files {
		add(true, name(f.Name)+" is open in "+f.In+", and its saves go back to Hetu.", "")
	}
	add(now.Live > 0, "A browser is open for Hetu.", "Close it first.")
	add(now.Drawn != "", name(now.Drawn)+" is being drawn here for another screen.", "Stop drawing in this menu first.")
	add(now.Lights != "", "Lights follow "+name(now.Lights)+".", "Stop the lights in this menu first.")
	add(now.Strip != "", "The LED strip follows "+name(now.Strip)+".", "Stop the lights in this menu first.")
	add(now.Using != "", name(now.Using)+" is being used by your AI.", "Update again when it’s done, or stop the tools in this menu first.")
	add(now.Agents > 0, "Claude Code is answering in a card’s chat.", orStop)
	add(now.Google != "", "Google is being asked for "+now.Google+".", orStop)
	add(now.Lent != "", "A picture for "+name(now.Lent)+" is being made.", "")
	add(now.Hand > 0, "A file for your AI is on its way to "+sys.Here+".", wait)
	add(now.Back > 0, "Hetu is getting a file from "+sys.Here+".", wait)
	return all
}

const mostNamed = 5 // of the things under way, or files

// Leaving is what quitting would break off, in words, or nothing.
func Leaving(now State, sys System) string {
	all := []string{}
	for _, x := range underWay(now, sys) {
		all = append(all, x.what)
	}
	return named(all)
}

// Busy is what an update would break off and what to do about it, in words, or nothing. Open files aren't in it: OpenFiles.
func Busy(now State, sys System) string {
	if now.Ask != 0 {
		return "Hetu is asking something on " + sys.Here + ". Answer that first."
	}
	for _, x := range underWay(now, sys) {
		if x.first != "" {
			return x.what + " " + x.first
		}
	}
	return ""
}

// OpenFiles is what to say before an update when files are open in programs, or nothing. The person may go on: what is saved meanwhile stays
// on this computer, and the new version sends it.
func OpenFiles(now State, sys System) string {
	all := []string{}
	for _, f := range now.Files {
		all = append(all, name(f.Name)+" is open in "+f.In+".")
	}
	if len(all) == 0 {
		return ""
	}
	return named(all) + "\n\nYou can update anyway. Saves wait on " + sys.Here + " meanwhile, and go to Hetu once the new version runs. If you’re done with a file, press “Stop Sending Its Saves” under its name in this menu."
}

func named(all []string) string {
	if len(all) > mostNamed {
		all = append(all[:mostNamed:mostNamed], fmt.Sprintf("And %d more.", len(all)-mostNamed))
	}
	return strings.Join(all, "\n")
}
