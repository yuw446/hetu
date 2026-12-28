package win

import (
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

// Windows' own functions, called without a library in between.

var (
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	user32   = syscall.NewLazyDLL("user32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	gdi32    = syscall.NewLazyDLL("gdi32.dll")
	advapi32 = syscall.NewLazyDLL("advapi32.dll")
	ole32    = syscall.NewLazyDLL("ole32.dll")
	comctl32 = syscall.NewLazyDLL("comctl32.dll")
	comdlg32 = syscall.NewLazyDLL("comdlg32.dll")
	uxtheme  = syscall.NewLazyDLL("uxtheme.dll")
	dwmapi   = syscall.NewLazyDLL("dwmapi.dll")

	processFile     = kernel32.NewProc("QueryFullProcessImageNameW")
	createMutex     = kernel32.NewProc("CreateMutexW")
	createJob       = kernel32.NewProc("CreateJobObjectW")
	assignToJob     = kernel32.NewProc("AssignProcessToJobObject")
	terminateJob    = kernel32.NewProc("TerminateJobObject")
	getModuleHandle = kernel32.NewProc("GetModuleHandleW")
	getProcAddress  = kernel32.NewProc("GetProcAddress")
	loadLibraryEx   = kernel32.NewProc("LoadLibraryExW")
	globalAlloc     = kernel32.NewProc("GlobalAlloc")
	globalLock      = kernel32.NewProc("GlobalLock")
	globalUnlock    = kernel32.NewProc("GlobalUnlock")

	registerClass     = user32.NewProc("RegisterClassExW")
	createWindow      = user32.NewProc("CreateWindowExW")
	destroyWindow     = user32.NewProc("DestroyWindow")
	defWindowProc     = user32.NewProc("DefWindowProcW")
	getMessage        = user32.NewProc("GetMessageW")
	translateMessage  = user32.NewProc("TranslateMessage")
	dispatchMessage   = user32.NewProc("DispatchMessageW")
	postMessage       = user32.NewProc("PostMessageW")
	sendMessage       = user32.NewProc("SendMessageW")
	postQuit          = user32.NewProc("PostQuitMessage")
	findWindow        = user32.NewProc("FindWindowW")
	windowThread      = user32.NewProc("GetWindowThreadProcessId")
	postToThread      = user32.NewProc("PostThreadMessageW")
	openClipboard     = user32.NewProc("OpenClipboard")
	emptyClipboard    = user32.NewProc("EmptyClipboard")
	setClipboard      = user32.NewProc("SetClipboardData")
	closeClipboard    = user32.NewProc("CloseClipboard")
	registerMessage   = user32.NewProc("RegisterWindowMessageW")
	allowForeground   = user32.NewProc("AllowSetForegroundWindow")
	setForeground     = user32.NewProc("SetForegroundWindow")
	showWindow        = user32.NewProc("ShowWindow")
	setWindowPos      = user32.NewProc("SetWindowPos")
	getClientRect     = user32.NewProc("GetClientRect")
	getWindowRect     = user32.NewProc("GetWindowRect")
	getDpiForSystem   = user32.NewProc("GetDpiForSystem")
	getDpiForWindow   = user32.NewProc("GetDpiForWindow")
	flashWindow       = user32.NewProc("FlashWindowEx")
	enableWindow      = user32.NewProc("EnableWindow")
	setTimer          = user32.NewProc("SetTimer")
	getForeground     = user32.NewProc("GetForegroundWindow")
	monitorFromPoint  = user32.NewProc("MonitorFromPoint")
	getMonitorInfo    = user32.NewProc("GetMonitorInfoW")
	adjustRect        = user32.NewProc("AdjustWindowRectExForDpi")
	getSystemMetrics  = user32.NewProc("GetSystemMetrics")
	loadImage         = user32.NewProc("LoadImageW")
	loadCursor        = user32.NewProc("LoadCursorW")
	getCursorPos      = user32.NewProc("GetCursorPos")
	createPopupMenu   = user32.NewProc("CreatePopupMenu")
	appendMenu        = user32.NewProc("AppendMenuW")
	setMenuItemBitmap = user32.NewProc("SetMenuItemInfoW")
	trackPopupMenu    = user32.NewProc("TrackPopupMenuEx")
	destroyMenu       = user32.NewProc("DestroyMenu")
	dialogBox         = user32.NewProc("DialogBoxIndirectParamW")
	endDialog         = user32.NewProc("EndDialog")
	getDlgItem        = user32.NewProc("GetDlgItem")
	getDlgItemText    = user32.NewProc("GetDlgItemTextW")

	notifyIcon   = shell32.NewProc("Shell_NotifyIconW")
	shellExecute = shell32.NewProc("ShellExecuteW")

	createDIBSection = gdi32.NewProc("CreateDIBSection")
	deleteObject     = gdi32.NewProc("DeleteObject")
	createFont       = gdi32.NewProc("CreateFontW")

	getTokenInformation = advapi32.NewProc("GetTokenInformation")
	regGetValue         = advapi32.NewProc("RegGetValueW")
	regSetKeyValue      = advapi32.NewProc("RegSetKeyValueW")
	regDeleteKeyValue   = advapi32.NewProc("RegDeleteKeyValueW")
	regDeleteTree       = advapi32.NewProc("RegDeleteTreeW")

	coInitialize = ole32.NewProc("CoInitializeEx")
	coCreate     = ole32.NewProc("CoCreateInstance")
	coFree       = ole32.NewProc("CoTaskMemFree")

	taskDialog      = comctl32.NewProc("TaskDialogIndirect")
	getOpenFileName = comdlg32.NewProc("GetOpenFileNameW")
	dwmSetAttribute = dwmapi.NewProc("DwmSetWindowAttribute")
)

// The first start is from Downloads, where any website may have left a library with the name of one of Windows'. So before anything else, only
// Windows' own folder counts. (Go's own libraries are asked for that way already.)
func init() {
	const system32 = 0x800 // LOAD_LIBRARY_SEARCH_SYSTEM32
	_, _, _ = kernel32.NewProc("SetDefaultDllDirectories").Call(system32)
	runtime.LockOSThread() // windows belong to the thread that made them
}

type point struct{ X, Y int32 }
type rect struct{ Left, Top, Right, Bottom int32 }
type guid = syscall.GUID
type monitorInfo struct {
	Size      uint32
	All, Work rect
	Flags     uint32
}

type flashInfo struct {
	Size         uint32
	Window       uintptr
	Flags        uint32
	Count, Every uint32
}

// onTop puts a window over every other, whichever app is in use. Without noActivate Windows ignores topmost for the window in use: see the remarks on
// SetWindowPos. Its owner stays where it is.
func onTop(h uintptr) {
	const topmost, noSize, noMove, noActivate, noOwner = ^uintptr(0), 0x1, 0x2, 0x10, 0x200
	_, _, _ = setWindowPos.Call(h, topmost, 0, 0, 0, 0, noSize|noMove|noActivate|noOwner)
}

// flash lets a window's button in the taskbar blink until the window is in front. Windows doesn't always let an app take the keyboard from another.
func flash(h uintptr) {
	const all, untilFront = 0x3, 0xC
	f := flashInfo{Window: h, Flags: all | untilFront}
	f.Size = uint32(unsafe.Sizeof(f))
	_, _, _ = flashWindow.Call(uintptr(unsafe.Pointer(&f)))
}

// utf gives a text as Windows wants it. A zero in it would end it early, so there is none.
func utf(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(strings.ReplaceAll(s, "\x00", " "))
	return p
}

// textAt reads a text that Windows made.
func textAt(p *uint16) string {
	if p == nil {
		return ""
	}
	n := 0
	for *(*uint16)(unsafe.Add(unsafe.Pointer(p), n*2)) != 0 {
		n++
	}
	return syscall.UTF16ToString(unsafe.Slice(p, n))
}

// twice keeps an “&” in a menu or on a button from making the letter after it a key.
func twice(s string) string { return strings.ReplaceAll(s, "&", "&&") }

func module() uintptr {
	h, _, _ := getModuleHandle.Call(0)
	return h
}

// asAdministrator: whether someone chose to start it so. What it starts would have those rights too.
func asAdministrator() bool {
	t, err := syscall.OpenCurrentProcessToken()
	if err != nil {
		return false
	}
	defer t.Close()
	var kind, size uint32
	const elevationType, full = 18, 2
	ok, _, _ := getTokenInformation.Call(uintptr(t), elevationType, uintptr(unsafe.Pointer(&kind)), 4, uintptr(unsafe.Pointer(&size)))
	return ok != 0 && kind == full
}
