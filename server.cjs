/**
 * Minimal static server for the production build.
 * Used by the one-click desktop launcher (Edge --app window) and by `pnpm start`.
 */
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, 'dist')
const PORT = Number(process.env.PORT || 5199)
const HOST = '127.0.0.1'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.epub': 'application/epub+zip',
  '.txt': 'text/plain; charset=utf-8',
}

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error('dist/index.html not found. Run `pnpm build` first.')
  process.exit(1)
}

let lastHit = Date.now()

const server = http.createServer((req, res) => {
  lastHit = Date.now()
  let pathname = '/'
  try {
    pathname = decodeURIComponent((req.url || '/').split('?')[0])
  } catch {
    res.writeHead(400).end('Bad request')
    return
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html'
  const file = path.normalize(path.join(ROOT, pathname))
  const relative = path.relative(ROOT, file)
  if (!relative || relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) {
    res.writeHead(403).end('Forbidden')
    return
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found')
      return
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(data)
  })
})

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`Edge Reader is already served on http://${HOST}:${PORT}`)
    process.exit(0)
  }
  throw err
})

server.listen(PORT, HOST, () => {
  console.log(`Edge Reader on http://${HOST}:${PORT}`)
})

// Keep the helper process tidy: exit after 45 idle minutes.
setInterval(
  () => {
    if (Date.now() - lastHit > 45 * 60 * 1000) process.exit(0)
  },
  5 * 60 * 1000,
).unref()
