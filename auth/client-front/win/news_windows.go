package win

import (
	"syscall"
	"unsafe"
)

// Notify shows a notification from the icon by the clock. Windows keeps it for the notification centre, and holds it back in quiet time.
func (a *app) Notify(asks bool, title, words, link string) {
	if a.large == 0 {
		a.large = icon(1, metric(11))
	}
	d := notifyData{Hwnd: a.hwnd, ID: 1, Flags: 0x10, InfoFlags: 4 | 0x20 | 0x80, BalloonIcon: a.large} // our own icon, large, and nothing in quiet time
	d.Size = uint32(unsafe.Sizeof(d))
	put := func(to []uint16, text string) {
		from := syscall.StringToUTF16(text)
		copy(to[:len(to)-1], from)
	}
	put(d.InfoTitle[:], title)
	put(d.Info[:], words)
	a.newsLink, a.newsAsks = link, asks
	_, _, _ = notifyIcon.Call(1, uintptr(unsafe.Pointer(&d)))
}

// Unnotify takes the last one away, if it was a question's: an empty text does that.
func (a *app) Unnotify() {
	if a.newsAsks {
		a.Notify(false, "", "", a.newsLink)
	}
}

// MayNotify: Windows doesn't ask.
func (a *app) MayNotify() {}
