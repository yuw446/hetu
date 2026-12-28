package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"
)

// Boxes say where in a picture things go. FLUX.3 was taught them: its words name each thing with a tag, <thing_1>, and end with a list of what each
// tag is and where (https://docs.bfl.ml/flux_3/flux3_image_bounding_boxes). Hetu sends the boxes as data, and only this file writes tags: of
// its own making, with numbers it counted. The names and words in them go through paintWords like all others.

const (
	mostBoxes    = 12
	mostBoxName  = 60  // characters
	mostBoxWords = 500 // characters
	noBoxes      = "The model on that computer can’t be told where things go."
	badBoxes     = "A box for the picture isn’t right. Draw it again."
)

// straight: FLUX.3 draws a curly quote that stands before what is to be written.
var straight = strings.NewReplacer("“", `"`, "”", `"`, "„", `"`)

type rect [4]int // top, left, bottom, right, in thousandths of the picture

func (r rect) fine() bool {
	return r[0] >= 0 && r[1] >= 0 && r[0] < r[2] && r[1] < r[3] && r[2] <= 1000 && r[3] <= 1000
}

// box is one of them, as CONTRACT.md has it.
type box struct {
	Name, Words string
	What        string // new, from (taken from a picture), stays, moves or goes
	Box         rect   // where it goes. Of one that goes, where it is
	Was         *rect  // of one that moves
	From        int    // the picture it's in, counted from 1
}

// boxesOf is the boxes in what Hetu asked for, looked through. pictures: how many it sent.
func boxesOf(request json.RawMessage, pictures int) ([]box, error) {
	bad := Trouble{badBoxes, true}
	var q struct{ Boxes []box }
	if json.Unmarshal(request, &q) != nil || len(q.Boxes) > mostBoxes {
		return nil, bad
	}
	for _, b := range q.Boxes {
		if !b.Box.fine() || strings.TrimSpace(b.Name) == "" || utf8.RuneCountInString(b.Name) > mostBoxName || utf8.RuneCountInString(b.Words) > mostBoxWords ||
			!slices.Contains([]string{"new", "from", "stays", "moves", "goes"}, b.What) ||
			(b.What == "new") != (b.From == 0) || b.From < 0 || b.From > pictures ||
			(b.What == "moves") != (b.Was != nil) || b.Was != nil && !b.Was.fine() {
			return nil, bad
		}
	}
	return q.Boxes, nil
}

// boxWords is what comes after a picture's own words, as the program may have it.
func boxWords(boxes []box) string {
	if len(boxes) == 0 {
		return ""
	}
	type row struct {
		ID   string `json:"id"`
		Box  *rect  `json:"bbox,omitempty"`
		Desc string `json:"desc"`
	}
	type moved struct {
		ID   string  `json:"id"`
		From *string `json:"from"`
		Src  *rect   `json:"src_bbox"`
		To   *rect   `json:"tgt_bbox"`
		Desc string  `json:"desc"`
	}
	joins := slices.ContainsFunc(boxes, func(b box) bool { return b.From > 0 })
	var says strings.Builder
	rows := []any{}
	for i, b := range boxes {
		id, name := fmt.Sprintf("thing_%d", i+1), straight.Replace(oneLine(b.Name, mostBoxName))
		desc := straight.Replace(oneLine(b.Words, mostBoxWords))
		if !strings.HasPrefix(desc, name) { // a name made from the words' beginning isn't said twice
			desc = strings.TrimSuffix(name+". "+desc, ". ")
		}
		tag, in, from := "<"+id+">", "", (*string)(nil)
		if b.From > 0 {
			ref := fmt.Sprintf("ref_image_%d", b.From-1)
			in, from = "<"+ref+">", &ref
		}
		fmt.Fprintf(&says, map[string]string{
			"new": " Show %s %s.%s", "from": " Take %s %s from %s.", "stays": " Keep %s %s as it is in %s.",
			"moves": " Move %s %s to its new place in %s.", "goes": " Remove %s %s from %s.",
		}[b.What], paintWords(name), tag, in)
		if !joins {
			rows = append(rows, row{id, &b.Box, desc})
			continue
		}
		m := moved{ID: id, From: from, To: &b.Box, Desc: desc}
		switch b.What {
		case "from":
			m.Src = &rect{0, 0, 1000, 1000}
		case "stays":
			m.Src = &b.Box
		case "moves":
			m.Src = b.Was
		case "goes":
			m.Src, m.To = &b.Box, nil
		}
		rows = append(rows, m)
	}
	var list bytes.Buffer
	e := json.NewEncoder(&list)
	e.SetEscapeHTML(false)
	_ = e.Encode(rows) // of strings and numbers alone
	return says.String() + " " + paintWords(strings.TrimSpace(list.String()))
}
