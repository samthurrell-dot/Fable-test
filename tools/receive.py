"""Saves pictures that tools/capture.html posts (a data URL in the body) into the folder given."""
import base64, sys, os
from http.server import BaseHTTPRequestHandler, HTTPServer
OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
class H(BaseHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_response(204); self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Access-Control-Allow-Headers', '*'); self.end_headers()
    def do_POST(self):
        body = self.rfile.read(int(self.headers['Content-Length'])).decode()
        name = os.path.basename(self.path) or 'out.png'
        data = base64.b64decode(body.split(',', 1)[1]) if body.startswith('data:') else body.encode()
        open(os.path.join(OUT, name), 'wb').write(data)
        self.send_response(200); self.send_header('Access-Control-Allow-Origin', '*'); self.end_headers(); self.wfile.write(b'ok')
    def log_message(self, *a): pass
HTTPServer(('127.0.0.1', int(sys.argv[2]) if len(sys.argv) > 2 else 8614), H).serve_forever()
