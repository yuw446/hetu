package front

import (
	"slices"
	"strings"
	"testing"
)

func TestTheWordsOfANotification(t *testing.T) {
	for _, x := range []struct {
		news News
		want string
	}{
		{News{Kind: "yes", Name: "Plan the trip"}, "Hetu needs your yes | “Plan the trip” is waiting for you."},
		{News{Kind: "yes"}, "Hetu needs your yes | Something is waiting for you."},
		{News{Kind: "yes", Count: 3, Name: "x"}, "Hetu needs your yes | 3 things are waiting for you."},
		{News{Kind: "yes", Shut: true, Name: "Secret"}, "Hetu needs your yes | A private card is waiting for you."},
		{News{Kind: "yes", Other: true, Name: "Secret"}, "Hetu needs your yes | A card from someone else is waiting for you."},
		{News{Kind: "answer", Shut: true}, "New answer | There’s an answer in a card’s chat."},
		{News{Kind: "done", Name: "Valley"}, "Finished | “Valley” is done."},
		{News{Kind: "done"}, "Finished | A card is done."},
		{News{Kind: "failed", Name: "Valley"}, "Didn’t finish | “Valley” stopped with a problem."},
		{News{Kind: "answer", Name: "Valley"}, "New answer | There’s an answer in the chat of “Valley”."},
		{News{Kind: "answer"}, "New answer | There’s an answer in a card’s chat."},
		{News{Kind: "else", Name: "Valley"}, " | "},
	} {
		title, words := x.news.Words()
		if got := title + " | " + words; got != x.want {
			t.Errorf("%q, not %q", got, x.want)
		}
		if strings.Contains(title, "Valley") || strings.Contains(words, "Secret") {
			t.Error("a name where it mustn’t be:", title, words)
		}
	}
	if _, words := (News{Kind: "done", Name: "a\u202eb\nc"}).Words(); words != "“a b c” is done." {
		t.Errorf("%q", words)
	}
}

func TestANotificationShowsOnce(t *testing.T) {
	a, u, _ := anApp(t)
	say := func(st State) { a.Service.now = st; a.Draw() }
	one := State{State: "connected", News: []News{{N: 1, Kind: "done", Name: "A", Link: "https://hetu.example/?card=p-1"}}}
	say(one)
	say(one)
	if want := []string{"Finished | “A” is done. | https://hetu.example/?card=p-1"}; !slices.Equal(u.news, want) {
		t.Fatal(u.news)
	}
	say(State{State: "broken"})
	say(one) // the service was started again, and counts from 1 again
	if len(u.news) != 2 {
		t.Error(u.news)
	}
	say(State{State: "connected", News: []News{one.News[0], {N: 2, Kind: "else"}, {N: 3, Kind: "yes", Count: 2}, {N: 4, Kind: "over"}}})
	if len(u.news) != 4 || !strings.HasPrefix(u.news[2], "Hetu needs your yes | 2 things") || u.news[3] != "gone" {
		t.Error("two at once, and a question’s that goes again:", u.news)
	}
}

func TestAPressOnANotificationOpensOnlyHetu(t *testing.T) {
	a, u, _ := anApp(t)
	for _, link := range []string{"https://hetu.example/?card=p-1", "https://hetu.example", "https://hetu.example.evil/?card=p-1", "file:///etc", ""} {
		a.FromNews(link)
	}
	if want := []string{"https://hetu.example/?card=p-1", "https://hetu.example", "https://hetu.example", "https://hetu.example", "https://hetu.example"}; !slices.Equal(u.opened, want) {
		t.Error(u.opened)
	}
}

func TestSwitchingNotificationsOn(t *testing.T) {
	a, u, told := anApp(t)
	a.press("news yes on", -1)
	if got := told(); !slices.Contains(got, "news yes on") || u.mayNews != 1 {
		t.Error(got, u.mayNews)
	}
	a.press("news yes off", -1)
	if got := told(); !slices.Contains(got, "news yes off") || u.mayNews != 1 {
		t.Error("the system is only asked when one is switched on:", got, u.mayNews)
	}
	l := aList()
	if p := notifications(l, System{Muted: "Allow them"}); len(p.Rows) != 4 || p.Rows[0].Checked {
		t.Error("nothing is on at first, and then nothing is wrong:", p.Rows)
	}
	l.News = []string{"done"}
	p := notifications(l, System{Muted: "Allow them"})
	if len(p.Rows) != 5 || p.Rows[1].Do != "news done off" || !p.Rows[4].Warn || p.Rows[4].Note != "Allow them" {
		t.Error(p.Rows)
	}
}
