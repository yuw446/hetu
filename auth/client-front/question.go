package front

import (
	"fmt"
	"strings"
)

// Ask is a question in a window of its own. No is always one of the answers: the first one, with the keyboard.
type Ask struct {
	From  string `json:"from"` // whose question it is: Hetu's, or the app's own
	Here  string `json:"here"`
	Title string `json:"title"`
	Why   string `json:"why,omitempty"`   // who asks, and when to say no
	Facts []Fact `json:"facts,omitempty"` // what happens then
	No    string `json:"no"`
	Yes   []Yes  `json:"yes"`
	Brief bool   `json:"-"` // it closes by itself after a while, as a no
	Link  string `json:"-"` // what the fact with a link opens. The page doesn't get the address: it can only say that the link was pressed
}

type Fact struct {
	Name string `json:"name"`
	Is   string `json:"is"`
	Link string `json:"link,omitempty"` // the words of a link beside it
	// The words come from a card, an AI, a file or a tool. They stand in a box, so that they can't pass for Hetu's own.
	Theirs bool `json:"theirs,omitempty"`
}

// Yes says what it does, so that nobody takes it for a no.
type Yes struct {
	Title string `json:"title"`
	Icon  string `json:"icon,omitempty"`
}

// Plain is the question in one text, where there is no page to show it.
func (q Ask) Plain() string {
	all := []string{}
	if q.Why != "" {
		all = append(all, q.Why)
	}
	facts := []string{}
	for _, f := range q.Facts {
		between := " "
		if strings.Contains(f.Is, "\n") {
			between = "\n"
		}
		facts = append(facts, f.Name+":"+between+f.Is)
	}
	if len(facts) > 0 {
		all = append(all, strings.Join(facts, "\n"))
	}
	return strings.Join(all, "\n\n")
}

// Buttons are the answers in order, no first.
func (q Ask) Buttons() []string {
	all := []string{q.No}
	for _, y := range q.Yes {
		all = append(all, y.Title)
	}
	return all
}

// Own is a question of the app itself, about something pressed here.
func Own(title, words, no, yes string) Ask {
	return Ask{From: "Hetu Client", Title: title, Why: words, No: no, Yes: []Yes{{Title: yes}}}
}

// Begun follows a yes to a render, so that one pressed by mistake can be stopped where it was pressed.
func Begun() Ask {
	return Ask{From: "Hetu Client", Title: "The render has begun", Why: "You can stop it here now, or later in this app’s menu.", No: "Close", Yes: []Yes{{"Stop the Render", "stop"}}, Brief: true}
}

// Question is what the service asks, in words.
func Question(now State, sys System) Ask {
	q := Ask{From: "Hetu asks you", Here: "on " + sys.Here, No: "No"}
	fact := func(name, is string) { q.Facts = append(q.Facts, Fact{Name: name, Is: is}) }
	theirs := func(name, is string) { q.Facts = append(q.Facts, Fact{Name: name, Is: is, Theirs: true}) }
	by := func() { // who asks, as Hetu calls it, and the card itself to look at
		if now.By == "" {
			return
		}
		theirs("Asked by", name(now.By))
		if q.Link = now.Link; q.Link != "" {
			q.Facts[len(q.Facts)-1].Link = "Open the Card"
		}
	}
	if x := now.Scene; x != nil {
		by()
		theirs("Scene", name(x.Name))
		n := x.Last - x.First + 1
		q.Title, q.Why = "Render this scene with Blender?", "Your AI asks for it. Say no if you didn’t ask for something like it."
		if n == 1 {
			fact("Picture", fmt.Sprintf("One, frame %d", x.First))
		} else {
			fact("Pictures", fmt.Sprintf("%d, frames %d to %d", n, x.First, x.Last))
		}
		fact("Size", fmt.Sprintf("%d × %d", x.Wide, x.High))
		fact("Time", fmt.Sprintf("%d %s at most. You can stop it in this app’s menu", x.Hours, many(x.Hours, "hour")))
		fact("Meanwhile", "The graphics card is busy")
		if x.Sends {
			fact("After that", "Its pictures may go to your Hetu")
		} else {
			fact("After that", "The pictures stay on "+sys.Here)
		}
		q.Yes = []Yes{{fmt.Sprintf("Render %d %s", n, many(n, "Picture")), "play"}}
		return q
	}
	if now.Tool != "" {
		q.Title, q.Why = "Let your AI use this tool?", "Say no if you didn’t ask your AI for something like it."
		by()
		theirs("Tool", name(now.Tool)+", of "+name(now.From))
		if len(now.Given) > 0 {
			theirs("Put in", strings.Join(now.Given, "\n"))
		} else {
			fact("Put in", "Nothing")
		}
		fact("After that", "What it answers goes to that AI")
		q.Yes = []Yes{{"Allow Once", "check"}}
		return q
	}
	if now.Card != "" {
		q.Title, q.Why = "Let this card change your lights?", "Say no if you didn’t just press its button."
		now.By = now.Card
		by()
		theirs("Lamps", clean(now.Lamps))
		fact("Meanwhile", "It never switches one on")
		fact("After that", "It can go on without asking, until you take it off the list in this app’s Settings")
		q.Yes = []Yes{{"Allow This Card", "bulb"}}
		return q
	}
	if now.Still {
		q.Title, q.Why = "Render a picture of this file with "+name(now.In)+"?", "A File card asks for it. Say no if you didn’t just press Render there."
		by()
		theirs("File", name(now.File)+", "+now.Size)
		fact("Time", "10 minutes at most. "+capital(sys.Here)+" may get warm and slow meanwhile")
		fact("After that", "The one picture goes to Hetu")
		fact("Take care", "Only render files you made yourself")
		q.Yes = []Yes{{"Render One Picture", "play"}}
		return q
	}
	if now.Draws {
		q.Title, q.Why = "Draw this card here for another screen?", "You chose it in the card’s menu there. Say no if that wasn’t you."
		by()
		fact("What happens", "The card runs here in a sealed browser, and its picture goes straight to that screen")
		fact("Meanwhile", "The graphics card is busy. You can stop it in this app’s menu")
		fact("Until midnight", "That screen can have any of your cards drawn here without asking")
		q.Yes = []Yes{{"Draw Once", "window"}, {"Allow Until Midnight", "history"}}
		return q
	}
	if now.File == "" {
		q.Title, q.Why = "Open a browser for Hetu?", "A Browser card asks for it. Say no if that wasn’t you."
		by()
		fact("What you type", "It passes through your Hetu server. Don’t use it for your bank")
		fact("Until midnight", "Hetu can open any public page here without asking, unless you close it in this app’s menu")
		q.Yes = []Yes{{"Open Once", "window"}, {"Allow Until Midnight", "history"}}
		return q
	}
	q.Title, q.Why = "Open this file in "+name(now.In)+"?", "A File card asks for it. Say no if that wasn’t you."
	by()
	theirs("File", name(now.File)+", "+now.Size)
	if !strings.HasSuffix(now.File, ".stl") {
		fact("After that", "Saves go back to Hetu")
	}
	if strings.HasSuffix(now.File, ".blend") {
		fact("Take care", "Don’t allow scripts or render unless you trust this file")
	}
	q.Yes = []Yes{{"Open the File", "folder"}}
	return q
}
