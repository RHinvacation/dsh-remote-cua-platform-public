// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// DSH Remote CUA Bridge - Windows 安装程序
// 原生 Win32 GUI + 静默安装模式；施工时嵌入压缩后的 dsh-cua-bridge.exe。
// 构建：见同目录 build.ps1（需要 Go 1.21+ 与 dsh-cua-bridge.exe）。
package main

import (
	"bytes"
	"compress/gzip"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

//go:embed payload/dsh-cua-bridge.exe.gz
var bridgeGz []byte

const (
	appTitle       = "DSH Remote CUA Bridge 安装程序"
	appVersion     = "1.0.1"
	defaultDirName = "DSH-CUA"
	runKeyValue    = "DSH Remote CUA Bridge"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	gdi32    = syscall.NewLazyDLL("gdi32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	advapi32 = syscall.NewLazyDLL("advapi32.dll")

	pRegisterClassExW  = user32.NewProc("RegisterClassExW")
	pCreateWindowExW   = user32.NewProc("CreateWindowExW")
	pShowWindow        = user32.NewProc("ShowWindow")
	pUpdateWindow      = user32.NewProc("UpdateWindow")
	pGetMessageW       = user32.NewProc("GetMessageW")
	pTranslateMessage  = user32.NewProc("TranslateMessage")
	pDispatchMessageW  = user32.NewProc("DispatchMessageW")
	pDefWindowProcW    = user32.NewProc("DefWindowProcW")
	pPostQuitMessage   = user32.NewProc("PostQuitMessage")
	pDestroyWindow     = user32.NewProc("DestroyWindow")
	pSendMessageW      = user32.NewProc("SendMessageW")
	pGetWindowTextW    = user32.NewProc("GetWindowTextW")
	pSetWindowTextW    = user32.NewProc("SetWindowTextW")
	pEnableWindow      = user32.NewProc("EnableWindow")
	pGetSystemMetrics  = user32.NewProc("GetSystemMetrics")
	pMessageBoxW       = user32.NewProc("MessageBoxW")
	pLoadCursorW       = user32.NewProc("LoadCursorW")
	pSetFocus          = user32.NewProc("SetFocus")
	pLoadIconW         = user32.NewProc("LoadIconW")
	pGetModuleHandleW  = kernel32.NewProc("GetModuleHandleW")
	pFreeConsole       = kernel32.NewProc("FreeConsole")
	pCreateSolidBrush  = gdi32.NewProc("CreateSolidBrush")
	pCreateFontW       = gdi32.NewProc("CreateFontW")
	pSetBkMode         = gdi32.NewProc("SetBkMode")
	pShellExecuteW     = shell32.NewProc("ShellExecuteW")
	pIsUserAnAdmin     = shell32.NewProc("IsUserAnAdmin")
	pSetConsoleOutputCP = kernel32.NewProc("SetConsoleOutputCP")

	pCreateToolhelp32Snapshot = kernel32.NewProc("CreateToolhelp32Snapshot")
	pProcess32FirstW          = kernel32.NewProc("Process32FirstW")
	pProcess32NextW           = kernel32.NewProc("Process32NextW")
	pOpenProcess              = kernel32.NewProc("OpenProcess")
	pQueryFullProcessImageNameW = kernel32.NewProc("QueryFullProcessImageNameW")
	pTerminateProcess         = kernel32.NewProc("TerminateProcess")
	pCloseHandle              = kernel32.NewProc("CloseHandle")
)

const (
	WM_DESTROY   = 0x0002
	WM_SETFONT   = 0x0030
	WM_COMMAND   = 0x0111
	WM_CTLCOLORSTATIC = 0x0138
	WM_CLOSE     = 0x0010
	EM_SETCUEBANNER = 0x1501

	WS_OVERLAPPED   = 0x00000000
	WS_CAPTION      = 0x00C00000
	WS_SYSMENU      = 0x00080000
	WS_MINIMIZEBOX  = 0x00020000
	WS_CHILD        = 0x40000000
	WS_VISIBLE      = 0x10000000
	WS_TABSTOP      = 0x00010000
	WS_EX_CLIENTEDGE = 0x00000200
	WS_EX_DLGMODALFRAME = 0x00000001

	ES_AUTOHSCROLL = 0x0080
	ES_PASSWORD    = 0x0020
	ES_READONLY    = 0x0800
	BS_DEFPUSHBUTTON = 0x0001
	BS_PUSHBUTTON    = 0x0000
	BS_AUTOCHECKBOX  = 0x0003

	SW_SHOWNORMAL = 1
	SW_SHOW       = 5
	SW_HIDE       = 0

	MB_OK              = 0x00000000
	MB_YESNO           = 0x00000004
	MB_ICONERROR       = 0x00000010
	MB_ICONWARNING     = 0x00000030
	MB_ICONQUESTION    = 0x00000020
	MB_ICONINFORMATION = 0x00000040
	IDYES              = 6

	IDC_INSTALL   = 101
	IDC_UNINSTALL = 102
	IDC_EXIT      = 103
	IDC_GATEWAY   = 201
	IDC_DEVICE    = 202
	IDC_TOKEN     = 203
	IDC_AUTOSTART = 204
	IDC_STATUS    = 301
)

type wndClassExW struct {
	size       uint32
	style      uint32
	wndProc    uintptr
	clsExtra   int32
	wndExtra   int32
	instance   syscall.Handle
	icon       syscall.Handle
	cursor     syscall.Handle
	background syscall.Handle
	menuName   *uint16
	className  *uint16
	iconSm     syscall.Handle
}

type msg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      struct{ x, y int32 }
}

type processEntry32W struct {
	size            uint32
	usage           uint32
	processID       uint32
	defaultHeapID   uintptr
	moduleID        uint32
	threads         uint32
	parentProcessID uint32
	priClassBase    int32
	flags           uint32
	exeFile         [260]uint16
}

type options struct {
	gateway, device, token, installDir string
	noAutostart, noStart               bool
	silent, uninstall                  bool
}

var (
	opts        options
	hwndMain    uintptr
	hwndGateway uintptr
	hwndDevice  uintptr
	hwndToken   uintptr
	hwndAuto    uintptr
	hwndStatus  uintptr
	hwndInstall uintptr
	hwndUninst  uintptr
	hwndExit    uintptr
	fontTitle   uintptr
	fontNormal  uintptr
	fontSmall   uintptr
	fontButton  uintptr
	busy        bool
	bgBrush     uintptr
)

func h(s string) uintptr {
	p, _ := syscall.UTF16PtrFromString(s)
	return uintptr(unsafe.Pointer(p))
}

func u16(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(s)
	return p
}

func rgb(r, g, b byte) uint32 { return uint32(r) | uint32(g)<<8 | uint32(b)<<16 }

func isAdmin() bool {
	r, _, _ := pIsUserAnAdmin.Call()
	return r != 0
}

func messageBox(title, text string, flags uint32) int {
	r, _, _ := pMessageBoxW.Call(hwndMain, h(text), h(title), uintptr(flags))
	return int(r)
}

func setText(hwnd uintptr, text string) {
	pSetWindowTextW.Call(hwnd, h(text))
}

func getText(hwnd uintptr) string {
	buf := make([]uint16, 2048)
	r, _, _ := pGetWindowTextW.Call(hwnd, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	return strings.TrimSpace(syscall.UTF16ToString(buf[:r]))
}

func getEnvOr(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func defaultInstallDir() string {
	if p := os.Getenv("ProgramData"); p != "" {
		return filepath.Join(p, defaultDirName)
	}
	if p := os.Getenv("ALLUSERSPROFILE"); p != "" {
		return filepath.Join(p, defaultDirName)
	}
	return `C:\ProgramData\DSH-CUA`
}

func parseArgs(args []string) options {
	o := options{gateway: strings.TrimSpace(os.Getenv("DSH_GATEWAY")), device: strings.TrimSpace(os.Getenv("DSH_DEVICE")), token: strings.TrimSpace(os.Getenv("DSH_TOKEN")), installDir: defaultInstallDir()}
	for i := 0; i < len(args); i++ {
		a := args[i]
		next := func() string {
			if i+1 < len(args) { i++; return args[i] }
			return ""
		}
		switch {
		case a == "--silent" || a == "/S" || a == "-silent":
			o.silent = true
		case a == "--uninstall" || a == "/uninstall":
			o.uninstall = true
		case a == "--no-autostart":
			o.noAutostart = true
		case a == "--no-start":
			o.noStart = true
		case a == "--gateway":
			o.gateway = strings.TrimSpace(next())
		case strings.HasPrefix(a, "--gateway="):
			o.gateway = strings.TrimSpace(strings.TrimPrefix(a, "--gateway="))
		case a == "--device":
			o.device = strings.TrimSpace(next())
		case strings.HasPrefix(a, "--device="):
			o.device = strings.TrimSpace(strings.TrimPrefix(a, "--device="))
		case a == "--token":
			o.token = strings.TrimSpace(next())
		case strings.HasPrefix(a, "--token="):
			o.token = strings.TrimSpace(strings.TrimPrefix(a, "--token="))
		case a == "--install-dir":
			o.installDir = strings.TrimSpace(next())
		case strings.HasPrefix(a, "--install-dir="):
			o.installDir = strings.TrimSpace(strings.TrimPrefix(a, "--install-dir="))
		}
	}
	if o.installDir == "" { o.installDir = defaultInstallDir() }
	return o
}

func validate(o options) error {
	if strings.TrimSpace(o.gateway) == "" || strings.TrimSpace(o.device) == "" || strings.TrimSpace(o.token) == "" {
		return errors.New("请填写完整的网关地址、设备 ID 和配对 token")
	}
	g := strings.ToLower(o.gateway)
	if !strings.HasPrefix(g, "wss://") && !strings.HasPrefix(g, "ws://") {
		return errors.New("网关地址必须以 wss:// 开头（本地调试可为 ws://）")
	}
	for _, r := range o.device {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '.' || r == '_' || r == '-') {
			return errors.New("设备 ID 只能包含字母、数字、点、下划线、短横线")
		}
	}
	return nil
}

func fileExists(p string) bool { _, err := os.Stat(p); return err == nil }

// 查找由指定 exe 路径启动的 dsh-cua-bridge 进程，避免误杀其他目录的 Bridge。
func pidsByExePath(exePath string) []uint32 {
	var out []uint32
	const snapProc = 0x00000002
	snap, _, _ := pCreateToolhelp32Snapshot.Call(snapProc, 0)
	if snap == 0 || snap == ^uintptr(0) { return out }
	defer pCloseHandle.Call(snap)
	var pe processEntry32W
	pe.size = uint32(unsafe.Sizeof(pe))
	r, _, _ := pProcess32FirstW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	for r != 0 {
		name := syscall.UTF16ToString(pe.exeFile[:])
		if strings.EqualFold(name, "dsh-cua-bridge.exe") {
			ph, _, _ := pOpenProcess.Call(0x1000, 0, uintptr(pe.processID)) // PROCESS_QUERY_LIMITED_INFORMATION
			if ph != 0 {
				buf := make([]uint16, 1024)
				n := uint32(len(buf))
				ok, _, _ := pQueryFullProcessImageNameW.Call(ph, 0, uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&n)))
				pCloseHandle.Call(ph)
				if ok != 0 && strings.EqualFold(syscall.UTF16ToString(buf[:n]), exePath) {
					out = append(out, pe.processID)
				}
			}
		}
		r, _, _ = pProcess32NextW.Call(snap, uintptr(unsafe.Pointer(&pe)))
	}
	return out
}

func stopBridgeProcesses(exePath string) {
	for _, pid := range pidsByExePath(exePath) {
		ph, _, _ := pOpenProcess.Call(0x0001, 0, uintptr(pid)) // PROCESS_TERMINATE
		if ph != 0 {
			pTerminateProcess.Call(ph, 1)
			pCloseHandle.Call(ph)
		}
	}
	// 给进程句柄释放留一点时间
	for i := 0; i < 10; i++ {
		if len(pidsByExePath(exePath)) == 0 { break }
		sleepMS(100)
	}
}

func sleepMS(ms int) {
	kernel32.NewProc("Sleep").Call(uintptr(ms))
}

func writeBridgeExe(exePath string) error {
	r, err := gzip.NewReader(bytes.NewReader(bridgeGz))
	if err != nil { return fmt.Errorf("内置 Bridge 数据损坏：%w", err) }
	defer r.Close()
	tmp := exePath + ".new"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil { return fmt.Errorf("无法写入安装目录：%w", err) }
	_, copyErr := io.Copy(f, r)
	closeErr := f.Close()
	if copyErr != nil { os.Remove(tmp); return fmt.Errorf("释放 Bridge 程序失败：%w", copyErr) }
	if closeErr != nil { os.Remove(tmp); return fmt.Errorf("写入 Bridge 程序失败：%w", closeErr) }
	_ = os.Remove(exePath)
	if err := os.Rename(tmp, exePath); err != nil { os.Remove(tmp); return fmt.Errorf("替换 Bridge 程序失败：%w", err) }
	return nil
}

func setConfigACL(configPath string) error {
	u, err := user.Current()
	if err != nil { return err }
	// icacls 用 SID 形式授权，兼容中文/英文 Windows Server
	cmd := exec.Command("icacls.exe", configPath, "/inheritance:r", "/grant:r", "*"+u.Uid+":(F)", "*S-1-5-18:(F)", "*S-1-5-32-544:(F)")
	hideWindow(cmd)
	out, err := cmd.CombinedOutput()
	if err != nil { return fmt.Errorf("设置配置权限失败：%v (%s)", err, strings.TrimSpace(string(out))) }
	return nil
}

func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}

func install(o options) error {
	if err := validate(o); err != nil { return err }
	if requiresAdmin(o.installDir) && !isAdmin() { return errors.New("需要管理员权限：请以管理员身份运行安装程序") }
	installDir := filepath.Clean(o.installDir)
	if err := os.MkdirAll(installDir, 0o755); err != nil { return fmt.Errorf("无法创建安装目录 %s：%w", installDir, err) }
	exePath := filepath.Join(installDir, "dsh-cua-bridge.exe")
	configPath := filepath.Join(installDir, "bridge.json")

	// 仅停止安装目录内由本安装程序管理的旧 Bridge
	stopBridgeProcesses(exePath)
	if err := writeBridgeExe(exePath); err != nil { return err }

	cfg := struct {
		Gateway string `json:"gateway"`
		Device  string `json:"device"`
		Token   string `json:"token"`
	}{strings.TrimSpace(o.gateway), strings.TrimSpace(o.device), strings.TrimSpace(o.token)}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil { return err }
	data = append(data, '\n')
	if err := os.WriteFile(configPath, data, 0o600); err != nil { return fmt.Errorf("写入配置失败：%w", err) }
	_ = setConfigACL(configPath)

	example := "{\n  \"gateway\": \"wss://your-domain.example/device-gw\",\n  \"device\": \"win-server-01\",\n  \"token\": \"REPLACE_WITH_PAIRING_TOKEN_FROM_CONTROL_PANEL\"\n}\n"
	_ = os.WriteFile(filepath.Join(installDir, "bridge.example.json"), []byte(example), 0o644)
	startCmd := "@echo off\r\ncd /d \"%~dp0\"\r\nstart \"\" \"%~dp0dsh-cua-bridge.exe\" --config \"%~dp0bridge.json\"\r\n"
	_ = os.WriteFile(filepath.Join(installDir, "start-bridge.cmd"), []byte(startCmd), 0o644)

	runValue := `"` + exePath + `" --config "` + configPath + `"`
	if !o.noAutostart {
		cmd := exec.Command("reg.exe", "add", `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, "/v", runKeyValue, "/t", "REG_SZ", "/d", runValue, "/f")
		hideWindow(cmd)
		if out, err := cmd.CombinedOutput(); err != nil {
			return fmt.Errorf("设置登录自启失败：%v (%s)", err, strings.TrimSpace(string(out)))
		}
	}
	if !o.noStart {
		cmd := exec.Command(exePath, "--config", configPath)
		cmd.Dir = installDir
		hideWindow(cmd)
		if err := cmd.Start(); err != nil { return fmt.Errorf("启动 Bridge 失败：%w", err) }
		_ = cmd.Process.Release()
		sleepMS(1800)
		if len(pidsByExePath(exePath)) == 0 {
			return errors.New("Bridge 已安装但未能保持运行；请双击安装目录中的 start-bridge.cmd 查看错误")
		}
	}
	return nil
}

func uninstall(o options) error {
	if requiresAdmin(o.installDir) && !isAdmin() { return errors.New("需要管理员权限：请以管理员身份运行安装程序") }
	installDir := filepath.Clean(o.installDir)
	exePath := filepath.Join(installDir, "dsh-cua-bridge.exe")
	stopBridgeProcesses(exePath)
	cmd := exec.Command("reg.exe", "delete", `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, "/v", runKeyValue, "/f")
	hideWindow(cmd)
	_ = cmd.Run()
	removed := false
	for _, name := range []string{"dsh-cua-bridge.exe", "dsh-cua-bridge.exe.new", "bridge.json", "bridge.example.json", "start-bridge.cmd"} {
		p := filepath.Join(installDir, name)
		if fileExists(p) { if err := os.Remove(p); err == nil { removed = true } else if name == "dsh-cua-bridge.exe" { return fmt.Errorf("无法删除 %s：%w", p, err) } }
	}
	_ = os.Remove(installDir)
	if !removed { return errors.New("安装目录中没有发现已安装的 Bridge") }
	return nil
}

func setStatus(text string) {
	if hwndStatus != 0 { setText(hwndStatus, text) }
}

func installFromGUI() {
	if busy { return }
	o := options{
		gateway: getText(hwndGateway), device: getText(hwndDevice), token: getText(hwndToken),
		installDir: opts.installDir,
		noAutostart: opts.noAutostart, noStart: opts.noStart,
	}
	// Windows 复选框选中状态用 BM_GETCHECK = 0x00F0
	checked, _, _ := pSendMessageW.Call(hwndAuto, 0x00F0, 0, 0)
	o.noAutostart = checked == 0
	if err := validate(o); err != nil {
		setStatus("请检查填写内容：" + err.Error())
		messageBox(appTitle, err.Error(), MB_OK|MB_ICONWARNING)
		return
	}
	busy = true
	pEnableWindow.Call(hwndInstall, 0)
	pEnableWindow.Call(hwndUninst, 0)
	setStatus("正在安装，请稍候…")
	pUpdateWindow.Call(hwndMain)
	err := install(o)
	busy = false
	if err != nil {
		pEnableWindow.Call(hwndInstall, 1)
		pEnableWindow.Call(hwndUninst, 1)
		setStatus("安装失败：" + err.Error())
		messageBox(appTitle, err.Error(), MB_OK|MB_ICONERROR)
		return
	}
	pEnableWindow.Call(hwndGateway, 0)
	pEnableWindow.Call(hwndDevice, 0)
	pEnableWindow.Call(hwndToken, 0)
	pEnableWindow.Call(hwndAuto, 0)
	pEnableWindow.Call(hwndInstall, 0)
	pEnableWindow.Call(hwndUninst, 1)
	setText(hwndInstall, "安装完成")
	startMsg := "Bridge 已启动并已设置为登录自启。"
	if o.noStart { startMsg = "文件已写入，未启动 Bridge（测试模式）。" }
	if o.noAutostart { startMsg = strings.Replace(startMsg, "并已设置为登录自启", "（未设置登录自启）", 1) }
	setStatus("✓ 安装完成！\n" + startMsg + "\n安装目录：" + o.installDir + "\n请到控制台 → 受控设备 确认设备上线。")
	pSetFocus.Call(hwndExit)
}

func uninstallFromGUI() {
	if busy { return }
	if r := messageBox(appTitle, "确定要卸载 DSH Remote CUA Bridge 吗？\n\n将停止本机安装目录中的 Bridge，删除登录自启项和程序文件。不会影响其他目录或云端设备记录。", MB_YESNO|MB_ICONQUESTION); r != IDYES { return }
	o := options{installDir: opts.installDir}
	busy = true
	pEnableWindow.Call(hwndUninst, 0)
	err := uninstall(o)
	busy = false
	pEnableWindow.Call(hwndUninst, 1)
	if err != nil {
		setStatus("卸载：" + err.Error())
		messageBox(appTitle, err.Error(), MB_OK|MB_ICONINFORMATION)
		return
	}
	setStatus("已卸载。登录自启项和程序文件已删除。")
	messageBox(appTitle, "卸载完成。", MB_OK|MB_ICONINFORMATION)
}

func windowProc(hwnd, msg, wparam, lparam uintptr) uintptr {
	switch msg {
	case WM_COMMAND:
		id := int(wparam & 0xffff)
		switch id {
		case IDC_INSTALL:
			installFromGUI()
		case IDC_UNINSTALL:
			uninstallFromGUI()
		case IDC_EXIT:
			pDestroyWindow.Call(hwnd)
		}
		return 0
	case WM_CLOSE:
		pDestroyWindow.Call(hwnd)
		return 0
	case WM_DESTROY:
		pPostQuitMessage.Call(0)
		return 0
	case WM_CTLCOLORSTATIC:
		// 让标题、标签、状态文字透明，使用窗口统一背景，避免灰色块
		pSetBkMode.Call(wparam, 1) // TRANSPARENT
		return bgBrush
	}
	r, _, _ := pDefWindowProcW.Call(hwnd, msg, wparam, lparam)
	return r
}

func ctl(exStyle uintptr, class, text string, style uintptr, x, y, w, hh, id uintptr) uintptr {
	r, _, _ := pCreateWindowExW.Call(exStyle, h(class), h(text), style, uintptr(x), uintptr(y), uintptr(w), uintptr(hh), hwndMain, id, 0, 0)
	return r
}

func makeFont(height int32, weight int32, face string) uintptr {
	r, _, _ := pCreateFontW.Call(uintptr(height), 0, 0, 0, uintptr(weight), 0, 0, 0, 1, 0, 0, 5, 0, h(face))
	return r
}

func setupFont(ctrl, font uintptr) {
	if ctrl != 0 && font != 0 { pSendMessageW.Call(ctrl, WM_SETFONT, font, 1) }
}

func runGUI() {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	// 高 DPI 文本更清晰（失败不影响）
	if p := user32.NewProc("SetProcessDPIAware"); p.Find() == nil { p.Call() }

	instance, _, _ := pGetModuleHandleW.Call(0)
	className := u16("DSHRemoteCUABridgeSetup")
	cursor, _, _ := pLoadCursorW.Call(0, 32512) // IDC_ARROW
	icon, _, _ := pLoadIconW.Call(0, 32512)    // IDI_APPLICATION
	bg, _, _ := pCreateSolidBrush.Call(uintptr(rgb(246, 247, 250)))
	bgBrush = bg
	wc := wndClassExW{size: uint32(unsafe.Sizeof(wndClassExW{})), style: 0, wndProc: syscall.NewCallback(windowProc), clsExtra: 0, wndExtra: 0, instance: syscall.Handle(instance), icon: syscall.Handle(icon), cursor: syscall.Handle(cursor), background: syscall.Handle(bg), menuName: nil, className: className, iconSm: syscall.Handle(icon)}
	atom, _, _ := pRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))
	if atom == 0 { messageBox(appTitle, "窗口初始化失败", MB_OK|MB_ICONERROR); return }

	const winW, winH = 620, 590
	sw, _, _ := pGetSystemMetrics.Call(0)
	sh, _, _ := pGetSystemMetrics.Call(1)
	x := (int(sw) - winW) / 2
	y := (int(sh) - winH) / 2
	if x < 0 { x = 0 }
	if y < 0 { y = 0 }
	style := uintptr(WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX)
	hwndMain, _, _ = pCreateWindowExW.Call(0, h("DSHRemoteCUABridgeSetup"), h(appTitle+"  v"+appVersion), style, uintptr(x), uintptr(y), winW, winH, 0, 0, instance, 0)
	if hwndMain == 0 { messageBox(appTitle, "窗口创建失败", MB_OK|MB_ICONERROR); return }

	fontTitle = makeFont(-26, 700, "Microsoft YaHei UI")
	fontNormal = makeFont(-15, 400, "Microsoft YaHei UI")
	fontSmall = makeFont(-13, 400, "Microsoft YaHei UI")
	fontButton = makeFont(-15, 500, "Microsoft YaHei UI")

	static := uintptr(WS_CHILD | WS_VISIBLE)
	editStyle := uintptr(WS_CHILD | WS_VISIBLE | WS_TABSTOP | ES_AUTOHSCROLL)
	btnStyle := uintptr(WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_PUSHBUTTON)
	defBtnStyle := uintptr(WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_DEFPUSHBUTTON)

	setupFont(ctl(0, "STATIC", "DSH Remote CUA Bridge 安装程序", static, 32, 24, 540, 42, 0), fontTitle)
	setupFont(ctl(0, "STATIC", "让这台 Windows Server 安全接入 DSH 远程 CUA（仅主动出站，不开放入站端口）", static, 32, 68, 548, 22, 0), fontSmall)
	ctl(0, "STATIC", "", uintptr(WS_CHILD|WS_VISIBLE|0x0010), 32, 96, 540, 2, 0) // SS_ETCHEDHORZ
	setupFont(ctl(0, "STATIC", "配对信息（来自控制台 → 受控设备）", static, 32, 108, 520, 24, 0), fontButton)

	setupFont(ctl(0, "STATIC", "网关地址 Gateway", static, 32, 145, 170, 22, 0), fontNormal)
	hwndGateway = ctl(WS_EX_CLIENTEDGE, "EDIT", opts.gateway, editStyle, 210, 139, 372, 28, IDC_GATEWAY)
	setupFont(hwndGateway, fontNormal)
	pSendMessageW.Call(hwndGateway, EM_SETCUEBANNER, 1, h("wss://your-domain.example/device-gw"))

	setupFont(ctl(0, "STATIC", "设备 ID", static, 32, 187, 170, 22, 0), fontNormal)
	hwndDevice = ctl(WS_EX_CLIENTEDGE, "EDIT", opts.device, editStyle, 210, 181, 372, 28, IDC_DEVICE)
	setupFont(hwndDevice, fontNormal)
	pSendMessageW.Call(hwndDevice, EM_SETCUEBANNER, 1, h("例如 win-server-01"))

	setupFont(ctl(0, "STATIC", "配对 Token", static, 32, 229, 170, 22, 0), fontNormal)
	hwndToken = ctl(WS_EX_CLIENTEDGE, "EDIT", opts.token, editStyle|ES_PASSWORD, 210, 223, 372, 28, IDC_TOKEN)
	setupFont(hwndToken, fontNormal)
	pSendMessageW.Call(hwndToken, EM_SETCUEBANNER, 1, h("一次性配对 token（不会显示明文）"))

	hwndAuto = ctl(0, "BUTTON", "登录 Windows 时自动启动 Bridge（推荐）", static|WS_TABSTOP|BS_AUTOCHECKBOX, 210, 262, 380, 24, IDC_AUTOSTART)
	setupFont(hwndAuto, fontSmall)
	if !opts.noAutostart {
		pSendMessageW.Call(hwndAuto, 0x00F1, 1, 0) // BM_SETCHECK checked
	}

	info := "安装位置：" + opts.installDir
	if opts.installDir != defaultInstallDir() { info += "（自定义测试目录）" }
	setupFont(ctl(0, "STATIC", info, static, 32, 304, 548, 20, 0), fontSmall)
	setupFont(ctl(0, "STATIC", "安装前需确保：\n• 保持已登录且解锁的桌面会话（本地控制台或 RDP），否则无法远程截取/操作桌面\n• Token 来自控制台「受控设备」；若丢失可在控制台重新配对", static, 32, 328, 548, 56, 0), fontSmall)

	hwndStatus = ctl(0, "STATIC", "填写网关、设备 ID 和配对 token 后，点击「开始安装」。", static, 32, 392, 548, 74, IDC_STATUS)
	setupFont(hwndStatus, fontNormal)

	hwndInstall = ctl(0, "BUTTON", "开始安装", defBtnStyle, 32, 484, 140, 36, IDC_INSTALL)
	setupFont(hwndInstall, fontButton)
	hwndUninst = ctl(0, "BUTTON", "卸载已安装版本", btnStyle, 184, 484, 158, 36, IDC_UNINSTALL)
	setupFont(hwndUninst, fontButton)
	hwndExit = ctl(0, "BUTTON", "退出", btnStyle, 354, 484, 86, 36, IDC_EXIT)
	setupFont(hwndExit, fontButton)

	// 如果已经从其他位置安装过，默认卸载按钮可用；否则也允许尝试（会提示未找到）
	pShowWindow.Call(hwndMain, SW_SHOW)
	pUpdateWindow.Call(hwndMain)
	pSetFocus.Call(hwndGateway)

	var m msg
	for {
		r, _, _ := pGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 { break }
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
}

func elevateIfNeeded() bool {
	if isAdmin() { return true }
	exe, err := os.Executable()
	if err != nil { return false }
	args := strings.Join(os.Args[1:], " ")
	r, _, _ := pShellExecuteW.Call(0, h("runas"), h(exe), h(args), 0, SW_SHOWNORMAL)
	return int(r) > 32
}

// 默认安装到 ProgramData 或 Program Files 等受保护位置时需要管理员；
// 测试/便携场景可显式指定用户可写目录（--install-dir），不要求提权。
func requiresAdmin(dir string) bool {
	p := strings.ToLower(filepath.Clean(dir))
	roots := []string{
		strings.ToLower(os.Getenv("ProgramData")),
		strings.ToLower(os.Getenv("ProgramFiles")),
		strings.ToLower(os.Getenv("ProgramFiles(x86)")),
		`c:\windows`,
	}
	if os.Getenv("ProgramData") == "" { roots = append(roots, `c:\programdata`) }
	for _, r := range roots {
		if r == "" { continue }
		if p == r || strings.HasPrefix(p, r+`\`) { return true }
	}
	return false
}

func main() {
	pSetConsoleOutputCP.Call(65001)
	opts = parseArgs(os.Args[1:])

	if opts.silent {
		if requiresAdmin(opts.installDir) && !isAdmin() {
			fmt.Fprintln(os.Stderr, "错误：静默安装需要管理员权限，请以管理员身份运行。")
			os.Exit(2)
		}
		if opts.uninstall {
			if err := uninstall(opts); err != nil { fmt.Fprintln(os.Stderr, "卸载失败："+err.Error()); os.Exit(1) }
			fmt.Println("卸载完成：" + opts.installDir)
			return
		}
		if err := install(opts); err != nil { fmt.Fprintln(os.Stderr, "安装失败："+err.Error()); os.Exit(1) }
		fmt.Println("安装完成：" + opts.installDir)
		fmt.Println("设备 ID：" + strings.TrimSpace(opts.device))
		if !opts.noAutostart { fmt.Println("登录自启：已设置（HKCU Run）") }
		if !opts.noStart { fmt.Println("Bridge：已启动") }
		return
	}

	// GUI 模式：非管理员则通过 UAC 重新启动自己
	if requiresAdmin(opts.installDir) && !isAdmin() {
		if elevateIfNeeded() { return }
		hwndMain = 0
		messageBox(appTitle, "需要管理员权限才能安装到 ProgramData 并写入系统设置。\n请右键安装程序，选择「以管理员身份运行」。", MB_OK|MB_ICONERROR)
		return
	}
	// GUI 模式释放可能由双击新建的控制台窗口；若从已有 cmd 启动则不影响原窗口。
	// 保留控制台子系统以便 --silent 模式能正常输出、等待退出并用于自动化。
	pFreeConsole.Call()
	runGUI()
}
