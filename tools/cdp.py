"""Drive headless Edge on this PC's real GPU over the DevTools protocol, with only the Python
standard library (no Playwright here). Loads a page at a size, waits for a condition, runs
steps, and saves screenshots.

  python tools/cdp.py URL --size 1280x720 [--mobile] [--cpu] [--wait "js expression"] [--timeout 120]
         [--step "eval:js" | "shot:file.png" | "sleep:2" | "key:Space" | "key:KeyE" | "click:x,y" | "hold:x,y,secs" | "wait:js" | "orient:a,b,g"]...

Steps run in order after the wait. Each eval prints its result. A screenshot of the whole page
goes to the file named. The headless browser uses its own profile in --profile (default: a
folder beside the first shot) and is closed at the end, even on error.
"""
import argparse, base64, json, os, shutil, socket, struct, subprocess, sys, time, urllib.request

EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"


class WS:
    """A minimal websocket client: text frames only, which is all DevTools needs."""
    def __init__(self, url):
        assert url.startswith('ws://')
        hostport, path = url[5:].split('/', 1)
        host, port = hostport.split(':')
        self.s = socket.create_connection((host, int(port)), timeout=600)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f'GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                        f'Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n').encode())
        resp = b''
        while b'\r\n\r\n' not in resp:
            resp += self.s.recv(1)
        assert b' 101 ' in resp.split(b'\r\n')[0], resp
        self.buf = b''

    def send(self, text):
        data = text.encode()
        head = bytearray([0x81])
        n = len(data)
        if n < 126: head.append(0x80 | n)
        elif n < 65536: head += bytes([0x80 | 126]) + struct.pack('>H', n)
        else: head += bytes([0x80 | 127]) + struct.pack('>Q', n)
        mask = os.urandom(4)
        self.s.sendall(bytes(head) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def _read(self, n):
        while len(self.buf) < n:
            chunk = self.s.recv(1 << 20)
            if not chunk: raise ConnectionError('closed')
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def recv(self):
        msg = b''
        while True:
            b0, b1 = self._read(2)
            n = b1 & 0x7f
            if n == 126: n = struct.unpack('>H', self._read(2))[0]
            elif n == 127: n = struct.unpack('>Q', self._read(8))[0]
            payload = self._read(n)
            msg += payload
            if b0 & 0x80: break
        return msg.decode('utf-8', 'replace')


class Page:
    def __init__(self, ws):
        self.ws, self.id = ws, 0

    def call(self, method, **params):
        self.id += 1
        my = self.id
        self.ws.send(json.dumps({'id': my, 'method': method, 'params': params}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get('id') == my:
                if 'error' in m: raise RuntimeError(f"{method}: {m['error']}")
                return m.get('result', {})
            if m.get('method') == 'Runtime.exceptionThrown':
                d = m['params']['exceptionDetails']
                print('page error:', d.get('exception', {}).get('description', d.get('text')), file=sys.stderr)
            elif m.get('method') == 'Runtime.consoleAPICalled' and m['params']['type'] in ('error', 'warning'):
                print('console', m['params']['type'] + ':', ' '.join(str(a.get('value', a.get('description', ''))) for a in m['params']['args']), file=sys.stderr)

    def eval(self, js, await_promise=True):
        r = self.call('Runtime.evaluate', expression=js, awaitPromise=await_promise, returnByValue=True)
        if 'exceptionDetails' in r:
            return 'ERROR ' + r['exceptionDetails'].get('exception', {}).get('description', r['exceptionDetails'].get('text', ''))
        return r.get('result', {}).get('value')


def main():
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')   # page text may hold any character
    ap = argparse.ArgumentParser()
    ap.add_argument('url')
    ap.add_argument('--size', default='1280x720')
    ap.add_argument('--mobile', action='store_true', help='phone: touch, mobile viewport, dpr 3')
    ap.add_argument('--wait', default='document.readyState === "complete"')
    ap.add_argument('--timeout', type=float, default=120)
    ap.add_argument('--step', action='append', default=[])
    ap.add_argument('--profile', default=None)
    ap.add_argument('--port', type=int, default=9333)
    ap.add_argument('--cpu', action='store_true', help='render WebGL on the CPU (SwiftShader): slow, but cannot reset the GPU')
    a = ap.parse_args()
    w, h = map(int, a.size.split('x'))
    prof = a.profile or os.path.join(os.environ.get('TEMP', '.'), 'cdp-edge-profile')
    for sub in ('Cache', 'Code Cache'):
        shutil.rmtree(os.path.join(prof, 'Default', sub), ignore_errors=True)
    angle = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] if a.cpu else ['--use-angle=d3d11', '--ignore-gpu-blocklist']
    proc = subprocess.Popen([EDGE, '--headless=new', *angle,
                             f'--remote-debugging-port={a.port}', f'--user-data-dir={prof}', f'--window-size={w},{h}',
                             'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        t0 = time.time()
        while True:
            try:
                tabs = json.load(urllib.request.urlopen(f'http://127.0.0.1:{a.port}/json', timeout=2))
                tab = next(t for t in tabs if t.get('type') == 'page')
                break
            except Exception:
                if time.time() - t0 > 20: raise
                time.sleep(0.3)
        p = Page(WS(tab['webSocketDebuggerUrl']))
        p.call('Runtime.enable')
        p.call('Page.enable')
        p.call('Network.enable')
        p.call('Network.setCacheDisabled', cacheDisabled=True)   # never test old files
        if a.mobile:
            p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=3, mobile=True)
            p.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
            p.call('Emulation.setEmitTouchEventsForMouse', enabled=True, configuration='mobile')
        else:
            p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=False)
        p.call('Page.navigate', url=a.url)
        t0 = time.time()
        while not p.eval(f'!!({a.wait})'):
            if time.time() - t0 > a.timeout:
                print('timed out waiting for:', a.wait); break
            time.sleep(0.5)
        print(f'ready after {time.time() - t0:.1f}s')
        for st in a.step:
            kind, _, arg = st.partition(':')
            if kind == 'eval':
                print('eval ->', p.eval(arg))
            elif kind == 'wait':
                t1 = time.time()
                while not p.eval(f'!!({arg})') and time.time() - t1 < a.timeout: time.sleep(0.3)
            elif kind == 'sleep':
                time.sleep(float(arg))
            elif kind == 'shot':
                img = p.call('Page.captureScreenshot', format='png')['data']
                open(arg, 'wb').write(base64.b64decode(img)); print('saved', arg)
            elif kind == 'key':
                code = {'Space': (' ', 32), 'KeyC': ('c', 67), 'ArrowRight': ('', 39), 'ArrowLeft': ('', 37), 'Escape': ('', 27), 'Enter': ('\r', 13), 'ArrowUp': ('', 38), 'ArrowDown': ('', 40), 'Home': ('', 36), 'End': ('', 35), 'PageUp': ('', 33), 'PageDown': ('', 34)}.get(arg)
                if not code: code = (arg[3].lower(), ord(arg[3])) if arg.startswith('Key') and len(arg) == 4 else ('', 0)
                for t in ('keyDown', 'keyUp'):
                    p.call('Input.dispatchKeyEvent', type=t, code=arg, key=code[0] if (arg == 'Space' or arg.startswith('Key')) else arg, text=code[0] if t == 'keyDown' else '', windowsVirtualKeyCode=code[1])
            elif kind in ('click', 'tap'):
                x, y = map(float, arg.split(','))
                if kind == 'tap':
                    for t in ('touchStart', 'touchEnd'):
                        p.call('Input.dispatchTouchEvent', type=t, touchPoints=[] if t == 'touchEnd' else [{'x': x, 'y': y}])
                else:
                    p.call('Input.dispatchMouseEvent', type='mouseMoved', x=x, y=y)
                    for t in ('mousePressed', 'mouseReleased'):
                        p.call('Input.dispatchMouseEvent', type=t, x=x, y=y, button='left', clickCount=1)
            elif kind == 'hold':
                # hold:x,y,seconds: press the mouse, keep still, let go
                x, y, secs = map(float, arg.split(','))
                p.call('Input.dispatchMouseEvent', type='mouseMoved', x=x, y=y)
                p.call('Input.dispatchMouseEvent', type='mousePressed', x=x, y=y, button='left', buttons=1, clickCount=1)
                time.sleep(secs)
                p.call('Input.dispatchMouseEvent', type='mouseReleased', x=x, y=y, button='left', clickCount=1)
            elif kind == 'move':
                x, y = map(float, arg.split(','))
                p.call('Input.dispatchMouseEvent', type='mouseMoved', x=x, y=y)
            elif kind in ('drag', 'tdrag'):
                # drag:x,y;x,y;... (mouse) or tdrag:... (one finger), 16 ms between points
                pts = [tuple(map(float, q.split(','))) for q in arg.split(';') if q]
                for i, (x, y) in enumerate(pts):
                    if kind == 'drag':
                        t = 'mousePressed' if i == 0 else 'mouseMoved'
                        p.call('Input.dispatchMouseEvent', type=t, x=x, y=y, button='left', buttons=1, clickCount=1)
                    else:
                        p.call('Input.dispatchTouchEvent', type='touchStart' if i == 0 else 'touchMove', touchPoints=[{'x': x, 'y': y}])
                    time.sleep(0.016)
                x, y = pts[-1]
                if kind == 'drag': p.call('Input.dispatchMouseEvent', type='mouseReleased', x=x, y=y, button='left', clickCount=1)
                else: p.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
            elif kind == 'orient':
                # orient:alpha,beta,gamma: the device's tilt in degrees, as a phone would report it
                al, be, ga = map(float, arg.split(','))
                p.call('DeviceOrientation.setDeviceOrientationOverride', alpha=al, beta=be, gamma=ga)
            elif kind == 'wheel':
                x, y, dy = map(float, arg.split(','))
                p.call('Input.dispatchMouseEvent', type='mouseWheel', x=x, y=y, deltaX=0, deltaY=dy)
            else:
                print('unknown step', st)
    finally:
        proc.kill()
        subprocess.run(['powershell', '-NoProfile', '-c',
                        "Get-CimInstance Win32_Process -Filter \"name='msedge.exe'\" | ? { $_.CommandLine -like '*" + os.path.basename(prof) + "*' } | % { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue }"],
                       capture_output=True)


if __name__ == '__main__':
    main()
