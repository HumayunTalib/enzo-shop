/* Local preview of dist/ at http://localhost:4173 */
const http = require('http'), fs = require('fs'), path = require('path');
const dist = path.join(__dirname, '../dist');
const type = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };
const api = process.env.API; // e.g. http://127.0.0.1:8787 to pass /api and the admin to `wrangler dev`
http.createServer((q, r) => {
  if (api && /^\/(api\/|secure-admin-portal)/.test(q.url)) {
    const p = http.request(api + q.url, { method: q.method, headers: { ...q.headers, host: new URL(api).host, ...(q.headers.origin ? { origin: api } : {}) } }, res => { r.writeHead(res.statusCode, res.headers); res.pipe(r); });
    p.on('error', () => { r.writeHead(502); r.end(); });
    return q.pipe(p);
  }
  let f = path.join(dist, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(dist)) f = dist;
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  const ok = fs.existsSync(f); if (!ok) f = path.join(dist, '404.html');
  r.writeHead(ok ? 200 : 404, { 'Content-Type': type[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(4173, '127.0.0.1', () => console.log('http://localhost:4173'));
