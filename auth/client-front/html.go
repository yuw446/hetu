package front

import (
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"strings"
)

//go:embed page/index.html
var pageHTML string

//go:embed page/base.css
var baseCSS string

//go:embed page/page.css
var pageCSS string

//go:embed page/page.js
var pageJS string

//go:embed page/ask.html
var askHTML string

//go:embed page/ask.css
var askCSS string

//go:embed page/ask.js
var askJS string

//go:embed page/icons.json
var pageIcons string

// HTML is the Settings window's page, and AskHTML that of a question. Each is whole: it loads nothing.
func HTML() string    { return whole(pageHTML, pageCSS, pageJS) }
func AskHTML() string { return whole(askHTML, askCSS, askJS) }

// whole puts a page together. Its own rules let it run this one script, and reach no address.
func whole(html, css, js string) string {
	js = strings.Replace(js, "/*icons*/ {}", strings.TrimSpace(pageIcons), 1)
	html = strings.NewReplacer("/*page.css*/", baseCSS+css, "/*page.js*/", js).Replace(html)
	rules := "default-src 'none'; script-src " + sumOf(html, "script") + "; style-src " + sumOf(html, "style") + "; base-uri 'none'; form-action 'none'"
	return strings.Replace(html, `<meta charset="utf-8" />`, `<meta charset="utf-8" /><meta http-equiv="content-security-policy" content="`+rules+`" />`, 1)
}

// sumOf is taken from the finished page, as the browser does: every space between the tags counts, and with a wrong sum the page stays empty.
func sumOf(html, tag string) string {
	_, rest, _ := strings.Cut(html, "<"+tag+">")
	text, _, _ := strings.Cut(rest, "</"+tag+">")
	s := sha256.Sum256([]byte(text))
	return "'sha256-" + base64.StdEncoding.EncodeToString(s[:]) + "'"
}
