package main

import (
	"context"
	"encoding/json"
)

// An Engine is one kind of thing this client can do.
type Engine interface {
	// Offers is what is switched on here, and whether it can be used right now.
	Offers(ctx context.Context, s Settings) []Offer
	// Run does one job. say sends a piece of the answer. The request comes from Hetu, so an engine takes from it only what it
	// knows, and never runs, opens or fetches anything it names. An error that isn't a Trouble stays on this computer.
	Run(ctx context.Context, s Settings, id string, request json.RawMessage, say func(text string)) (Done, error)
}

type Offer struct {
	Engine string `json:"engine"`
	ID     string `json:"id"`
	Name   string `json:"name"`
	Sees   bool   `json:"sees"`
	Joins  int    `json:"joins,omitempty"` // it can start from that many pictures at once
	Boxes  bool   `json:"boxes,omitempty"` // it can be told where in the picture things go
	On     bool   `json:"on"`
	Needs  string `json:"needs,omitempty"` // why a program for pictures isn't ready, as one of the words in CONTRACT.md
	Away   bool   `json:"away,omitempty"`  // what it's asked leaves this computer
	Plan   bool   `json:"plan,omitempty"`  // and counts against the person's own Claude plan

	// Of a tool alone: what its server says it does, whether each use asks someone here, and what it takes.
	About  string         `json:"about,omitempty"`
	Asks   bool           `json:"asks"` // always sent: without it, Hetu supposes that it asks
	Fields []OfferedField `json:"fields,omitempty"`

	Blocks int `json:"blocks,omitempty"` // of an LED strip alone

	Day *Day `json:"day,omitempty"` // of Claude Code in cards’ chats alone

	Alone bool `json:"alone,omitempty"` // of Claude Code alone: this app says at this computer that routines may start it with nobody pressing

	// Of pictures for friends alone: which switching on it is, and how many were made for them today, of how many.
	Term string `json:"term,omitempty"`
	Used int    `json:"used,omitempty"`
	Most int    `json:"most,omitempty"`

	Reads bool `json:"reads,omitempty"` // of a browser alone: agents may read a page there that their owner lets them

	Key string `json:"key,omitempty"` // the public half of this computer's lock, for Google alone
}

type Tokens struct {
	In  int `json:"in"`
	Out int `json:"out"`
}

// Done is how an answer ended. Cut: the model ran out of room.
type Done struct {
	Tokens Tokens
	Cut    bool
}

// Trouble is a failure in words for the card. Offline: nothing was asked, so it doesn't count as a run.
type Trouble struct {
	Text    string
	Offline bool
}

func (t Trouble) Error() string { return t.Text }

// engines is everything this client can do. The list is fixed here: Hetu can ask only for these, and only for what was shared.
var engines = map[string]Engine{"model": modelEngine{}, "picture": pictureEngine{}}
