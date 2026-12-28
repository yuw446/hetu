package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
)

// A picture of a render that goes to Hetu, for the AI that asked for the render. It's off until someone here says "render send on", and
// then the question about each render says so too: the yes for a render is the yes for its pictures.
//
// Hetu gives the render's id, which only whoever asked for that render was told, a frame's number and nothing else. The file's name is made here, in the folder this client made for that render, and what is
// sent is decoded and encoded again, so nothing goes along that Blender wrote into the file, such as where the scene lies.

const picturesDaily = 30

func pictureFields() []Field {
	low, high := 0.0, 1_000_000.0
	return []Field{
		{Name: "render", Kind: "text", About: "The render’s id, from the answer to its start", Need: true, Most: 20},
		{Name: "frame", Kind: "whole", About: "Which frame", Need: true, Min: &low, Max: &high},
	}
}

// framePicture is a frame of the render under way, or of the one before, as a JPEG in base64.
func (c *client) framePicture(given json.RawMessage) (string, error) {
	args, _, err := fill(pictureFields(), given)
	if err != nil {
		return "", err
	}
	frame := int(args["frame"].(int64))
	q := &c.renders
	if !q.sending.TryLock() {
		return "", Trouble{"That computer is getting another picture ready. Ask again in a moment.", true}
	}
	defer q.sending.Unlock()
	q.mu.Lock()
	r, runs := q.now, true
	if r == nil || r.id != args["render"] {
		r, runs = q.before, false
	}
	q.mu.Unlock()
	if r == nil || r.id != args["render"] {
		return "", Trouble{"That computer knows no such render. It has the pictures of the one under way and the one before, by the id that its start answered with, until its client ends.", true}
	}
	if frame < r.first || frame > r.last {
		return "", Trouble{fmt.Sprintf("That render has frames %d to %d.", r.first, r.last), true}
	}
	may := func() error {
		s, err := load()
		if err == nil && (s.SendRenders == "" || s.SendRenders != r.send) {
			err = Trouble{"Whoever allowed that render didn’t allow its pictures to go to Hetu. They’re on that computer.", true}
		}
		return err
	}
	if err := may(); err != nil {
		return "", err
	}
	if runs && !frameBegun(r.dir, frame+1) { // also the last one, until Blender ended
		return "", Trouble{"That frame isn’t finished yet.", true}
	}
	if err := changePlan(func(p *Plan) error {
		if p.RenderPictures >= picturesDaily {
			return Trouble{fmt.Sprintf("That computer sends %d pictures of renders a day at most.", picturesDaily), true}
		}
		p.RenderPictures++
		return nil
	}); err != nil {
		return "", err
	}
	text, err := frameToSend(r.dir, frame, r.wide, r.high)
	if err != nil {
		return "", err
	}
	if err := may(); err != nil { // it may have been switched off meanwhile
		return "", err
	}
	c.log("Frame %d of %s goes to Hetu.", frame, r.scene)
	return text, nil
}

func setSending(s Settings, how string) error {
	key := ""
	switch how {
	case "on":
		if s.SendRenders != "" {
			show("The pictures of a render may go to your Hetu already.")
			return nil
		}
		key = rand.Text() // a new one each time, so what was allowed before stays as it was
	case "off":
	default:
		return errors.New(renderHelp)
	}
	if err := alter(func(s *Settings) error { s.SendRenders = key; return nil }); err != nil {
		return err
	}
	if key == "" {
		show("No picture of a render goes to Hetu any more. Those that went there already stay there.")
		return nil
	}
	show("From the next render on, your AI may put its pictures into your Hetu, %d a day at most. The question about each render says so.", picturesDaily)
	return nil
}
