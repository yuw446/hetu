package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

// What Hetu may ask Google for, and nothing else. A body comes as text. It's read into the shapes below, and a new one is written from
// that, so no byte of Hetu's goes on as it came. A name that isn't here, stands twice, or is written with other capitals means no, at any
// depth: an address of a file or a tool that reads the web could stand in one.

// googleModels is all that can be asked, by what for. A dearer one has to come with a new version of this client.
var googleModels = map[string][]string{
	"write":   {"gemini-3.8-flash", "gemini-3.1-flash-lite"},
	"picture": {"gemini-nano-banana-3", "gemini-3-pro-image"},
	"clip":    {"gemini-omni-1.2-flash"},
}

const (
	maxGoogleText  = 2_000_000 // characters of one text
	maxGooglePicks = 6         // pictures in one body
	maxFree        = 20        // how deep the free parts may go
	maxAsk         = 16 << 20
)

type googleAsk struct {
	Do, Model, Of, Body string
	Key                 lockedKey
}

// address is what it asks, under googleWeb.base.
func (q googleAsk) address() (method, path string) {
	switch q.Do {
	case "write":
		return http.MethodPost, "/models/" + q.Model + ":streamGenerateContent?alt=sse"
	case "look":
		return http.MethodGet, "/interactions/" + q.Of
	case "cancel":
		return http.MethodPost, "/interactions/" + q.Of + "/cancel"
	case "models":
		return http.MethodGet, "/models?pageSize=200"
	}
	return http.MethodPost, "/interactions" // picture and clip
}

var googleWord = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)

func isWord(text string, most int) bool {
	return len(text) <= most && googleWord.MatchString(text) && !strings.Contains(text, "..") && strings.Trim(text, ".") != ""
}

// googleAskOf reads a job, and gives the body to send.
func googleAskOf(request json.RawMessage) (q googleAsk, body []byte, err error) {
	no := Trouble{"Hetu sent something this client doesn’t ask Google for. It may need updating.", true}
	if len(request) > maxAsk {
		return q, nil, no
	}
	tree, err := readStrict(request)
	if err != nil {
		return q, nil, no
	}
	if !(shape{"do": need(textOf(20)), "model": may(textOf(100)), "of": may(textOf(300)), "body": may(textOf(maxAsk)),
		"key": need(shape{"pub": need(textOf(100)), "iv": need(textOf(100)), "box": need(textOf(1000))}.ok)}).ok(tree) {
		return q, nil, no
	}
	all := tree.(object)
	word := func(name string) string { s, _ := all.get(name).(string); return s }
	key := all.get("key").(object)
	q = googleAsk{Do: word("do"), Model: word("model"), Of: word("of"), Body: word("body")}
	q.Key.Pub, _ = key.get("pub").(string)
	q.Key.IV, _ = key.get("iv").(string)
	q.Key.Box, _ = key.get("box").(string)
	has := func(names ...string) bool {
		for _, name := range []string{"model", "of", "body"} {
			if slices.Contains(names, name) != (all.get(name) != nil) {
				return false
			}
		}
		return true
	}
	var bodies func(any) bool
	switch q.Do {
	case "write":
		if !has("model", "body") || !isWord(q.Model, 100) {
			return q, nil, no
		}
		if all := googleModels["write"]; !slices.Contains(all, q.Model) { // a card can be set to any that the key's account has
			return q, nil, Trouble{fmt.Sprintf("That computer doesn’t ask Google for %s. Choose %s on the card.", q.Model, strings.Join(all, " or ")), true}
		}
		bodies = writeBody
	case "picture":
		if !has("body") {
			return q, nil, no
		}
		bodies = pictureBody
	case "clip":
		if !has("body") {
			return q, nil, no
		}
		bodies = clipBody
	case "look", "file", "cancel":
		if !has("of") || !isWord(q.Of, 300) {
			return q, nil, no
		}
		if q.Do == "cancel" {
			body = []byte("{}")
		}
		return q, body, nil
	case "models":
		if !has() {
			return q, nil, no
		}
		return q, nil, nil
	default:
		return q, nil, no
	}
	if tree, err = readStrict([]byte(q.Body)); err != nil || !bodies(tree) || pictures(tree) > maxGooglePicks {
		return q, nil, no
	}
	if body, err = writeStrict(tree); err != nil {
		return q, nil, no
	}
	return q, body, nil
}

// ---------- the bodies ----------

func pictureBody(v any) bool {
	return shape{
		"model": need(oneOf(googleModels["picture"]...)),
		"store": need(is(false)),
		"input": need(list(1, maxGooglePicks+1, askedParts)),
		"response_format": need(shape{"type": need(oneOf("image")), "mime_type": need(oneOf("image/jpeg")),
			"aspect_ratio": need(oneOf("1:1", "3:2", "2:3", "16:9", "9:16", "4:3", "3:4")), "image_size": need(oneOf("1K", "2K"))}.ok),
	}.ok(v)
}

func clipBody(v any) bool {
	return shape{
		"model": need(oneOf(googleModels["clip"]...)),
		"input": need(list(1, maxGooglePicks+1, askedParts)),
		"response_format": need(shape{"type": need(oneOf("video")), "aspect_ratio": need(oneOf("16:9", "9:16")), "resolution": need(oneOf("360p", "720p", "1080p")),
			"duration": need(seconds), "delivery": need(oneOf("uri"))}.ok),
		"generation_config": need(shape{"video_config": need(shape{"task": need(oneOf("text_to_video", "reference_to_video"))}.ok)}.ok),
		"background":        may(is(true)),
		"store":             may(is(true)),
	}.ok(v)
}

func seconds(v any) bool {
	s, _ := v.(string)
	n, err := strconv.Atoi(strings.TrimSuffix(s, "s"))
	return err == nil && s == strconv.Itoa(n)+"s" && n >= 3 && n <= 15
}

func askedParts(v any) bool {
	return shape{"type": need(oneOf("text")), "text": need(textOf(maxGoogleText))}.ok(v) ||
		shape{"type": need(oneOf("image")), "mime_type": need(aPicture), "data": need(inBase64)}.ok(v)
}

func writeBody(v any) bool {
	named := textOf(200)
	signed := func(more shape) func(any) bool {
		more["thoughtSignature"], more["thought"] = may(textOf(maxGoogleText)), may(func(v any) bool { _, ok := v.(bool); return ok })
		return more.ok
	}
	parts := []func(any) bool{
		signed(shape{"text": need(textOf(maxGoogleText))}),
		signed(shape{"inlineData": need(shape{"mimeType": need(aPicture), "data": need(inBase64)}.ok)}),
		signed(shape{"functionCall": need(shape{"id": may(named), "name": need(named), "args": need(free)}.ok)}),
		signed(shape{"functionResponse": need(shape{"id": may(named), "name": need(named), "response": need(free)}.ok)}),
	}
	aPart := func(v any) bool { return slices.ContainsFunc(parts, func(ok func(any) bool) bool { return ok(v) }) }
	return shape{
		"systemInstruction": need(shape{"parts": need(list(1, 20, shape{"text": need(textOf(maxGoogleText))}.ok))}.ok),
		"contents":          need(list(1, 500, shape{"role": need(oneOf("user", "model")), "parts": need(list(0, 500, aPart))}.ok)),
		"tools": may(list(1, 1, shape{"functionDeclarations": need(list(1, 200,
			shape{"name": need(named), "description": need(textOf(100_000)), "parameters": need(free)}.ok))}.ok)),
		"toolConfig": may(shape{"functionCallingConfig": need(shape{"mode": need(oneOf("NONE"))}.ok)}.ok),
		"generationConfig": need(shape{"maxOutputTokens": need(func(v any) bool {
			n, _ := v.(json.Number)
			i, err := strconv.Atoi(string(n))
			return err == nil && i > 0 && i <= 65_536
		}), "thinkingConfig": may(shape{"thinkingLevel": need(oneOf("minimal", "low", "medium", "high"))}.ok)}.ok),
	}.ok(v)
}

func aPicture(v any) bool { return oneOf("image/jpeg", "image/png", "image/webp", "image/gif")(v) }

func inBase64(v any) bool {
	s, _ := v.(string)
	_, err := io.Copy(io.Discard, base64.NewDecoder(base64.StdEncoding.Strict(), strings.NewReader(s)))
	return s != "" && err == nil && !strings.ContainsAny(s, "\r\n")
}

// pictures counts the ones in a body.
func pictures(v any) (n int) {
	switch v := v.(type) {
	case object:
		for _, m := range v {
			if _, is := m.is.(string); is && m.name == "data" {
				n++
			}
			n += pictures(m.is)
		}
	case []any:
		for _, x := range v {
			n += pictures(x)
		}
	}
	return n
}

// ---------- shapes ----------

type field struct {
	ok     func(any) bool
	needed bool
}

func need(ok func(any) bool) field { return field{ok, true} }
func may(ok func(any) bool) field  { return field{ok, false} }

// A shape is the whole of an object: these names and no others.
type shape map[string]field

func (s shape) ok(v any) bool {
	o, is := v.(object)
	if !is {
		return false
	}
	for _, m := range o {
		if f, known := s[m.name]; !known || !f.ok(m.is) {
			return false
		}
	}
	for name, f := range s {
		if f.needed && !slices.ContainsFunc(o, func(m member) bool { return m.name == name }) {
			return false
		}
	}
	return true
}

func textOf(most int) func(any) bool {
	return func(v any) bool { s, is := v.(string); return is && utf8.RuneCountInString(s) <= most }
}

func oneOf(these ...string) func(any) bool {
	return func(v any) bool { s, is := v.(string); return is && slices.Contains(these, s) }
}

func is(what bool) func(any) bool {
	return func(v any) bool { b, is := v.(bool); return is && b == what }
}

func list(least, most int, ok func(any) bool) func(any) bool {
	return func(v any) bool {
		all, is := v.([]any)
		return is && len(all) >= least && len(all) <= most && !slices.ContainsFunc(all, func(x any) bool { return !ok(x) })
	}
}

// free is an object whose inside is the cards' own: what a tool takes, or gave back. Google reads it as data.
func free(v any) bool {
	_, is := v.(object)
	return is && deep(v) <= maxFree
}

func deep(v any) (n int) {
	switch v := v.(type) {
	case object:
		for _, m := range v {
			n = max(n, deep(m.is))
		}
		return n + 1
	case []any:
		for _, x := range v {
			n = max(n, deep(x))
		}
		return n + 1
	}
	return 0
}

// ---------- JSON, read strictly ----------

type member struct {
	name string
	is   any // object, []any, string, json.Number, bool or nil
}

// An object keeps its order, and every name stands in it once.
type object []member

func (o object) get(name string) any {
	for _, m := range o {
		if m.name == name {
			return m.is
		}
	}
	return nil
}

var errStrict = errors.New("not JSON as it should be")

func readStrict(b []byte) (any, error) {
	if !utf8.Valid(b) {
		return nil, errStrict
	}
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	v, err := readOne(d, 0)
	if err != nil {
		return nil, err
	}
	if _, err := d.Token(); !errors.Is(err, io.EOF) {
		return nil, errStrict
	}
	return v, nil
}

func readOne(d *json.Decoder, depth int) (any, error) {
	t, err := d.Token()
	if err != nil {
		return nil, err
	}
	open, is := t.(json.Delim)
	if !is {
		return t, nil
	}
	if depth > maxFree+20 {
		return nil, errStrict
	}
	if open == '[' {
		all := []any{}
		for d.More() {
			v, err := readOne(d, depth+1)
			if err != nil {
				return nil, err
			}
			all = append(all, v)
		}
		_, err := d.Token()
		return all, err
	}
	o, names := object{}, map[string]bool{}
	for d.More() {
		t, err := d.Token()
		if err != nil {
			return nil, err
		}
		name, is := t.(string)
		if !is || names[name] {
			return nil, errStrict
		}
		names[name] = true
		v, err := readOne(d, depth+1)
		if err != nil {
			return nil, err
		}
		o = append(o, member{name, v})
	}
	_, err = d.Token()
	return o, err
}

func writeStrict(v any) ([]byte, error) {
	var b bytes.Buffer
	err := writeOne(&b, v)
	return b.Bytes(), err
}

func writeOne(b *bytes.Buffer, v any) error {
	switch v := v.(type) {
	case object:
		b.WriteByte('{')
		for i, m := range v {
			if i > 0 {
				b.WriteByte(',')
			}
			if err := writeOne(b, m.name); err != nil {
				return err
			}
			b.WriteByte(':')
			if err := writeOne(b, m.is); err != nil {
				return err
			}
		}
		b.WriteByte('}')
		return nil
	case []any:
		b.WriteByte('[')
		for i, x := range v {
			if i > 0 {
				b.WriteByte(',')
			}
			if err := writeOne(b, x); err != nil {
				return err
			}
		}
		b.WriteByte(']')
		return nil
	}
	e := json.NewEncoder(b)
	e.SetEscapeHTML(false)
	if err := e.Encode(v); err != nil {
		return err
	}
	b.Truncate(b.Len() - 1) // the line's end
	return nil
}
