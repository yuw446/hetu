package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// The client's end of MCP, for a server that someone added at this computer (tools.go). It starts the program, reads which tools it has and
// uses one, over the program's input and output. Two generations of the protocol are about: since July 2026 every request says its version
// by itself, and before that a session began with "initialize". A server is told that this client can do nothing for it, and what it asks for
// all the same is refused.

const (
	mcpVersion  = "2026-07-28"
	maxTools    = 200     // of one server
	maxFields   = 12      // of one tool
	maxToolLine = 4 << 20 // one message from a server
	maxAnswer   = 40_000  // characters of an answer that go to Hetu
	maxArgs     = 1000    // characters of all values together: the question at this computer shows every one of them
	maxChoices  = 30
)

// Variables for the tests alone.
var (
	probeFor = 10 * time.Second // for an answer to the first message, before the server counts as one of the older generation
	listFor  = 60 * time.Second // to start and say what it has. The first time, npx or uvx fetches the program
	callFor  = 60 * time.Second
	closeFor = 2 * time.Second // to end by itself
)

var olderVersions = []string{"2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"}

type mcpServer struct {
	c     *exec.Cmd
	in    io.WriteCloser
	lines chan []byte
	stop  context.CancelFunc
	dir   string
	n     int
	older bool
}

type mcpError struct {
	Code    int
	Message string
	Data    json.RawMessage
}

func (e *mcpError) Error() string { return fmt.Sprintf("the server said %d: %s", e.Code, e.Message) }

var errServerGone = errors.New("the server ended")

// startServer runs the program in an empty folder of its own, without this client's surroundings. It can still do whatever this person can.
func startServer(ctx context.Context, command []string) (*mcpServer, error) {
	if holdsLent(command) {
		return nil, Trouble{"That server was given a folder with friends’ pictures in it, so it isn’t started. Give it a smaller folder.", true}
	}
	dir, err := os.MkdirTemp("", "hetu-")
	if err != nil {
		return nil, err
	}
	ctx, stop := context.WithCancel(ctx)
	m := &mcpServer{stop: stop, dir: dir, lines: make(chan []byte)}
	m.c = exec.CommandContext(ctx, command[0], command[1:]...)
	m.c.Dir, m.c.Env = dir, bareEnv(command[0])
	alone(m.c)
	m.c.WaitDelay = closeFor
	fail := func(err error) (*mcpServer, error) {
		stop()
		_ = os.RemoveAll(dir)
		return nil, err
	}
	if m.in, err = m.c.StdinPipe(); err != nil {
		return fail(err)
	}
	out, err := m.c.StdoutPipe()
	if err != nil {
		return fail(err)
	}
	if err := m.c.Start(); err != nil {
		return fail(err)
	}
	go func() {
		defer close(m.lines)
		read := bufio.NewScanner(out)
		read.Buffer(nil, maxToolLine)
		for read.Scan() {
			select {
			case m.lines <- bytes.Clone(read.Bytes()):
			case <-ctx.Done():
				return
			}
		}
	}()
	return m, nil
}

// close ends the program, and whatever it started. It isn't waited for (Wait) before that, so its number still belongs to it.
func (m *mcpServer) close() {
	_ = m.in.Close()
	over := time.After(closeFor)
	for open := true; open; {
		select {
		case _, open = <-m.lines:
		case <-over:
			open = false
		}
	}
	_ = m.c.Cancel()
	m.stop()
	_ = m.c.Wait()
	_ = os.RemoveAll(m.dir)
}

func (m *mcpServer) send(what map[string]any) error {
	what["jsonrpc"] = "2.0"
	b, err := json.Marshal(what)
	if err != nil {
		return err
	}
	_, err = m.in.Write(append(b, '\n'))
	return err
}

func (m *mcpServer) ask(method string, params map[string]any) (id string, err error) {
	if !m.older {
		params["_meta"] = map[string]any{
			"io.modelcontextprotocol/protocolVersion":    mcpVersion,
			"io.modelcontextprotocol/clientInfo":         map[string]any{"name": "hetu-client", "version": strings.TrimSpace(version)},
			"io.modelcontextprotocol/clientCapabilities": map[string]any{},
		}
	}
	m.n++
	return strconv.Itoa(m.n), m.send(map[string]any{"id": m.n, "method": method, "params": params})
}

// answer waits for the answer to one of these requests, and says which.
func (m *mcpServer) answer(ctx context.Context, ids ...string) (id string, result json.RawMessage, err error) {
	for {
		var line []byte
		var ok bool
		select {
		case <-ctx.Done():
			return "", nil, context.Cause(ctx)
		case line, ok = <-m.lines:
			if !ok {
				if ctx.Err() != nil {
					return "", nil, context.Cause(ctx)
				}
				return "", nil, errServerGone
			}
		}
		var d struct {
			ID     json.RawMessage
			Method string
			Result json.RawMessage
			Error  *mcpError
		}
		if json.Unmarshal(line, &d) != nil {
			continue // some write other things there too
		}
		if d.Method != "" {
			if len(d.ID) > 0 && m.older { // it wants something: a model's answer, words from the person, a list of folders
				no := map[string]any{"id": d.ID, "error": map[string]any{"code": -32601, "message": "This client doesn’t do that."}}
				if d.Method == "ping" {
					no = map[string]any{"id": d.ID, "result": map[string]any{}}
				}
				if err := m.send(no); err != nil {
					return "", nil, err
				}
			}
			continue
		}
		if !slices.Contains(ids, string(d.ID)) {
			continue
		}
		if d.Error != nil {
			return string(d.ID), nil, d.Error
		}
		return string(d.ID), d.Result, nil
	}
}

func (m *mcpServer) call(ctx context.Context, method string, params map[string]any) (json.RawMessage, error) {
	id, err := m.ask(method, params)
	if err != nil {
		return nil, err
	}
	_, result, err := m.answer(ctx, id)
	return result, err
}

// openServer starts one and finds out which generation it is. older: it was one of those before, so it isn't asked again.
func openServer(ctx context.Context, command []string, older bool) (*mcpServer, error) {
	m, err := startServer(ctx, command)
	if err != nil {
		return nil, err
	}
	if !older {
		var is bool
		is, err = m.modern(ctx)
		if err == nil && is {
			return m, nil
		}
		if errors.Is(err, errServerGone) { // some of the older ones end when the first message isn't the one they know
			m.close()
			if m, err = startServer(ctx, command); err != nil {
				return nil, err
			}
		}
		if err != nil {
			m.close()
			return nil, err
		}
		if !m.older { // it wasn't greeted yet
			err = m.greet(ctx)
		}
	} else {
		err = m.greet(ctx)
	}
	if err != nil {
		m.close()
		return nil, err
	}
	return m, nil
}

// modern asks what the server speaks. A slow one is greeted in the older way too, and whichever it answers counts.
func (m *mcpServer) modern(ctx context.Context) (bool, error) {
	first, err := m.ask("server/discover", map[string]any{})
	if err != nil {
		return false, errServerGone
	}
	wait, stop := context.WithTimeout(ctx, probeFor)
	_, result, err := m.answer(wait, first)
	slow := err != nil && ctx.Err() == nil && wait.Err() != nil
	stop()
	if slow {
		m.older = true
		return m.either(ctx, first)
	}
	return m.speaks(result, err)
}

func (m *mcpServer) either(ctx context.Context, first string) (bool, error) {
	second, err := m.ask("initialize", greeting())
	if err != nil {
		return false, errServerGone
	}
	id, result, err := m.answer(ctx, first, second)
	if id == first { // what it says to the second one comes too, and is passed over if it's a new one
		is, err := m.speaks(result, err)
		if is || err != nil {
			m.older = !is
			return is, err
		}
		_, result, err = m.answer(ctx, second)
		if err != nil {
			return false, err
		}
		return false, m.greeted(result)
	}
	if err != nil {
		return false, err
	}
	return false, m.greeted(result)
}

// speaks reads the answer to the first question. false: it's one of the older ones.
func (m *mcpServer) speaks(result json.RawMessage, err error) (bool, error) {
	var no *mcpError
	var said struct{ SupportedVersions, Supported []string }
	switch {
	case errors.As(err, &no) && no.Code == -32022:
		_ = json.Unmarshal(no.Data, &said)
		said.SupportedVersions = said.Supported
	case errors.As(err, &no):
		return false, nil
	case err != nil:
		return false, err
	case json.Unmarshal(result, &said) != nil:
		return false, nil
	}
	if slices.Contains(said.SupportedVersions, mcpVersion) {
		return true, nil
	}
	if slices.ContainsFunc(said.SupportedVersions, func(v string) bool { return slices.Contains(olderVersions, v) }) {
		return false, nil
	}
	return false, Trouble{"That server speaks a version of MCP that this Hetu client doesn’t know.", true}
}

func greeting() map[string]any {
	return map[string]any{"protocolVersion": olderVersions[0], "capabilities": map[string]any{}, "clientInfo": map[string]any{"name": "hetu-client", "version": strings.TrimSpace(version)}}
}

func (m *mcpServer) greet(ctx context.Context) error {
	m.older = true
	result, err := m.call(ctx, "initialize", greeting())
	if err != nil {
		return err
	}
	return m.greeted(result)
}

func (m *mcpServer) greeted(result json.RawMessage) error {
	var is struct{ ProtocolVersion string }
	if json.Unmarshal(result, &is) != nil || !slices.Contains(olderVersions, is.ProtocolVersion) {
		return Trouble{"That server speaks a version of MCP that this Hetu client doesn’t know.", true}
	}
	return m.send(map[string]any{"method": "notifications/initialized"})
}

// ---------- its tools ----------

// Field is one thing a tool takes. Kind is number, whole, yes, choice or text, and empty for what this client can't check.
type Field struct {
	Name    string          `json:"name"`
	Kind    string          `json:"kind,omitempty"`
	About   string          `json:"about,omitempty"`
	Need    bool            `json:"need,omitempty"`
	Choices []string        `json:"choices,omitempty"`
	Min     *float64        `json:"min,omitempty"`
	Max     *float64        `json:"max,omitempty"`
	Most    int             `json:"most,omitempty"`  // characters of a text
	Reach   bool            `json:"reach,omitempty"` // a text that seems to name code, a file or an address
	Fixed   json.RawMessage `json:"fixed,omitempty"` // set at this computer. Hetu never hears of it
}

// asked: whether Hetu may fill it in. What it may not is left out of a use, or has a fixed value.
func (f Field) asked() bool { return f.Kind != "" && !f.Reach && f.Fixed == nil }

// found is a tool as the server describes it now.
type found struct {
	Name, Title, About string
	Looks              bool // it says that it only looks. That's a claim
	Fields             []Field
	Why                string // why it can't be used at all
	Sum                string // changes when anything about it does
	Ask                string // why it asks each time, by what it says of itself: see asksFor
}

func (m *mcpServer) tools(ctx context.Context, command []string) ([]found, error) {
	all, cursor := []found{}, ""
	for range 20 {
		params := map[string]any{}
		if cursor != "" {
			params["cursor"] = cursor
		}
		b, err := m.call(ctx, "tools/list", params)
		if err != nil {
			return nil, err
		}
		var page struct {
			Tools      []json.RawMessage
			NextCursor string
		}
		if err := json.Unmarshal(b, &page); err != nil {
			return nil, err
		}
		for _, t := range page.Tools {
			f, err := readTool(command, t)
			if err != nil {
				return nil, err
			}
			if slices.ContainsFunc(all, func(x found) bool { return x.Name == f.Name }) {
				return nil, Trouble{"That server has two tools of the same name, so it can’t be used.", true}
			}
			if all = append(all, f); len(all) > maxTools {
				return nil, Trouble{fmt.Sprintf("That server has more than %d tools.", maxTools), true}
			}
		}
		if cursor = page.NextCursor; cursor == "" {
			return all, nil
		}
	}
	return nil, Trouble{"That server’s list of tools doesn’t end.", true}
}

func readTool(command []string, raw json.RawMessage) (found, error) {
	var t struct {
		Name, Title, Description string
		InputSchema              json.RawMessage
		Annotations              struct {
			Title        string
			ReadOnlyHint bool
		}
	}
	if err := json.Unmarshal(raw, &t); err != nil || t.Name == "" || len(t.Name) > 200 {
		return found{}, Trouble{"That server describes a tool in a way this client can’t read.", true}
	}
	f := found{Name: t.Name, Title: oneLine(cmpOr(t.Title, t.Annotations.Title, t.Name), 80), About: strings.TrimSpace(plain(cut(t.Description, 800))), Looks: t.Annotations.ReadOnlyHint,
		Ask: asksFor(t.Name, t.Title, t.Annotations.Title, t.Description)} // all of it, before it was cut
	// All of it counts, also what isn't understood here. Pictures and notes for other programs may change by themselves.
	whole := map[string]any{}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	if err := d.Decode(&whole); err != nil {
		return found{}, err
	}
	delete(whole, "_meta")
	delete(whole, "icons")
	b, err := json.Marshal([]any{command, whole})
	if err != nil {
		return found{}, err
	}
	sum := sha256.Sum256(b)
	f.Sum = hex.EncodeToString(sum[:])
	f.Fields, f.Why = readFields(t.InputSchema)
	return f, nil
}

// These say nothing about what may be put in. Any other word next to the fields does, in a way that isn't checked here.
var harmless = []string{"type", "properties", "required", "additionalProperties", "title", "description", "$schema", "$id", "$defs", "definitions"}

func readFields(raw json.RawMessage) ([]Field, string) {
	const odd = "This client can’t check what it takes"
	top := map[string]json.RawMessage{}
	if json.Unmarshal(raw, &top) != nil {
		return nil, odd
	}
	for word := range top {
		if !slices.Contains(harmless, word) {
			return nil, odd
		}
	}
	kind, props, need := "", map[string]json.RawMessage{}, []string{}
	if json.Unmarshal(top["type"], &kind) != nil || kind != "object" {
		return nil, odd
	}
	for word, into := range map[string]any{"properties": &props, "required": &need} {
		if top[word] != nil && json.Unmarshal(top[word], into) != nil {
			return nil, odd
		}
	}
	fields := []Field{}
	for name, p := range props {
		f := readField(name, p)
		f.Need = slices.Contains(need, name)
		fields = append(fields, f)
	}
	for _, n := range need {
		if props[n] == nil {
			return nil, odd
		}
	}
	slices.SortFunc(fields, func(a, b Field) int { return strings.Compare(a.Name, b.Name) })
	if len(fields) > maxFields {
		return nil, fmt.Sprintf("It takes more than %d things", maxFields)
	}
	return fields, ""
}

func readField(name string, raw json.RawMessage) Field {
	f := Field{Name: name}
	var p struct {
		Type                       string
		Description, Title, Format string
		Enum                       []string
		AnyOf                      []json.RawMessage
		Minimum, Maximum           *float64
		MaxLength                  *int
	}
	words := map[string]json.RawMessage{}
	if utf8.RuneCountInString(name) > 60 || name != oneLine(name, 60) || json.Unmarshal(raw, &words) != nil {
		f.Name = cut(name, 60)
		return f
	}
	if either := words["anyOf"]; either != nil { // "this or nothing" is how Python's servers write a field that may be left out
		var two []json.RawMessage
		if json.Unmarshal(either, &two) != nil || len(two) != 2 {
			return f
		}
		for i, x := range two {
			var t struct{ Type string }
			if json.Unmarshal(x, &t) == nil && t.Type == "null" {
				in := readField(name, two[1-i])
				var about struct{ Title, Description, Format string }
				_ = json.Unmarshal(raw, &about)
				if about.Description != "" {
					in.About = oneLine(about.Description, 200)
				}
				in.Reach = in.Kind == "text" && reaches(name, about.Title+" "+about.Description, about.Format) || in.Reach
				return in
			}
		}
		return f
	}
	for _, w := range []string{"$ref", "oneOf", "allOf", "not", "if", "const"} {
		if words[w] != nil {
			return f
		}
	}
	if json.Unmarshal(raw, &p) != nil {
		return f
	}
	f.About, f.Min, f.Max = oneLine(cmpOr(p.Description, p.Title), 200), p.Minimum, p.Maximum
	switch p.Type {
	case "number":
		f.Kind = "number"
	case "integer":
		f.Kind = "whole"
	case "boolean":
		f.Kind = "yes"
	case "string":
		if words["enum"] != nil {
			if len(p.Enum) == 0 || len(p.Enum) > maxChoices || slices.ContainsFunc(p.Enum, func(c string) bool { return c == "" || c != oneLine(c, 60) }) {
				return f
			}
			f.Kind, f.Choices = "choice", p.Enum
			return f
		}
		f.Kind, f.Most = "text", maxArgs
		if p.MaxLength != nil && *p.MaxLength >= 0 {
			f.Most = min(maxArgs, *p.MaxLength)
		}
		f.Reach = reaches(name, p.Title+" "+p.Description, p.Format)
	}
	return f
}

// Words for what could make a tool that looks into one that does more, or that looks anywhere.
var (
	reachNames = []string{"code", "script", "python", "javascript", "js", "command", "cmd", "commands", "scripts", "shell", "bash", "exec", "execute", "eval", "expression", "expr", "sql", "query", "queries", "program", "programs", "macro", "macros", "statement",
		"path", "paths", "file", "files", "filename", "filepath", "filenames", "filepaths", "dir", "dirs", "directory", "directories", "folder", "folders", "cwd", "glob", "url", "urls", "uri", "uris", "link", "links", "href", "address", "addresses", "host", "hosts", "hostname", "endpoint", "domain", "port", "server", "ip"}
	codeWords    = []string{"code", "python", "javascript", "script", "scripts", "sql", "shell", "bash", "command", "commands", "eval", "evaluate", "evaluates", "execute", "executes", "expression", "expressions", "statement", "statements"}
	reachWords   = append([]string{"path", "paths", "filepath", "filepaths", "file", "files", "filename", "filenames", "directory", "directories", "folder", "folders", "url", "urls", "uri", "uris", "http", "https", "hostname", "address", "addresses"}, codeWords...)
	reachFormats = []string{"uri", "uri-reference", "uri-template", "iri", "iri-reference", "hostname", "idn-hostname", "ipv4", "ipv6", "regex", "json-pointer"}
	screenWords  = []string{"screenshot", "screenshots", "screen", "screencap", "snapshot", "snapshots", "desktop", "display", "displays", "viewport", "viewports", "monitor", "monitors", "capture", "camera", "webcam", "photo", "clipboard", "pasteboard", "window", "windows", "record", "recording", "microphone"}
	wordParts    = regexp.MustCompile(`[A-Z]+[a-z0-9]*|[a-z]+[0-9]*|[0-9]+`)
)

func wordsOf(text string) (all []string) {
	for _, w := range wordParts.FindAllString(text, -1) {
		all = append(all, strings.ToLower(w))
	}
	return all
}

func reaches(name, about, format string) bool {
	in := func(list []string) func(string) bool { return func(w string) bool { return slices.Contains(list, w) } }
	low := strings.ToLower(name)
	return slices.Contains(reachFormats, format) || slices.ContainsFunc(wordsOf(name), in(reachNames)) || slices.ContainsFunc(wordsOf(about), in(reachWords)) ||
		slices.ContainsFunc([]string{"code", "script", "path", "file", "url", "uri", "command", "directory", "folder"}, func(w string) bool { return strings.HasPrefix(low, w) || strings.HasSuffix(low, w) })
}

// Why a tool asks each time, whatever someone chose. The words are for the menu.
const (
	asksScreen = "It May Show Your Screen"
	asksCode   = "It May Run Code"
	asksText   = "Your AI Can Put In Any Text"
)

// asksFor reads it from what a tool says of itself: that it may show whatever is on the screen or in the room, or run code.
func asksFor(texts ...string) string {
	words := wordsOf(strings.Join(texts, " "))
	for _, x := range []struct {
		why  string
		list []string
	}{{asksCode, codeWords}, {asksScreen, screenWords}} {
		if slices.ContainsFunc(words, func(w string) bool { return slices.Contains(x.list, w) }) {
			return x.why
		}
	}
	return ""
}

// fill makes what the tool gets, from what Hetu gave and what was fixed here. lines is all that Hetu gave, for the question.
func fill(fields []Field, given json.RawMessage) (args map[string]any, lines []string, err error) {
	bad := func(format string, a ...any) error { return Trouble{fmt.Sprintf(format, a...), true} }
	got := map[string]json.RawMessage{}
	if len(given) > 0 && (json.Unmarshal(given, &got) != nil || got == nil) {
		return nil, nil, bad("The Hetu client didn’t understand that.")
	}
	args = map[string]any{}
	size := 0
	for _, f := range fields {
		if f.Fixed != nil {
			args[f.Name] = f.Fixed
			continue
		}
		v, ok := got[f.Name]
		if !ok || !f.asked() {
			if f.Need {
				return nil, nil, bad("It needs “%s”.", f.Name)
			}
			continue
		}
		delete(got, f.Name)
		x, err := f.check(v)
		if err != nil {
			return nil, nil, err
		}
		args[f.Name] = x
		shown := visible(fmt.Sprint(x))
		size += utf8.RuneCountInString(shown)
		lines = append(lines, visible(f.Name)+": "+shown)
	}
	for name := range got {
		return nil, nil, bad("It doesn’t take “%s”.", oneLine(name, 40))
	}
	if size > maxArgs {
		return nil, nil, bad("That’s more than %d characters in all, which nobody could check at that computer.", maxArgs)
	}
	return args, lines, nil
}

func (f Field) check(raw json.RawMessage) (any, error) {
	bad := func(what string) (any, error) {
		return nil, Trouble{fmt.Sprintf("“%s” has to be %s.", f.Name, what), true}
	}
	var v any
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	if d.Decode(&v) != nil {
		return bad("something else")
	}
	switch f.Kind {
	case "yes":
		if b, ok := v.(bool); ok {
			return b, nil
		}
		return bad("true or false")
	case "number", "whole":
		n, ok := v.(json.Number)
		if !ok {
			return bad("a number")
		}
		x, err := n.Float64()
		if err != nil || f.Min != nil && x < *f.Min || f.Max != nil && x > *f.Max {
			return bad("a number within its limits")
		}
		if f.Kind == "whole" {
			if x != math.Trunc(x) || math.Abs(x) > 1<<53 {
				return bad("a whole number")
			}
			return int64(x), nil
		}
		return x, nil
	case "choice":
		if s, ok := v.(string); ok && slices.Contains(f.Choices, s) {
			return s, nil
		}
		return bad("one of: " + strings.Join(f.Choices, ", "))
	case "text":
		s, ok := v.(string)
		if !ok || !utf8.ValidString(s) {
			return bad("text")
		}
		if utf8.RuneCountInString(s) > f.Most {
			return bad(fmt.Sprintf("at most %d characters", f.Most))
		}
		return s, nil
	}
	return bad("set at that computer")
}

// use asks the server for one thing. more: the answer was longer than what goes to Hetu.
func (m *mcpServer) use(ctx context.Context, name string, args map[string]any) (text string, more bool, err error) {
	b, err := m.call(ctx, "tools/call", map[string]any{"name": name, "arguments": args})
	if err != nil {
		var no *mcpError
		if errors.As(err, &no) {
			return "", false, Trouble{"The tool said: " + oneLine(no.Message, 240), false}
		}
		return "", false, err
	}
	var r struct {
		ResultType string
		Content    []struct {
			Type, Text string
			Resource   struct{ Text string }
		}
		StructuredContent json.RawMessage
		IsError           bool
	}
	if json.Unmarshal(b, &r) != nil {
		return "", false, Trouble{"The tool gave something this client can’t read.", false}
	}
	if r.ResultType != "" && r.ResultType != "complete" {
		return "", false, Trouble{"The tool wanted to ask something back, which this client doesn’t allow.", false}
	}
	all := []string{}
	for _, c := range r.Content {
		switch {
		case c.Type == "text":
			all = append(all, c.Text)
		case c.Type == "resource" && c.Resource.Text != "":
			all = append(all, c.Resource.Text)
		default:
			all = append(all, "[Left out: "+oneLine(c.Type, 20)+". Only text comes through.]")
		}
	}
	if len(all) == 0 && len(r.StructuredContent) > 0 {
		all = append(all, string(r.StructuredContent))
	}
	text = plain(strings.ToValidUTF8(strings.Join(all, "\n"), ""))
	if r.IsError {
		return "", false, Trouble{"The tool said: " + oneLine(cmpOr(text, "it failed"), 240), false}
	}
	more = utf8.RuneCountInString(text) > maxAnswer
	return cut(text, maxAnswer), more, nil
}

// ---------- words ----------

func cmpOr(all ...string) string {
	for _, s := range all {
		if strings.TrimSpace(s) != "" {
			return s
		}
	}
	return ""
}

func oneLine(text string, most int) string {
	return cut(strings.Join(strings.Fields(plain(text)), " "), most)
}

// visible shows every character: what hides, turns the writing around or only looks like a space is written as its number.
func visible(text string) string {
	var b strings.Builder
	for _, r := range text {
		if r == ' ' || unicode.IsGraphic(r) && !unicode.IsSpace(r) && !unicode.Is(unicode.Other_Default_Ignorable_Code_Point, r) && !unicode.Is(unicode.Variation_Selector, r) && r != '⠀' {
			b.WriteRune(r)
		} else if r == '\n' {
			b.WriteString("⏎")
		} else {
			fmt.Fprintf(&b, "[U+%04X]", r)
		}
	}
	return b.String()
}

// ---------- the program ----------

// bareEnv is what a program someone added gets to know: where this person's folder is and what this system needs. No keys, tokens or addresses that
// happen to be set where this client runs.
func bareEnv(path string) []string {
	keep := []string{"HOME", "USER", "LOGNAME", "TMPDIR", "LANG"}
	paths := []string{filepath.Dir(path), "/usr/bin", "/bin", "/usr/sbin", "/sbin"}
	if runtime.GOOS == "windows" {
		keep = []string{"USERPROFILE", "USERNAME", "SystemRoot", "SystemDrive", "APPDATA", "LOCALAPPDATA", "ProgramData", "TEMP", "TMP"}
		paths = []string{filepath.Dir(path), filepath.Join(os.Getenv("SystemRoot"), "System32")}
	}
	env := []string{"PATH=" + strings.Join(paths, string(os.PathListSeparator))}
	for _, k := range keep {
		if v, ok := os.LookupEnv(k); ok {
			env = append(env, k+"="+v)
		}
	}
	return env
}

var (
	exactNPM  = regexp.MustCompile(`^(@[a-z0-9._-]+/)?[a-zA-Z0-9._-]+@\d+\.\d+\.\d+([-+][0-9A-Za-z.+-]+)?$`)
	exactPyPI = regexp.MustCompile(`^[a-zA-Z0-9._-]+(\[[a-zA-Z0-9._,-]+\])?(@|==)\d+(\.\d+)*([a-z]+\d+)?(\.post\d+)?$`)
)

// checkCommand: the program by its full path, so nothing else can take its place, and a fetched one in a version that stays the same.
func checkCommand(command []string) error {
	if len(command) == 0 || !filepath.IsAbs(command[0]) {
		return errors.New("Give the program with its full path, such as /opt/homebrew/bin/uvx. In Terminal, “which uvx” shows it.")
	}
	if info, err := os.Stat(command[0]); err != nil || !info.Mode().IsRegular() || runtime.GOOS != "windows" && info.Mode()&0o111 == 0 {
		return fmt.Errorf("There’s no program at %s.", command[0])
	}
	if len(command) > 40 || slices.ContainsFunc(command, func(a string) bool { return len(a) > 1000 || a != plain(a) || strings.Contains(a, "\n") }) {
		return errors.New("That command is too long, or has characters in it that can’t be seen.")
	}
	name := strings.ToLower(strings.TrimSuffix(strings.TrimSuffix(filepath.Base(command[0]), ".exe"), ".cmd"))
	args := command[1:]
	switch name {
	case "npx", "uvx":
	case "bunx", "pnpx", "pipx":
		return errors.New("Use npx or uvx for that, with the exact version.")
	case "npm", "pnpm", "yarn", "bun", "uv":
		if slices.ContainsFunc(args, func(a string) bool { return slices.Contains([]string{"exec", "x", "dlx", "tool"}, a) }) {
			return errors.New("Use npx or uvx for that, with the exact version.")
		}
		return nil
	default:
		return nil
	}
	exact, simple, with := exactNPM, []string{"-y", "--yes", "-q", "--quiet"}, []string{}
	if name == "uvx" {
		exact, simple, with = exactPyPI, []string{"-q", "--quiet"}, []string{"--from", "--with"}
	}
	inexact := fmt.Errorf("Give the exact version, such as %s, or the program could turn into another one overnight.", map[string]string{"npx": "npx -y some-server@1.2.3", "uvx": "uvx some-server@1.2.3"}[name])
	from := false
	for len(args) > 0 {
		a := args[0]
		switch {
		case slices.Contains(simple, a):
			args = args[1:]
			continue
		case slices.Contains(with, a) && len(args) > 1 && exact.MatchString(args[1]):
			from = from || a == "--from"
			args = args[2:]
			continue
		case name == "uvx" && a == "--python" && len(args) > 1:
			args = args[2:]
			continue
		case from && !strings.HasPrefix(a, "-"), exact.MatchString(a):
			return nil
		}
		return inexact
	}
	return inexact
}
