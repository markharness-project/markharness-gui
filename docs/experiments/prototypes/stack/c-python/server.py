import http.server, json, os, subprocess, yaml
ROOT, MH = os.environ['MH_ROOT'], os.environ['MH_BIN']
PAGE = b"<!doctype html><meta charset=utf-8><div id=o>loading</div><script type=module>const r=await fetch('/api/status');document.getElementById('o').textContent=JSON.stringify(await r.json())</script>"
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/api/status':
            out = subprocess.run([MH, 'status'], cwd=ROOT, capture_output=True, text=True, encoding='utf-8').stdout
            body = json.dumps({'lines': len(out.split('\n')), 'yaml': yaml.__version__}).encode(); ct = 'application/json'
        else: body, ct = PAGE, 'text/html'
        self.send_response(200); self.send_header('content-type', ct); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
s = http.server.ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('PORT', 4103))), H); print('ready', flush=True); s.serve_forever()
