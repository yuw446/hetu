package main

// A saved conversation that got long. Claude Code sums the earlier part of it up when it's full, and Hetu can ask for that sooner. It says so in lines of its own,
// and goes on in the same run. Only the numbers leave this computer: the summary stays in the conversation's file.

// sumsFrom is the smallest size the program takes. It sums up what's over about two thirds of it, before it answers.
const sumsFrom = "100k"

// agentTokens is what a request to Claude used, as its API says it.
type agentTokens struct {
	In    int `json:"input_tokens"`
	Made  int `json:"cache_creation_input_tokens"`
	Read  int `json:"cache_read_input_tokens"`
	Wrote int `json:"output_tokens"`
}

// agentSummed is what the program's own lines say of it: "status" as it begins and when it failed, and "compact_boundary" once it's done.
type agentSummed struct {
	Status   string
	Compact  string `json:"compact_result"`
	Boundary struct {
		Before int `json:"pre_tokens"`
		After  int `json:"post_tokens"`
	} `json:"compact_metadata"`
}

type agentSums struct {
	say   func(said)
	going bool
	held  int // how many tokens the conversation takes, as the last request says
}

func (s *agentSums) takes(u agentTokens) {
	if n := u.In + u.Made + u.Read; s != nil && n > 0 {
		s.held = n
	}
}

// hear takes a line of the program's own. It says more than once that it's still at it.
func (s *agentSums) hear(d agentLine) {
	switch {
	case s == nil || s.say == nil:
	case d.Subtype == "status" && d.Status == "compacting" && !s.going:
		s.going = true
		s.say(said{Sums: "begins"})
	case d.Subtype == "status" && d.Compact == "failed" && s.going:
		s.going = false
		s.say(said{Sums: "failed"})
	case d.Subtype == "compact_boundary":
		s.going = false
		s.say(said{Sums: "done", From: max(d.Boundary.Before, 0), To: max(d.Boundary.After, 0)})
	}
}
