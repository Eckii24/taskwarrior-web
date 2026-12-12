const { describe, test, expect } = require('bun:test');

const { createRouter } = require('../../backend/router.js');
const { request } = require('../request.js');

const notFound = () => new Response('fallback', { status: 404 });

describe('router', () => {
    test('matches params, decodes them and falls back for unknown paths', async () => {
        const app = createRouter(notFound);
        app.get('/api/items/:id', (req, res) => res.json({ id: req.params.id }));

        expect((await request(app).get('/api/items/a%20b')).body).toEqual({ id: 'a b' });
        expect((await request(app).get('/api/items/%E0%A4%A')).status).toBe(400);
        expect((await request(app).get('/api/items')).text).toBe('fallback');
        expect((await request(app).post('/api/items/1')).text).toBe('fallback');
    });

    test('answers thrown errors with 500 and Taskwarrior stderr when present', async () => {
        const app = createRouter(notFound);
        app.get('/plain', () => { throw new Error('boom'); });
        app.get('/task', () => { throw Object.assign(new Error('Command failed'), { stderr: 'No matches.\n' }); });

        const plain = await request(app).get('/plain');
        expect(plain.status).toBe(500);
        expect(plain.body).toEqual({ success: false, error: 'boom' });
        expect((await request(app).get('/task')).body).toEqual({ success: false, error: 'No matches.' });
    });

    test('limits the body size per route (default 100 KiB)', async () => {
        const app = createRouter(notFound);
        app.put('/small', (req, res) => res.json({ size: req.body.length }));
        app.put('/large', (req, res) => res.json({ size: req.body.length }), { maxBodyBytes: 200 * 1024 });
        const body = 'x'.repeat(150 * 1024);

        expect((await request(app).put('/small').set('Content-Type', 'text/plain').send(body)).status).toBe(413);
        const large = await request(app).put('/large').set('Content-Type', 'text/plain').send(body);
        expect(large.status).toBe(200);
        expect(large.body.size).toBe(body.length);
    });
});
