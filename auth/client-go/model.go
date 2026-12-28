package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"
)

// AI models on this computer, through the program that runs them: Ollama, LM Studio, or anything else that speaks the OpenAI chat
// format at an address given here. Hetu never sends an address: it names a model that was shared, and nothing else.

type Place struct{ Name, URL string }

// Model is one that a place lists. Away: it runs on a service's servers and not on this computer.
type Model struct {
	Place, Name string
	Sees, Away  bool
	Unsure      bool // Ollama didn't say where it runs
	Makes       bool // it makes pictures, and doesn't answer in text

	studio *studio // Draw Things' server for several pictures, if that is the one that runs
}

const (
	maxPicture = 8 << 20
	maxWords   = 2_000_000
	maxLine    = 12 << 20
)

var (
	pictureURL = regexp.MustCompile(`^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$`)
	cloudName  = regexp.MustCompile(`[:-]cloud$`)
	notInID    = regexp.MustCompile(`[^A-Za-z0-9._:/-]+`)
	beforeID   = regexp.MustCompile(`^[^A-Za-z0-9]+`)
	// The programs that run models are here or at an address someone gave, so no proxy, and no following them elsewhere.
	modelWeb = &http.Client{Transport: &http.Transport{MaxIdleConnsPerHost: 4, IdleConnTimeout: 30 * time.Second}, CheckRedirect: noRedirect}
)

func noRedirect(*http.Request, []*http.Request) error { return errors.New("it was sent elsewhere") }

func placesOf(s Settings) []Place {
	all := []Place{{"Ollama", "http://127.0.0.1:11434"}, {"LM Studio", "http://127.0.0.1:1234"}, {drawThings, "http://127.0.0.1:7860"}}
	for _, u := range s.Places {
		_, name, _ := strings.Cut(u, "://")
		all = append(all, Place{name, u})
	}
	return all
}

func getJSON(ctx context.Context, to string, body, into any) error {
	ctx, stop := context.WithTimeout(ctx, 3*time.Second)
	defer stop()
	method, sent := http.MethodGet, io.Reader(nil)
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		method, sent = http.MethodPost, bytes.NewReader(b)
	}
	r, err := http.NewRequestWithContext(ctx, method, to, sent)
	if err != nil {
		return err
	}
	r.Header.Set("content-type", "application/json")
	a, err := modelWeb.Do(r)
	if err != nil {
		return err
	}
	defer a.Body.Close()
	if a.StatusCode != http.StatusOK {
		return fmt.Errorf("answered %d", a.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(a.Body, maxLine)).Decode(into)
}

// modelsAt is the models at one place that can chat, and whether anything answers there at all.
func modelsAt(ctx context.Context, place string) ([]Model, bool) {
	if place == claudePlace {
		return claudeHere(ctx)
	}
	if place == painterPlace {
		return painterHere()
	}
	var list struct{ Data []struct{ ID string } }
	if getJSON(ctx, place+"/v1/models", nil, &list) != nil {
		m, ready, up := drawThingsAt(ctx, place)
		if !ready && m.studio == nil {
			return nil, up
		}
		return []Model{m}, true
	}
	// What each can do isn't in that list. Ollama and LM Studio each say so in a way of their own; anywhere else it stays unknown.
	var tags struct {
		Models []struct {
			Name        string
			RemoteHost  string `json:"remote_host"`
			RemoteModel string `json:"remote_model"`
		}
	}
	var studio struct{ Data []struct{ ID, Type string } }
	ollama := getJSON(ctx, place+"/api/tags", nil, &tags) == nil
	if !ollama {
		_ = getJSON(ctx, place+"/api/v0/models", nil, &studio)
	}
	found := make([]*Model, len(list.Data))
	var wait sync.WaitGroup
	for i, m := range list.Data {
		wait.Go(func() {
			it := &Model{Place: place, Name: m.ID, Unsure: place == placesOf(Settings{})[0].URL}
			if ollama {
				var can struct{ Capabilities []string }
				if getJSON(ctx, place+"/api/show", map[string]string{"model": m.ID}, &can) == nil && can.Capabilities != nil {
					if !slices.Contains(can.Capabilities, "completion") {
						return
					}
					it.Sees = slices.Contains(can.Capabilities, "vision")
				}
				it.Away, it.Unsure = cloudName.MatchString(m.ID), true
				for _, t := range tags.Models {
					it.Unsure = it.Unsure && t.Name != m.ID
					it.Away = it.Away || t.Name == m.ID && (t.RemoteHost != "" || t.RemoteModel != "")
				}
			}
			for _, t := range studio.Data {
				if t.ID == m.ID && t.Type == "embeddings" {
					return
				}
				it.Sees = it.Sees || t.ID == m.ID && t.Type == "vlm"
			}
			found[i] = it
		})
	}
	wait.Wait()
	models := []Model{}
	for _, m := range found {
		if m != nil {
			models = append(models, *m)
		}
	}
	return models, true
}

// idFor is the name Hetu will know a shared model by. It stays the same for as long as the model is shared.
func idFor(model string, shared []Shared) string {
	base := beforeID.ReplaceAllString(notInID.ReplaceAllString(model, "-"), "")
	if base = base[:min(len(base), 56)]; base == "" {
		base = "model"
	}
	for i, id := 2, base; ; i++ {
		if !slices.ContainsFunc(shared, func(s Shared) bool { return s.ID == id }) {
			return id
		}
		id = fmt.Sprintf("%s-%d", base, i)
	}
}

type modelEngine struct{}

func (modelEngine) Offers(ctx context.Context, s Settings) []Offer {
	at, offers := map[string][]Model{}, []Offer{}
	for _, x := range s.Shared {
		if x.Kind != "" {
			continue
		}
		if _, asked := at[x.Place]; !asked {
			at[x.Place], _ = modelsAt(ctx, x.Place)
		}
		o := Offer{ID: x.ID, Name: x.Model, Sees: x.Sees, Plan: x.Place == claudePlace, Away: x.Place == claudePlace}
		for _, m := range at[x.Place] {
			if m.Name == x.Model {
				o.Sees, o.Away, o.On = m.Sees, m.Away, true
			}
		}
		offers = append(offers, o)
	}
	return offers
}

type part struct {
	Type     string   `json:"type"`
	Text     *string  `json:"text,omitempty"`
	ImageURL *address `json:"image_url,omitempty"`
}
type address struct {
	URL string `json:"url"`
}
type message struct {
	Role    string `json:"role"`
	Content any    `json:"content"` // a string or []part
}

// cleaned is only what a chat needs, built again piece by piece. A picture has to be in the message itself: an address would make the
// model's program fetch it.
func cleaned(request json.RawMessage) (messages []message, maxTokens int, err error) {
	bad := Trouble{"Hetu sent something this client doesn’t take. It may need updating.", true}
	var q struct {
		System   string
		Messages []struct {
			Role    string
			Content json.RawMessage
		}
		MaxTokens int
	}
	if len(request) > maxWords*4+maxPicture || json.Unmarshal(request, &q) != nil || len(q.Messages) == 0 || len(q.Messages) > 200 {
		return nil, 0, bad
	}
	if q.System != "" {
		messages = append(messages, message{"system", q.System})
	}
	for _, m := range q.Messages {
		if !slices.Contains([]string{"system", "user", "assistant"}, m.Role) {
			return nil, 0, bad
		}
		var text *string
		if json.Unmarshal(m.Content, &text) == nil && text != nil {
			messages = append(messages, message{m.Role, *text})
			continue
		}
		var got []part
		if json.Unmarshal(m.Content, &got) != nil || got == nil {
			return nil, 0, bad
		}
		parts := []part{}
		for _, p := range got {
			switch {
			case p.Type == "text" && p.Text != nil:
				parts = append(parts, part{Type: "text", Text: p.Text})
			case p.Type == "image_url" && p.ImageURL != nil && len(p.ImageURL.URL) <= maxPicture && pictureURL.MatchString(p.ImageURL.URL):
				parts = append(parts, part{Type: "image_url", ImageURL: &address{p.ImageURL.URL}})
			default:
				return nil, 0, bad
			}
		}
		messages = append(messages, message{m.Role, parts})
	}
	return messages, min(max(q.MaxTokens, 0), 100_000), nil
}

func (modelEngine) Run(ctx context.Context, s Settings, id string, request json.RawMessage, say func(string)) (done Done, err error) {
	i := slices.IndexFunc(s.Shared, func(x Shared) bool { return x.ID == id && x.Kind == "" })
	if i < 0 {
		return done, Trouble{"That model isn’t shared any more.", true}
	}
	it, name := s.Shared[i], s.Shared[i].Place
	if it.Place == claudePlace {
		return runClaude(ctx, s, it.Model, request, say)
	}
	for _, p := range placesOf(s) {
		if p.URL == it.Place {
			name = p.Name
		}
	}
	messages, maxTokens, err := cleaned(request)
	if err != nil {
		return done, err
	}
	keep, effort := "", ""
	if (s.Keep || s.Quick) && getJSON(ctx, it.Place+"/api/version", nil, &struct{}{}) == nil {
		if s.Keep {
			keep = "1h"
		}
		if s.Quick {
			effort = "none"
		}
	}
	b, err := json.Marshal(struct {
		Model    string          `json:"model"`
		Messages []message       `json:"messages"`
		Stream   bool            `json:"stream"`
		Options  map[string]bool `json:"stream_options"`
		Max      int             `json:"max_tokens,omitempty"`
		Keep     string          `json:"keep_alive,omitempty"`
		Effort   string          `json:"reasoning_effort,omitempty"`
	}{it.Model, messages, true, map[string]bool{"include_usage": true}, maxTokens, keep, effort})
	if err != nil {
		return done, err
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, it.Place+"/v1/chat/completions", bytes.NewReader(b))
	if err != nil {
		return done, err
	}
	r.Header.Set("content-type", "application/json")
	r.Header.Set("accept", "text/event-stream")
	a, err := modelWeb.Do(r)
	if refused(err) {
		return done, Trouble{name + " isn’t running on that computer. Open it there.", true}
	}
	if err != nil { // a long silence, say: it may have come after the model began
		return done, Trouble{name + " stopped answering.", false}
	}
	defer a.Body.Close()
	if a.StatusCode != http.StatusOK {
		why, _ := io.ReadAll(io.LimitReader(a.Body, 2000))
		return done, Trouble{name + " couldn’t answer: " + short(errorIn(why, a.Status)), a.StatusCode == http.StatusNotFound}
	}

	type words struct{ Content string }
	var over, some, begun bool
	take := func(line []byte) error {
		var d struct {
			Error   json.RawMessage
			Choices []struct {
				Delta, Message words
				Finish         string `json:"finish_reason"`
			}
			Usage *struct {
				In  int `json:"prompt_tokens"`
				Out int `json:"completion_tokens"`
			}
		}
		if json.Unmarshal(line, &d) != nil {
			return Trouble{name + " stopped partway.", false}
		}
		if len(d.Error) > 0 && string(d.Error) != "null" {
			return Trouble{name + " stopped partway: " + short(errorIn(line, "")), false}
		}
		if d.Usage != nil {
			done.Tokens = Tokens{d.Usage.In, d.Usage.Out}
		}
		if len(d.Choices) > 0 {
			if !begun {
				begun = true
				say("") // it's loaded and at work, if only in thought
			}
			c := d.Choices[0]
			if text := c.Delta.Content + c.Message.Content; text != "" {
				some = true
				say(text)
			}
			over, done.Cut = over || c.Finish != "", done.Cut || c.Finish == "length"
		}
		return nil
	}
	if !strings.Contains(a.Header.Get("content-type"), "event-stream") { // it doesn't stream
		all, err := io.ReadAll(io.LimitReader(a.Body, maxLine))
		if err != nil {
			return done, Trouble{name + " stopped partway.", false}
		}
		if err := take(all); err != nil {
			return done, err
		}
	} else {
		lines := bufio.NewScanner(a.Body)
		lines.Buffer(nil, maxLine)
		for lines.Scan() {
			d, ok := bytes.CutPrefix(lines.Bytes(), []byte("data:"))
			if d = bytes.TrimSpace(d); !ok || len(d) == 0 {
				continue
			}
			if string(d) == "[DONE]" {
				over = true
			} else if err := take(d); err != nil {
				return done, err
			}
		}
		if !over {
			return done, Trouble{name + " stopped partway.", false}
		}
	}
	if !some && done.Cut {
		return done, Trouble{"The model used up its room thinking, before it answered. Ask for something shorter.", false}
	}
	if !some {
		return done, Trouble{"The model answered with nothing.", false}
	}
	return done, nil
}

// refused: nothing listens there. Windows has a number of its own for it.
func refused(err error) bool {
	return errors.Is(err, syscall.ECONNREFUSED) || errors.Is(err, syscall.Errno(10061))
}

// errorIn finds the words in { error: "…" } or { error: { message: "…" } }.
func errorIn(body []byte, otherwise string) string {
	var flat struct{ Error string }
	var deep struct{ Error struct{ Message string } }
	if json.Unmarshal(body, &flat) == nil && flat.Error != "" {
		return flat.Error
	}
	if json.Unmarshal(body, &deep) == nil && deep.Error.Message != "" {
		return deep.Error.Message
	}
	return "error " + otherwise
}

func short(text string) string {
	r := []rune(text)
	return string(r[:min(len(r), 200)])
}

func thisComputer(u *url.URL) bool {
	return slices.Contains([]string{"127.0.0.1", "localhost", "::1"}, u.Hostname())
}
