package front

import (
	"strings"
)

// What takes more than one question.

// another pairs with one more Hetu. The main one stays.
func (a *App) another(do string) bool {
	typed := a.UI.Ask("Add another Hetu", "In that Hetu, open Settings and press Add a computer. Copy the whole line it shows, with the code and the address.", "ABCD-EFGH --at https://…", "Next")
	if typed == "" {
		return false
	}
	code, at, err := codeAndAddress(typed)
	if err != nil {
		a.UI.Tell("Not added", err.Error())
		return false
	}
	if !a.UI.Sure("Let this Hetu use models on "+a.System.Here+"?", at+"\n\nIt gets only the models you tick for it in this window, and nothing else on this computer. Your main Hetu goes first.\n\nAnyone who can use AI cards there can use those models.", "Cancel", "Add") {
		return false
	}
	a.say(do, "pair", code, "--at", at)
	return true
}

func (a *App) bridge(do string) bool {
	at := a.UI.Ask("Connect a Hue Bridge", "Type the Bridge’s address on your home network. The Hue app shows it in the Bridge’s settings.\n\nThen press the round button on the Bridge, and Connect within 30 seconds."+a.System.Nearby, "192.168.1.20", "Connect")
	if at == "" {
		return false
	}
	a.run(do, func() error {
		if err := a.Service.Do("lights", "pair", at); err != nil {
			return err
		}
		if l := a.Service.Refresh(); l.Lights != nil {
			a.UI.Main(func() {
				a.UI.Tell("Connected to the Hue Bridge", "Its ID is "+l.Lights.Bridge+". Compare it with the one in the Hue app or on the Bridge. If they differ, choose Forget the Hue Bridge.\n\nNo card can use a lamp yet. Tick the lamps first.")
			})
		}
		return nil
	})
	return true
}

func (a *App) scene(do, with string) bool {
	if name, ok := strings.CutPrefix(with, "remove "); ok {
		if !a.UI.Sure("Take “"+name+"” away?", "Your AI can’t ask for renders of it any more. The file you added stays where it is.", "Cancel", "Take Away") {
			return false
		}
		a.say(do, "render", "remove", name)
		return true
	}
	file := a.UI.Pick("Choose a Blender scene", ".blend")
	if file == "" || !a.UI.Sure("Let your AI ask for renders of this scene?", file+"\n\nThe app keeps a copy of it as it is now, and you’re asked before each render. Blender opens it to look at it, which can take a few minutes.\n\nA scene can hide harmful things. Add only files you made or trust.", "Cancel", "Add") {
		return false
	}
	a.say(do, "render", "add", file)
	return true
}

func (a *App) addTools(do string) bool {
	typed := a.UI.Ask("Add an MCP server", "Type its command as its instructions give it, with the program’s full path and an exact version. In Terminal, “which uvx” shows the path.", "/opt/homebrew/bin/uvx some-server@1.2.3", "Next")
	if typed == "" {
		return false
	}
	command, err := parts(typed)
	if err != nil {
		a.UI.Tell("That didn’t work", err.Error())
		return false
	}
	if !a.UI.Sure("Run this program on "+a.System.Here+"?", strings.Join(command, "\n")+"\n\nIt runs as you, so it can read your files and use the internet, whatever its tools say. This app doesn’t hold it back. It could even change what you allow in this app, or act as this computer toward Hetu. An exact version doesn’t fix the other packages it’s made of. Add only one you trust.\n\nIt starts now, to say which tools it has. All of them are off until you tick them.", "Cancel", "Run and Add") {
		return false
	}
	a.say(do, append([]string{"tools", "add"}, command...)...)
	return true
}
