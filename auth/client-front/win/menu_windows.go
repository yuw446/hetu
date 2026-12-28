package win

import (
	"strconv"
	"sync"
	"syscall"
	"unsafe"

	"hetu-client-front"
)

// A menu, for the icon and for the options where the Settings window can't be shown.

type pressed struct {
	do      string
	value   int
	n       int    // of the drawing, for a row
	counted string // a number's title: it has to be typed
}

type menu struct {
	h    uintptr
	all  *[]pressed
	dots bool
	grey bool // what can't be pressed is grey. Otherwise it looks like the other lines
}

func newMenu() menu {
	followDark()
	h, _, _ := createPopupMenu.Call()
	return menu{h: h, all: &[]pressed{}}
}

func (m menu) line() { _, _, _ = appendMenu.Call(m.h, 0x800, 0, 0) }

// followDark lets menus be dark where Windows' apps are. The two functions have only numbers, no names, since Windows 10 of 2019; many programs use
// them, and Windows' own menu follows no other way. Where they aren't, the menu stays light.
var followDark = sync.OnceFunc(func() {
	build, _ := readText(localMachine, `SOFTWARE\Microsoft\Windows NT\CurrentVersion`, "CurrentBuildNumber")
	const preferredMode, flushMenus, allowDark = 135, 136, 1
	if n, _ := strconv.Atoi(build); n < 18362 || uxtheme.Load() != nil { // number 135 meant something else before
		return
	}
	mode, _, _ := getProcAddress.Call(uxtheme.Handle(), preferredMode)
	flush, _, _ := getProcAddress.Call(uxtheme.Handle(), flushMenus)
	if mode != 0 && flush != 0 {
		_, _, _ = syscall.SyscallN(mode, allowDark)
		_, _, _ = syscall.SyscallN(flush)
	}
})

// add puts a line in. One with nothing to do can't be pressed.
func (m menu) add(title, do string, n int, dot string, checked bool) *pressed {
	*m.all = append(*m.all, pressed{do: do, value: -1, n: n})
	id, flags := uintptr(len(*m.all)), uintptr(0)
	if do == "" {
		flags |= 2
		if m.grey {
			flags |= 1
		}
	}
	if checked {
		flags |= 8
	}
	_, _, _ = appendMenu.Call(m.h, flags, id, uintptr(unsafe.Pointer(utf(twice(title)))))
	if dot != "" {
		info := itemInfo{Mask: 0x80, Bitmap: dotOf(dot)}
		info.Size = uint32(unsafe.Sizeof(info))
		_, _, _ = setMenuItemBitmap.Call(m.h, id, 0, uintptr(unsafe.Pointer(&info)))
	}
	return &(*m.all)[id-1]
}

func (m menu) sub(title string) menu {
	h, _, _ := createPopupMenu.Call()
	_, _, _ = appendMenu.Call(m.h, 0x10, h, uintptr(unsafe.Pointer(utf(twice(title)))))
	return menu{h: h, all: m.all}
}

// track shows it at the pointer and waits for a press.
func (m menu) track(hwnd uintptr) (pressed, bool) {
	defer destroyMenu.Call(m.h) // with what is in it
	var at point
	_, _, _ = getCursorPos.Call(uintptr(unsafe.Pointer(&at)))
	_, _, _ = setForeground.Call(hwnd) // or it stays open when someone presses elsewhere
	const giveBack, bottom, right = 0x100, 0x20, 0x2
	got, _, _ := trackPopupMenu.Call(m.h, giveBack|bottom|right, uintptr(at.X), uintptr(at.Y), hwnd, 0)
	_, _, _ = postMessage.Call(hwnd, 0, 0, 0)
	if got == 0 || int(got) > len(*m.all) {
		return pressed{}, false
	}
	return (*m.all)[got-1], true
}

// options is the Settings window as a menu, for a PC without WebView2: the same rows.
func (m menu) options(p front.Page) {
	for _, g := range p.Groups {
		s := m.sub(g.Name)
		for i, part := range g.Parts {
			if i > 0 {
				s.line()
			}
			s.add(part.Title, "", 0, "", false)
			s.rows(part.Rows, p.N)
		}
	}
}

func (m menu) rows(all []front.Row, n int) {
	for _, r := range all {
		text := r.Title
		if r.Kind == "number" {
			text += ": " + itoa(r.Value) + " " + r.Unit
		} else if r.Right != "" {
			text += "\t" + r.Right
		}
		if len(r.Inside)+len(r.Choices) > 0 {
			s := m.sub(text)
			if r.Do != "" {
				s.add(r.Title, r.Do, n, "", r.Checked)
			}
			s.rows(r.Choices, n)
			s.rows(r.Inside, n)
			continue
		}
		if r.Icon == "trash" && r.Kind == "words" {
			text = "Remove " + text
		}
		x := m.add(text, r.Do, n, "", r.Checked)
		if r.Kind == "number" {
			x.counted, x.value = r.Title, r.Value
		}
		if r.Warn && r.Note != "" {
			m.add(r.Note, "", n, "orange", false)
		}
	}
}

type itemInfo struct {
	Size, Mask, Type, State, ID uint32
	Sub, On, Off, Data          uintptr
	Text                        *uint16
	Count                       uint32
	Bitmap                      uintptr
}

// dotOf draws a dot, once for each colour.
func dotOf(colour string) uintptr {
	if h := it.dots[colour]; h != 0 {
		return h
	}
	rgb := map[string][3]float64{"green": {0x2e, 0x9e, 0x5b}, "blue": {0x2f, 0x7d, 0xd6}, "orange": {0xe0, 0x7a, 0x1f}}[colour]
	if rgb == [3]float64{} {
		rgb = [3]float64{0x8a, 0x8a, 0x8a}
	}
	size := int(metric(71)) // SM_CXMENUCHECK
	if size < 8 {
		size = 16
	}
	head := struct {
		Size         uint32
		Wide, High   int32
		Planes, Bits uint16
		Rest         [6]uint32
	}{Size: 40, Wide: int32(size), High: int32(-size), Planes: 1, Bits: 32}
	var bits unsafe.Pointer
	h, _, _ := createDIBSection.Call(0, uintptr(unsafe.Pointer(&head)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if h == 0 || bits == nil {
		return 0
	}
	pixels, mid, r := unsafe.Slice((*[4]byte)(bits), size*size), float64(size-1)/2, float64(size)/4
	for i := range pixels {
		x, y := float64(i%size)-mid, float64(i/size)-mid
		full := min(1, max(0, (r+.5)*(r+.5)-(x*x+y*y))/(2*r)) // soft at its edge
		for c := range 3 {
			pixels[i][2-c] = byte(rgb[c]*full + .5)
		}
		pixels[i][3] = byte(255*full + .5)
	}
	if it.dots == nil {
		it.dots = map[string]uintptr{}
	}
	it.dots[colour] = h
	return h
}
