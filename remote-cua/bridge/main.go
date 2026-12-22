// SPDX-License-Identifier: LicenseRef-MITNC-1.0
package main

import (
	"bufio"
	"crypto/rand"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"embed"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	expectedHelperSHA256 = "754b1e24d0e28144242e82157d46ea84df7e01f3b552a0d7e414e9ff5db8a889"
	defaultGateway       = "wss://dsh.your-domain.example/device-gw"
	bridgeVersion        = "1.1.0-win-x64"
)

//go:embed payload/win-x64
var payload embed.FS

type configFile struct {
	Gateway string `json:"gateway"`
	Device  string `json:"device"`
	Token   string `json:"token"`
}

type wsConn struct {
	conn   net.Conn
	reader *bufio.Reader
	mu     sync.Mutex
}

func (w *wsConn) writeFrame(opcode byte, data []byte) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	var hdr []byte
	hdr = append(hdr, 0x80|opcode)
	n := len(data)
	maskBit := byte(0x80) // client frames must be masked
	switch {
	case n < 126:
		hdr = append(hdr, maskBit|byte(n))
	case n <= 0xffff:
		hdr = append(hdr, maskBit|126, byte(n>>8), byte(n))
	default:
		hdr = append(hdr, maskBit|127)
		var b [8]byte
		binary.BigEndian.PutUint64(b[:], uint64(n))
		hdr = append(hdr, b[:]...)
	}
	var mask [4]byte
	_, _ = rand.Read(mask[:])
	hdr = append(hdr, mask[:]...)
	out := make([]byte, n)
	for i := range data {
		out[i] = data[i] ^ mask[i%4]
	}
	if _, err := w.conn.Write(hdr); err != nil {
		return err
	}
	_, err := w.conn.Write(out)
	return err
}

func (w *wsConn) writeJSON(v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return w.writeFrame(1, b)
}

func readExactly(r *bufio.Reader, n int) ([]byte, error) {
	b := make([]byte, n)
	_, err := io.ReadFull(r, b)
	return b, err
}

func (w *wsConn) readFrame() (byte, []byte, error) {
	for {
		h, err := readExactly(w.reader, 2)
		if err != nil {
			return 0, nil, err
		}
		fin := h[0]&0x80 != 0
		opcode := h[0] & 0x0f
		masked := h[1]&0x80 != 0
		length := uint64(h[1] & 0x7f)
		if length == 126 {
			b, err := readExactly(w.reader, 2)
			if err != nil {
				return 0, nil, err
			}
			length = uint64(binary.BigEndian.Uint16(b))
		} else if length == 127 {
			b, err := readExactly(w.reader, 8)
			if err != nil {
				return 0, nil, err
			}
			length = binary.BigEndian.Uint64(b)
		}
		if length > 8*1024*1024 {
			return 0, nil, errors.New("websocket frame too large")
		}
		var mask [4]byte
		if masked {
			m, err := readExactly(w.reader, 4)
			if err != nil {
				return 0, nil, err
			}
			copy(mask[:], m)
		}
		payload := make([]byte, length)
		if _, err := io.ReadFull(w.reader, payload); err != nil {
			return 0, nil, err
		}
		if masked {
			for i := range payload {
				payload[i] ^= mask[i%4]
			}
		}
		switch opcode {
		case 0x9: // ping
			_ = w.writeFrame(0xA, payload)
			continue
		case 0xA: // pong
			continue
		case 0x8:
			return 0x8, payload, nil
		}
		if !fin {
			// Collect continuation frames (server frames are normally unfragmented).
			all := append([]byte(nil), payload...)
			for {
				_, next, err := w.readFrame()
				if err != nil {
					return 0, nil, err
				}
				all = append(all, next...)
				break
			}
			payload = all
		}
		return opcode, payload, nil
	}
}

func dialWS(gateway, device, token string) (*wsConn, error) {
	u, err := url.Parse(gateway)
	if err != nil {
		return nil, err
	}
	host := u.Hostname()
	port := u.Port()
	secure := u.Scheme == "wss"
	if port == "" {
		if secure {
			port = "443"
		} else {
			port = "80"
		}
	}
	addr := net.JoinHostPort(host, port)
	dialer := &net.Dialer{Timeout: 20 * time.Second}
	var conn net.Conn
	if secure {
		conn, err = tls.DialWithDialer(dialer, "tcp", addr, &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
	} else {
		conn, err = dialer.Dial("tcp", addr)
	}
	if err != nil {
		return nil, err
	}
	var key [16]byte
	_, _ = rand.Read(key[:])
	keyB64 := base64.StdEncoding.EncodeToString(key[:])
	q := u.Query()
	q.Set("device", device)
	q.Set("token", token)
	path := u.EscapedPath()
	if path == "" {
		path = "/device-gw"
	}
	path += "?" + q.Encode()
	req := fmt.Sprintf("GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\nUser-Agent: dsh-cua-bridge\r\n\r\n", path, u.Host, keyB64)
	_ = conn.SetDeadline(time.Now().Add(20 * time.Second))
	if _, err := conn.Write([]byte(req)); err != nil {
		conn.Close()
		return nil, err
	}
	br := bufio.NewReader(conn)
	status, err := br.ReadString('\n')
	if err != nil {
		conn.Close()
		return nil, err
	}
	if !strings.Contains(status, " 101 ") {
		conn.Close()
		return nil, fmt.Errorf("gateway upgrade rejected: %s", strings.TrimSpace(status))
	}
	accept := ""
	for {
		line, err := br.ReadString('\n')
		if err != nil {
			conn.Close()
			return nil, err
		}
		if line == "\r\n" {
			break
		}
		if strings.HasPrefix(strings.ToLower(line), "sec-websocket-accept:") {
			accept = strings.TrimSpace(strings.SplitN(line, ":", 2)[1])
		}
	}
	sum := sha1.Sum([]byte(keyB64 + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if accept != "" && accept != base64.StdEncoding.EncodeToString(sum[:]) {
		conn.Close()
		return nil, errors.New("bad websocket accept header")
	}
	_ = conn.SetDeadline(time.Time{})
	return &wsConn{conn: conn, reader: br}, nil
}

func engineDir() (string, error) {
	var dir string
	if override := os.Getenv("DSH_CUA_ENGINE_DIR"); override != "" {
		dir = override
	} else {
		base, err := os.UserCacheDir()
		if err != nil || base == "" {
			base = os.TempDir()
		}
		dir = filepath.Join(base, "DSH-CUA", "engine", expectedHelperSHA256[:16])
	}
	exe := filepath.Join(dir, "dsh-cua-windows.exe")
	ok := false
	if b, err := os.ReadFile(exe); err == nil {
		sum := sha256.Sum256(b)
		if hex.EncodeToString(sum[:]) == expectedHelperSHA256 {
			ok = true
		}
	}
	if ok {
		return exe, nil
	}
	err := fs.WalkDir(payload, "payload/win-x64", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		rel, _ := filepath.Rel("payload/win-x64", p)
		dst := filepath.Join(dir, rel)
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return err
		}
		b, err := payload.ReadFile(p)
		if err != nil {
			return err
		}
		return os.WriteFile(dst, b, 0o755)
	})
	if err != nil {
		return "", err
	}
	b, err := os.ReadFile(exe)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(b)
	if hex.EncodeToString(sum[:]) != expectedHelperSHA256 {
		return "", errors.New("embedded helper checksum mismatch")
	}
	return exe, nil
}

type job struct {
	id      string
	cmd     *exec.Cmd
	stdin   io.WriteCloser
	mu      sync.Mutex
	done    chan struct{}
	killing bool
}

type bridge struct {
	ws      *wsConn
	exe     string
	jobs    map[string]*job
	jobsMu  sync.Mutex
}

func (b *bridge) send(v any) {
	if err := b.ws.writeJSON(v); err != nil {
		fmt.Fprintln(os.Stderr, "[cua-bridge] send error:", err)
	}
}

func validHelperArgs(args []string) bool {
	if len(args) < 1 || len(args) > 24 {
		return false
	}
	if args[0] != "--serve" && args[0] != "--bridge" {
		return false
	}
	known := map[string]bool{"--serve": true, "--bridge": true, "--instance-id": true, "--host-pid": true, "--runtime-key": true, "--connect-timeout-ms": true, "--grace-ms": true}
	mode := 0
	for i := 0; i < len(args); i++ {
		a := args[i]
		if !known[a] {
			return false
		}
		if a == "--serve" || a == "--bridge" {
			mode++
			continue
		}
		if i+1 >= len(args) || strings.HasPrefix(args[i+1], "--") {
			return false
		}
		v := args[i+1]
		switch a {
		case "--instance-id":
			if len(v) != 32 {
				return false
			}
			for _, c := range v {
				if !strings.ContainsRune("0123456789abcdefABCDEF", c) {
					return false
				}
			}
		case "--runtime-key":
			if v != expectedHelperSHA256 {
				return false
			}
		case "--connect-timeout-ms", "--grace-ms", "--host-pid":
			if len(v) == 0 || len(v) > 9 {
				return false
			}
			for _, c := range v {
				if c < '0' || c > '9' {
					return false
				}
			}
		default:
			return false
		}
		i++
	}
	return mode == 1
}

func (b *bridge) startJob(id string, args []string) {
	if !validHelperArgs(args) {
		b.send(map[string]any{"type": "error", "id": id, "message": "invalid helper arguments"})
		return
	}
	cmd := exec.Command(b.exe, args...)
	cmd.Dir = filepath.Dir(b.exe)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		b.send(map[string]any{"type": "error", "id": id, "message": err.Error()})
		return
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		b.send(map[string]any{"type": "error", "id": id, "message": err.Error()})
		return
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		b.send(map[string]any{"type": "error", "id": id, "message": err.Error()})
		return
	}
	if err := cmd.Start(); err != nil {
		b.send(map[string]any{"type": "error", "id": id, "message": err.Error()})
		return
	}
	j := &job{id: id, cmd: cmd, stdin: stdin, done: make(chan struct{})}
	b.jobsMu.Lock()
	b.jobs[id] = j
	b.jobsMu.Unlock()
	pipe := func(r io.Reader, kind string) {
		buf := make([]byte, 32*1024)
		for {
			n, err := r.Read(buf)
			if n > 0 {
				b.send(map[string]any{"type": kind, "id": id, "data": base64.StdEncoding.EncodeToString(buf[:n])})
			}
			if err != nil {
				return
			}
		}
	}
	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); pipe(stdout, "stdout") }()
	go func() { defer wg.Done(); pipe(stderr, "stderr") }()
	go func() {
		wg.Wait()
		err := cmd.Wait()
		code := 0
		if err != nil {
			code = 1
			if ee, ok := err.(*exec.ExitError); ok {
				if ws, ok := ee.Sys().(syscall.WaitStatus); ok {
					code = ws.ExitStatus()
				}
			}
		}
		b.jobsMu.Lock()
		delete(b.jobs, id)
		b.jobsMu.Unlock()
		close(j.done)
		b.send(map[string]any{"type": "exit", "id": id, "code": code})
	}()
}

func (b *bridge) handle(msg map[string]any) {
	typ, _ := msg["type"].(string)
	switch typ {
	case "exec":
		id, _ := msg["id"].(string)
		rawArgs, _ := msg["args"].([]any)
		args := make([]string, 0, len(rawArgs))
		for _, a := range rawArgs {
			if s, ok := a.(string); ok {
				args = append(args, s)
			}
		}
		if id == "" {
			return
		}
		// Start synchronously so the job is registered before any pipelined stdin frame.
		b.startJob(id, args)
	case "stdin", "stdin-end", "close":
		id, _ := msg["id"].(string)
		b.jobsMu.Lock()
		j := b.jobs[id]
		b.jobsMu.Unlock()
		if j == nil {
			return
		}
		switch typ {
		case "stdin":
			data, _ := msg["data"].(string)
			dec, err := base64.StdEncoding.DecodeString(data)
			if err == nil {
				if _, werr := j.stdin.Write(dec); werr != nil { fmt.Fprintf(os.Stderr, "[cua-bridge] stdin write error: %v\n", werr) }
			}
		case "stdin-end":
			_ = j.stdin.Close()
		case "close":
			_ = j.stdin.Close()
			go func() {
				select {
				case <-j.done:
				case <-time.After(1500 * time.Millisecond):
					_ = j.cmd.Process.Kill()
				}
			}()
		}
	}
}

func (b *bridge) closeAll() {
	b.jobsMu.Lock()
	defer b.jobsMu.Unlock()
	for _, j := range b.jobs {
		_ = j.stdin.Close()
		_ = j.cmd.Process.Kill()
	}
}

type deviceMeta struct {
	MAC           string `json:"mac"`
	OS            string `json:"os"`
	OSVersion     string `json:"osVersion"`
	Hostname      string `json:"hostname"`
	Arch          string `json:"arch"`
	BridgeVersion string `json:"bridgeVersion"`
}

func collectDeviceMeta() deviceMeta {
	m := deviceMeta{OS: runtime.GOOS, Arch: runtime.GOARCH, BridgeVersion: bridgeVersion}
	if h, err := os.Hostname(); err == nil {
		m.Hostname = h
	}
	var macs []string
	if ifs, err := net.Interfaces(); err == nil {
		for _, iface := range ifs {
			if iface.Flags&net.FlagLoopback != 0 || iface.Flags&net.FlagUp == 0 || len(iface.HardwareAddr) == 0 {
				continue
			}
			s := strings.ToUpper(iface.HardwareAddr.String())
			if s == "" || s == "00:00:00:00:00:00" {
				continue
			}
			dup := false
			for _, x := range macs {
				if x == s {
					dup = true
					break
				}
			}
			if !dup {
				macs = append(macs, s)
			}
		}
	}
	m.MAC = strings.Join(macs, ", ")
	if runtime.GOOS == "windows" {
		m.OS = "windows"
		// Use the locale-independent .NET OSVersion instead of localized `ver` output.
		if out, err := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command", "[System.Environment]::OSVersion.Version.ToString()").Output(); err == nil {
			v := strings.TrimSpace(string(out))
			if v != "" {
				m.OSVersion = "Windows " + v
			}
		}
		if m.OSVersion == "" {
			m.OSVersion = "Windows (" + runtime.GOARCH + ")"
		}
	} else if out, err := exec.Command("uname", "-sr").Output(); err == nil {
		m.OSVersion = strings.TrimSpace(string(out))
	}
	return m
}

func runSession(gateway, device, token, exe string) error {
	ws, err := dialWS(gateway, device, token)
	if err != nil {
		return err
	}
	defer ws.conn.Close()
	b := &bridge{ws: ws, exe: exe, jobs: map[string]*job{}}
	defer b.closeAll()
	fmt.Fprintf(os.Stderr, "[cua-bridge] connected to gateway as device %s\n", device)
	if hello, err := json.Marshal(map[string]any{"type": "hello", "meta": collectDeviceMeta()}); err == nil {
		_ = ws.writeFrame(0x1, hello)
	}
	for {
		op, data, err := ws.readFrame()
		if err != nil {
			return err
		}
		if op == 0x8 {
			return io.EOF
		}
		if op != 1 && op != 2 {
			continue
		}
		var msg map[string]any
		if err := json.Unmarshal(data, &msg); err != nil {
			continue
		}
		b.handle(msg)
	}
}

func main() {
	var gateway, device, token, configPath string
	var showVersion bool
	flag.StringVar(&gateway, "gateway", "", "gateway websocket URL (default from config or "+defaultGateway+")")
	flag.StringVar(&device, "device", "", "device id (or config)")
	flag.StringVar(&token, "token", "", "device pairing token (or env DSH_CUA_TOKEN)")
	flag.StringVar(&configPath, "config", "", "optional JSON config with gateway/device/token")
	flag.BoolVar(&showVersion, "version", false, "print bridge version and exit")
	flag.Parse()
	if showVersion {
		fmt.Println("dsh-cua-bridge " + bridgeVersion)
		return
	}
	if configPath == "" {
		if dir, err := os.UserConfigDir(); err == nil {
			configPath = filepath.Join(dir, "DSH-CUA", "bridge.json")
		}
	}
	if configPath != "" {
		if raw, err := os.ReadFile(configPath); err == nil {
			var c configFile
			if json.Unmarshal(raw, &c) == nil {
				if gateway == "" {
					gateway = c.Gateway
				}
				if device == "" {
					device = c.Device
				}
				if token == "" {
					token = c.Token
				}
			}
		}
	}
	if gateway == "" {
		gateway = defaultGateway
	}
	if token == "" {
		token = os.Getenv("DSH_CUA_TOKEN")
	}
	if device == "" || token == "" {
		fmt.Fprintln(os.Stderr, "usage: dsh-cua-bridge --device <id> --token <token> [--gateway wss://...] (or config at %APPDATA%\\DSH-CUA\\bridge.json)")
		os.Exit(2)
	}
	exe, err := engineDir()
	if err != nil {
		fmt.Fprintln(os.Stderr, "[cua-bridge] prepare engine failed:", err)
		os.Exit(1)
	}
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	go func() { <-stop; os.Exit(0) }()
	backoff := time.Second
	for {
		err := runSession(gateway, device, token, exe)
		if err == nil || err == io.EOF {
			fmt.Fprintln(os.Stderr, "[cua-bridge] connection closed; reconnecting")
		} else {
			fmt.Fprintln(os.Stderr, "[cua-bridge] connection error:", err)
		}
		time.Sleep(backoff)
		if backoff < 15*time.Second {
			backoff *= 2
		} else {
			backoff = 15 * time.Second
		}
	}
}
