package main

import (
	"os"
	"syscall"
	"unsafe"
)

var (
	screenState    = shell32.NewProc("SHQueryUserNotificationState")
	fromDescriptor = syscall.NewLazyDLL("advapi32.dll").NewProc("ConvertStringSecurityDescriptorToSecurityDescriptorW")
	localFree      = kernel32.NewProc("LocalFree")
)

// gameHere: whether something fills the whole screen, such as a game or a talk. It says no more than that. When Windows doesn't say, it counts as yes.
func gameHere() bool {
	const busy, game, talk = 2, 3, 4 // QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN, QUNS_PRESENTATION_MODE
	var state uint32
	if failed, _, _ := screenState.Call(uintptr(unsafe.Pointer(&state))); failed != 0 {
		return true
	}
	return state == busy || state == game || state == talk
}

// cardLoadHere is how much of the last moment the NVIDIA card worked.
func cardLoadHere() (float64, bool) {
	card := findCard()
	defer card.done()
	return card.load()
}

// ownFolder makes a folder that only this account and Windows itself may open, whatever the folder around it allows.
func ownFolder(dir string) error {
	token, err := syscall.OpenCurrentProcessToken()
	if err != nil {
		return err
	}
	defer token.Close()
	user, err := token.GetTokenUser()
	if err != nil {
		return err
	}
	sid, err := user.User.Sid.String()
	if err != nil {
		return err
	}
	words, err := syscall.UTF16PtrFromString("D:P(A;OICI;FA;;;" + sid + ")(A;OICI;FA;;;SY)")
	if err != nil {
		return err
	}
	var descriptor uintptr
	if ok, _, err := fromDescriptor.Call(uintptr(unsafe.Pointer(words)), 1, uintptr(unsafe.Pointer(&descriptor)), 0); ok == 0 {
		return err
	}
	defer localFree.Call(descriptor)
	at, err := syscall.UTF16PtrFromString(dir)
	if err != nil {
		return err
	}
	may := syscall.SecurityAttributes{SecurityDescriptor: descriptor}
	may.Length = uint32(unsafe.Sizeof(may))
	if err := syscall.CreateDirectory(at, &may); err != nil {
		return &os.PathError{Op: "mkdir", Path: dir, Err: err}
	}
	return nil
}
