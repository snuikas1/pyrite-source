// Serves the render test on 127.0.0.1:<port>: /test.html, /stub.js from this folder, everything else from the build's extension folder.
const http = require('http');
const fs = require('fs');
const path = require('path');
const [ext, port] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json' };
http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const local = p === '/test.html' || p === '/stub.js';
  const file = path.join(local ? __dirname : ext, path.normalize(p).replace(/^([/\\])+/, ''));
  if (!file.startsWith(local ? __dirname : ext)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}).listen(Number(port), '127.0.0.1', () => console.log('serving', ext, 'on', port));
