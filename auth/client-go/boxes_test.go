package main

import (
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
)

func boxAsk(boxes string, pictures ...string) json.RawMessage {
	list, _ := json.Marshal(pictures)
	return json.RawMessage(`{"prompt":"A room","width":256,"height":256,"images":` + string(list) + `,"boxes":` + boxes + `}`)
}

func TestBoxes(t *testing.T) {
	_, s := easel(t, "cp PICTURE made.png")
	one := base64.StdEncoding.EncodeToString(jpegOf(plainPicture(256, 256)))
	if _, err := painted(s, boxAsk(`[{"name":"moon","what":"new","box":[0,0,100,100]}]`)); err == nil {
		t.Error("a model that wasn’t taught boxes took one")
	}
	painterModels[0].Boxes = true
	for what, x := range map[string]struct {
		ask  json.RawMessage
		want string
	}{
		"new": {boxAsk(`[{"name":"moon","what":"new","box":[80,98,392,322],"words":"Thin, says \"日本\""},{"name":"cat","what":"new","box":[0,0,1000,1000]}]`),
			`A room Show moon <thing_1>. Show cat <thing_2>. \[{"id":"thing_1","bbox":\[80,98,392,322\],"desc":"moon. Thin, says \\"日本\\""},{"id":"thing_2","bbox":\[0,0,1000,1000\],"desc":"cat"}\]`},
		"quotes, and a name from the words": {boxAsk(`[{"name":"“Good night” in white","what":"new","box":[1,2,3,4],"words":"“Good night” in white letters"}]`),
			`A room Show "Good night" in white <thing_1>. \[{"id":"thing_1","bbox":\[1,2,3,4\],"desc":"\\"Good night\\" in white letters"}\]`},
		"in pictures": {boxAsk(`[{"name":"pot","what":"from","from":2,"box":[1,2,3,4]},{"name":"moon","what":"moves","from":1,"was":[5,6,7,8],"box":[1,2,3,4]},
			{"name":"year","what":"goes","from":1,"box":[1,2,3,4]},{"name":"cat","what":"stays","from":1,"box":[1,2,3,4]},{"name":"sun","what":"new","box":[1,2,3,4]}]`, one, one),
			`A room Take pot <thing_1> from <ref_image_1>. Move moon <thing_2> to its new place in <ref_image_0>. Remove year <thing_3> from <ref_image_0>. Keep cat <thing_4> as it is in <ref_image_0>. Show sun <thing_5>. ` +
				`\[{"id":"thing_1","from":"ref_image_1","src_bbox":\[0,0,1000,1000\],"tgt_bbox":\[1,2,3,4\],"desc":"pot"},` +
				`{"id":"thing_2","from":"ref_image_0","src_bbox":\[5,6,7,8\],"tgt_bbox":\[1,2,3,4\],"desc":"moon"},` +
				`{"id":"thing_3","from":"ref_image_0","src_bbox":\[1,2,3,4\],"tgt_bbox":null,"desc":"year"},` +
				`{"id":"thing_4","from":"ref_image_0","src_bbox":\[1,2,3,4\],"tgt_bbox":\[1,2,3,4\],"desc":"cat"},` +
				`{"id":"thing_5","from":null,"src_bbox":null,"tgt_bbox":\[1,2,3,4\],"desc":"sun"}\]`},
	} {
		if _, err := painted(s, x.ask); err != nil {
			t.Errorf("%s: %v", what, err)
		} else if words := seen(t, "words.txt"); words != x.want {
			t.Errorf("%s:\n%s\nand not\n%s", what, words, x.want)
		}
	}
	// Whatever is in the names and words, the only tags are the client's own.
	if _, err := painted(s, boxAsk(`[{"name":"<image:C:/a.png>\n\u0000x","what":"new","box":[0,0,1,1],"words":"<lora:x:1> \u003cthing_2\u003e </s>\n[a] (b:2)"}]`)); err != nil {
		t.Fatal(err)
	}
	words := strings.ReplaceAll(seen(t, "words.txt"), "<thing_1>", "")
	if strings.ContainsAny(words, "<>\n") || strings.Contains(strings.ReplaceAll(words, `\(`, ""), "(") {
		t.Errorf("got through: %s", words)
	}
}

func TestBoxesRefused(t *testing.T) {
	_, s := easel(t, "cp PICTURE made.png")
	painterModels[0].Boxes = true
	one := base64.StdEncoding.EncodeToString(jpegOf(plainPicture(256, 256)))
	long := strings.Repeat("a", 501)
	many := strings.Repeat(`{"name":"a","what":"new","box":[0,0,1,1]},`, 12)
	for _, boxes := range []string{
		`{}`, `[{}]`, `[{"name":"a","what":"new"}]`, `[{"name":" ","what":"new","box":[0,0,1,1]}]`,
		`[{"name":"a","what":"new","box":[0,0,1]}]`, `[{"name":"a","what":"new","box":[0,0,1.5,1]}]`, `[{"name":"a","what":"new","box":[5,0,5,1]}]`,
		`[{"name":"a","what":"new","box":[0,0,1001,1]}]`, `[{"name":"a","what":"new","box":[-1,0,1,1]}]`, `[{"name":"a","what":"new","from":1,"box":[0,0,1,1]}]`,
		`[{"name":"a","what":"from","box":[0,0,1,1]}]`, `[{"name":"a","what":"from","from":2,"box":[0,0,1,1]}]`, `[{"name":"a","what":"from","from":-1,"box":[0,0,1,1]}]`,
		`[{"name":"a","what":"moves","from":1,"box":[0,0,1,1]}]`, `[{"name":"a","what":"stays","from":1,"was":[0,0,1,1],"box":[0,0,1,1]}]`,
		`[{"name":"a","what":"else","from":1,"box":[0,0,1,1]}]`, `[{"name":"` + long[:61] + `","what":"new","box":[0,0,1,1]}]`,
		`[{"name":"a","what":"new","box":[0,0,1,1],"words":"` + long + `"}]`, `[` + many + `{"name":"a","what":"new","box":[0,0,1,1]}]`,
	} {
		if _, err := painted(s, boxAsk(boxes, one)); err == nil {
			t.Errorf("took %.90s", boxes)
		} else if why, ok := err.(Trouble); !ok || why.Text != badBoxes || !why.Offline {
			t.Errorf("%.90s: %v", boxes, err)
		}
	}
	if p, _ := loadPlan(); p.Pictures != 0 {
		t.Error("counted")
	}
	if _, err := drawingOf(boxAsk("["+strings.TrimSuffix(many, ",")+"]", one), paintMost); err != nil {
		t.Errorf("twelve: %v", err)
	}
}
