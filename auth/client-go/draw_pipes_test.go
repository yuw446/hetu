package main

import (
	"bufio"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Started by the test below in a browser's place: it sends back what it hears, on the pipes that a browser is given. Only on Windows is it told which.
func init() {
	if os.Getenv("DRAW_ECHO") == "" {
		return
	}
	in, out := uintptr(3), uintptr(4)
	for _, a := range os.Args {
		if two, ok := strings.CutPrefix(a, "--remote-debugging-io-pipes="); ok {
			x, y, _ := strings.Cut(two, ",")
			n, _ := strconv.ParseUint(x, 10, 64)
			m, _ := strconv.ParseUint(y, 10, 64)
			in, out = uintptr(n), uintptr(m)
		}
	}
	text, _ := bufio.NewReader(os.NewFile(in, "in")).ReadString(0)
	_, _ = os.NewFile(out, "out").WriteString(text)
	os.Exit(0)
}

// It has to run on Windows as well: GOOS=windows go test -c -o x.exe . and there x.exe -test.run StartPiped. The way a program is started there is its own.
func TestStartPiped(t *testing.T) {
	t.Setenv("DRAW_ECHO", "1")
	me, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	c := &chrome{}
	out, release, err := startPiped(c, me, []string{"about:blank"})
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	late := time.AfterFunc(20*time.Second, func() { _ = c.cmd.Process.Kill() })
	defer late.Stop()
	if _, err := c.in.WriteString("hello\x00"); err != nil {
		t.Fatal(err)
	}
	if text, err := bufio.NewReader(out).ReadString(0); text != "hello\x00" {
		t.Fatalf("got %q, %v", text, err)
	}
	_ = c.cmd.Wait()
}
