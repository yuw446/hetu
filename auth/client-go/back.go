package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// What was changed in the copies of boards while there was no internet, on its way back to Hetu. The offline program (../home/work.js) writes a file for
// each board, and this hands it in as it is, without reading it. On Hetu it waits for a yes, so nothing sent here changes a board.

const (
	maxBack     = 4 << 20 // of a file
	maxPacked   = 4 << 20 // on its way
	maxBackTime = 3 * time.Minute
)

// handedIn is what Hetu said about the last file of a board: Took is false when it refused that one for good.
type handedIn struct {
	Sum  string
	Took bool
}

func backFiles(home string) (dir, notes string) {
	return filepath.Join(home, "back"), filepath.Join(home, "back.json")
}

// readBack is the file of one board, or nil when there's none that can be sent.
func readBack(file string) []byte {
	info, err := os.Lstat(file)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxBack || !mine(info) {
		return nil
	}
	f, err := os.Open(file)
	if err != nil {
		return nil
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxBack+1))
	if err != nil || len(b) > maxBack {
		return nil
	}
	return b
}

func readNotes(file string) map[string]handedIn {
	notes := map[string]handedIn{}
	if b, err := os.ReadFile(file); err == nil {
		_ = json.Unmarshal(b, &notes) // unreadable: all are sent again, and Hetu knows them
	}
	if notes == nil {
		notes = map[string]handedIn{}
	}
	return notes
}

// unsent is how many boards were changed here in a way that Hetu doesn't have yet.
func unsent() int {
	home, err := homeDir()
	if err != nil {
		return 0
	}
	dir, file := backFiles(home)
	notes, n := readNotes(file), 0
	files, _ := filepath.Glob(filepath.Join(dir, "*.json"))
	for _, f := range files {
		if b := readBack(f); b != nil {
			if had := notes[strings.TrimSuffix(filepath.Base(f), ".json")]; !had.Took || had.Sum != backSum(b) {
				n++
			}
		}
	}
	return n
}

func backSum(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// handIn sends what is new, one board at a time, so that a large one doesn't hold up the rest for long. One that Hetu couldn't take just now
// comes after the others the next time. list: the boards kept here, as Hetu just said.
func (c *client) handIn(list []struct{ ID, Stamp string }) {
	home, err := homeDir()
	if err != nil {
		return
	}
	dir, file := backFiles(home)
	notes, listed := readNotes(file), map[string]bool{}
	was, _ := json.Marshal(notes)
	var first, last []string
	for _, x := range list {
		low := strings.ToLower(x.ID)
		if !boardID.MatchString(x.ID) || listed[low] {
			continue
		}
		listed[low] = true
		if c.kept.late[x.ID] {
			last = append(last, x.ID)
		} else {
			first = append(first, x.ID)
		}
	}
	for id := range notes {
		if !listed[strings.ToLower(id)] {
			delete(notes, id)
		}
	}
	c.kept.late = map[string]bool{}
	for _, id := range last {
		c.kept.late[id] = true
	}
	took := false
	for _, id := range append(first, last...) {
		method, sum, packed := c.toHandIn(dir, id, notes)
		if method == "" {
			delete(c.kept.late, id)
			continue
		}
		if took && method == http.MethodPut { // one was sent just now
			c.kept.soon()
			break
		}
		status := http.StatusRequestEntityTooLarge
		if len(packed) <= maxPacked {
			status = c.back(method, id, packed)
		}
		if status == http.StatusUnauthorized {
			c.end(errRemoved)
			return
		}
		forGood := status >= 400 && status < 500 && status != http.StatusNotFound && status != http.StatusRequestTimeout && status != http.StatusTooManyRequests
		if c.kept.late[id] = false; status != http.StatusOK && !forGood && (method == http.MethodPut || status != http.StatusNotFound) {
			c.kept.late[id] = true
			if status == 0 { // Hetu can't be reached, or not in time
				break
			}
			continue
		}
		if method == http.MethodDelete {
			delete(notes, id)
			continue
		}
		if took = status == http.StatusOK; !took {
			c.log("Hetu can’t take the changes to a board that were made here offline (%d).", status)
		}
		notes[id] = handedIn{sum, took} // not this file again, only a changed one
	}
	if b, err := json.Marshal(notes); err == nil && !bytes.Equal(b, was) && c.keeps() {
		_ = write(file, b)
	}
}

// toHandIn is what Hetu has to hear about a board: PUT with its file, DELETE when that was dropped here, or nothing.
func (c *client) toHandIn(dir, id string, notes map[string]handedIn) (method, sum string, packed []byte) {
	had, sent := notes[id]
	at := filepath.Join(dir, id+".json")
	if _, err := os.Lstat(at); errors.Is(err, fs.ErrNotExist) {
		// Dropped here, or brought in already, which this changes nothing about.
		if sent && had.Took {
			return http.MethodDelete, "", nil
		}
		delete(notes, id)
		return "", "", nil
	}
	b := readBack(at)
	if b == nil {
		return "", "", nil
	}
	if sum = backSum(b); sent && had.Sum == sum {
		return "", "", nil
	}
	return http.MethodPut, sum, pack(b)
}

func pack(b []byte) []byte {
	var out bytes.Buffer
	z := gzip.NewWriter(&out)
	_, _ = z.Write(b)
	_ = z.Close()
	return out.Bytes()
}

// back is one request about a board's changes. It answers the status, or 0 when Hetu wasn't reached.
func (c *client) back(method, id string, packed []byte) int {
	ctx, stop := context.WithTimeout(c.ctx, maxBackTime)
	defer stop()
	r, err := http.NewRequestWithContext(ctx, method, c.to.Hetu+"/desk/client/file/board/"+id, bytes.NewReader(packed))
	if err != nil {
		return 0
	}
	r.Header.Set("authorization", "Bearer "+c.to.Token)
	r.Header.Set("content-type", "application/gzip")
	a, err := hetuWeb.Do(r)
	if err != nil {
		return 0
	}
	defer a.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(a.Body, 1<<16))
	return a.StatusCode
}
