package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"unicode"
)

// Shared is a model someone switched on at this computer. ID is the name Hetu knows it by.
type Shared struct {
	ID    string `json:"id"`
	Place string `json:"place"`
	Model string `json:"model"`
	Sees  bool   `json:"sees"`
	Kind  string `json:"kind,omitempty"` // "picture" when it makes pictures; otherwise it answers in text
}

// Settings is all the client remembers: the Hetu it's paired with, its token, and what is shared. The Node client keeps the
// same file, so either can take over from the other.
type Settings struct {
	Hetu   string   `json:"hetu"`
	ID     string   `json:"id"`
	Name   string   `json:"name"`
	Token  string   `json:"token"`
	Work   bool     `json:"work,omitempty"` // it was paired with Work: work.go
	Next   string   `json:"next,omitempty"` // the token that takes its place once Hetu has it: renew.go
	Places []string `json:"places"`
	Shared []Shared `json:"shared"`

	// Only Ollama takes these two.
	Keep  bool `json:"keep,omitempty"`  // keep a model loaded for an hour after use, and not Ollama's five minutes
	Quick bool `json:"quick,omitempty"` // answer without thinking first

	Daily *int `json:"daily,omitempty"` // answers a day from the Claude plan; nil is the usual number

	Pictures *int   `json:"pictures,omitempty"` // pictures made here a day; nil is the usual number
	Brush    string `json:"brush,omitempty"`    // the file of the model that joins pictures; none is the first there is

	Browser bool `json:"browser,omitempty"` // let Browser cards open a browser here, after a question each time
	Cards   bool `json:"cards,omitempty"`   // draw heavy cards here for another screen, after a question: draw.go
	// let the AI connected to Hetu read a page there, once its owner lets it on the card: chrome_reads.go
	BrowserReads bool `json:"browserReads,omitempty"`

	Open map[string]Signed `json:"open,omitempty"` // programs that may get files from File cards, after a question for each, and who made them
	May  []string          `json:"may,omitempty"`  // what it was paired for

	Strip  *Strip  `json:"strip,omitempty"`  // an LED strip, and which cards may play on it: strip.go
	Lights *Lights `json:"lights,omitempty"` // a Hue Bridge, and what Lights cards may do with its lamps

	Tools *Tools `json:"tools,omitempty"` // MCP servers here, and which of their tools the AI connected to Hetu may use

	Google *Google `json:"google,omitempty"` // whether Google may be asked from here, with the key saved in Hetu

	Agent *Agent `json:"agent,omitempty"` // Claude Code for cards’ chats: agent.go

	Scenes []Scene `json:"scenes,omitempty"` // Blender files the AI connected to Hetu may ask to have rendered here
	// Whether pictures of renders may go to Hetu: random, and new each time it’s switched on, so it covers only what was allowed since.
	SendRenders string `json:"sendRenders,omitempty"`

	Boards bool `json:"boards,omitempty"` // keep copies here of the boards chosen in Hetu, to open them offline

	Figures bool `json:"figures,omitempty"` // tell Hetu how busy and full this computer is: figures.go

	Plans bool `json:"plans,omitempty"` // tell Hetu how much of the AI subscriptions signed in here is used: plan_use.go

	Awake *Awake `json:"awake,omitempty"` // keep this computer from going to sleep by itself: awake.go

	News []string `json:"news,omitempty"` // what the app shows a notification for: news.go

	Copies *Copies `json:"copies,omitempty"` // keep copies here of the large files in notes: keep.go

	Hand bool `json:"hand,omitempty"` // put files here for an AI that asks Hetu for them: hand.go

	Lend *Lend `json:"lend,omitempty"` // make pictures here for friends: lent.go

	Retired  []string  `json:"retired,omitempty"`  // keys that may not sign updates any more: update.go
	Retiring *Retiring `json:"retiring,omitempty"` // and those that may not once a later version runs

	read []byte // as they were when they were loaded, for save
}

func settingsDir() (string, error) {
	if d := os.Getenv("HETU_CLIENT_HOME"); d != "" {
		return d, nil
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	if runtime.GOOS == "linux" {
		return filepath.Join(base, "hetu-client"), nil
	}
	return filepath.Join(base, "Hetu client"), nil
}

func settingsFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "client.json"), err
}

func load() (Settings, error) {
	s := Settings{Places: []string{}, Shared: []Shared{}}
	file, err := settingsFile()
	if err != nil {
		return s, err
	}
	b, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return s, nil
	}
	if err == nil {
		err = json.Unmarshal(b, &s)
	}
	if err != nil {
		return s, fmt.Errorf("%s can’t be read (%w). Move it away and pair again.", file, err)
	}
	s.judge()
	s = s.onlyWork()
	s.read, err = json.Marshal(s)
	return s, err
}

var errForgotten = errors.New("This computer left Hetu meanwhile, so nothing was changed.")

// save keeps the settings, for this person alone. Of settings that were loaded it writes only the parts that were changed since: a
// command may have waited a while for a model or a Bridge, and must not bring back what was switched off in that time.
func save(s Settings) error {
	return locked(func() error {
		if s.read == nil {
			return put(s)
		}
		now, err := load()
		if err != nil {
			return err
		}
		if was := parts(s.read); string(was["token"]) != `""` && now.Token == "" {
			return errForgotten
		}
		b, err := json.Marshal(s)
		if err != nil {
			return err
		}
		was, mine, all := parts(s.read), parts(b), parts(now.read)
		for _, part := range slices.Concat(slices.Collect(maps.Keys(was)), slices.Collect(maps.Keys(mine))) {
			if bytes.Equal(was[part], mine[part]) {
				continue
			}
			if delete(all, part); mine[part] != nil {
				all[part] = mine[part]
			}
		}
		if b, err = json.Marshal(all); err != nil {
			return err
		}
		next := Settings{}
		if err := json.Unmarshal(b, &next); err != nil {
			return err
		}
		return put(next)
	})
}

// alter changes the settings as they are at this moment. f must not wait for anything.
func alter(f func(*Settings) error) error {
	return locked(func() error {
		s, err := load()
		if err != nil {
			return err
		}
		if err := f(&s); err != nil {
			return err
		}
		return put(s)
	})
}

// locked: one at a time, of all the programs and goroutines that change the settings.
func locked(f func() error) error {
	file, err := settingsFile()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		return err
	}
	unlock, err := lock(file + ".lock")
	if err != nil {
		return err
	}
	defer unlock()
	return f()
}

func parts(b []byte) map[string]json.RawMessage {
	all := map[string]json.RawMessage{}
	_ = json.Unmarshal(b, &all) // they come from Marshal
	return all
}

// put writes them. Whoever calls it has the lock.
func put(s Settings) error {
	file, err := settingsFile()
	if err != nil {
		return err
	}
	b, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	return write(file, append(b, '\n'))
}

// write writes beside the file and then moves it, so nobody reads half of one.
func write(file string, b []byte) error {
	half := fmt.Sprintf("%s.%d", file, os.Getpid())
	if err := os.WriteFile(half, b, 0o600); err != nil {
		_ = os.Remove(half)
		return err
	}
	return os.Rename(half, file)
}

// plain is text from elsewhere, safe to show in a terminal: without the characters that would move about in it, recolour it or
// hide things.
func plain(text string) string {
	return strings.Map(func(r rune) rune {
		if r != '\n' && unicode.Is(unicode.C, r) {
			return -1
		}
		return r
	}, text)
}
