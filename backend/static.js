const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '../public');
const MIME_TYPES = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.ico': 'image/x-icon',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json',
};

// Serves files below public/ (including subdirectories such as public/js/).
async function serveStatic(pathname) {
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolved = path.resolve(PUBLIC_DIR, relative);
    if (!resolved.startsWith(PUBLIC_DIR + path.sep)) return new Response('Not found', { status: 404 });
    const file = Bun.file(resolved);
    if (!(await file.exists())) return new Response('Not found', { status: 404 });
    return new Response(file, { headers: { 'Content-Type': MIME_TYPES[path.extname(resolved)] || 'application/octet-stream' } });
}

module.exports = {
    serveStatic,
};
