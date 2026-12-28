package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestKeepAndQuick(t *testing.T) {
	var asked map[string]any
	ollama := true
	m := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/version" && ollama {
			_, _ = io.WriteString(w, `{"version":"1"}`)
			return
		}
		if r.URL.Path != "/v1/chat/completions" {
			http.NotFound(w, r)
			return
		}
		asked = nil
		_ = json.NewDecoder(r.Body).Decode(&asked)
		_, _ = io.WriteString(w, `{"choices":[{"message":{"content":"Hi"},"finish_reason":"stop"}]}`)
	}))
	defer m.Close()
	ask := func(s Settings) (any, any) {
		t.Helper()
		s.Shared = []Shared{{ID: "a", Place: m.URL, Model: "a"}}
		said := ""
		_, err := modelEngine{}.Run(context.Background(), s, "a", json.RawMessage(`{"messages":[{"role":"user","content":"x"}]}`), func(x string) { said += x })
		if err != nil || said != "Hi" {
			t.Fatal(said, err)
		}
		return asked["keep_alive"], asked["reasoning_effort"]
	}
	if k, q := ask(Settings{}); k != nil || q != nil {
		t.Error("off, neither is sent", k, q)
	}
	if k, q := ask(Settings{Keep: true, Quick: true}); k != "1h" || q != "none" {
		t.Error("on, both are", k, q)
	}
	ollama = false
	if k, q := ask(Settings{Keep: true, Quick: true}); k != nil || q != nil {
		t.Error("another program might refuse them", k, q)
	}
}
