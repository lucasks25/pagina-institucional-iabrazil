'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const lib = require('../../api/_lib');
const track = require('../../api/track');
const admin = require('../../api/admin');

process.env.SESSION_SECRET = 'local-test-only-secret-with-more-than-32-characters';

function response() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = JSON.parse(body); },
  };
}

const eid = '618751ca-d125-4dda-b06a-3f2492e3818b';
const headers = {
  origin: 'https://www.iabrazil.com',
  'user-agent': 'Mozilla/5.0 AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
  'x-vercel-forwarded-for': '2001:db8::1',
  'x-forwarded-for': '192.0.2.20',
  'x-vercel-ip-city': 'S%C3%A3o%20Paulo',
  'x-vercel-ip-country-region': 'SP',
  'x-vercel-ip-country': 'BR',
};

async function event(body, overrides = {}) {
  const res = response();
  await track({ method: 'POST', headers: { ...headers, ...overrides }, body: { path: '/', eid, ...body } }, res);
  return res;
}

function record(t, behavior = () => null) {
  const calls = [];
  t.mock.method(Math, 'random', () => 0.5);
  t.mock.method(lib, 'sb', async (path, options) => {
    calls.push({ path, ...options });
    return behavior(path, options);
  });
  return calls;
}

test('only a supported event type can increment traffic', async (t) => {
  const calls = record(t);
  const result = await event({ t: 'inventado' });
  assert.equal(result.statusCode, 400);
  assert.equal(calls.length, 0);
});

test('retryable events use an idempotency key without keeping an IP in pageviews', async (t) => {
  const calls = record(t);
  const result = await event({ t: 'view', entry: true });
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, 'pageviews?on_conflict=event_id');
  assert.match(calls[0].prefer, /resolution=ignore-duplicates/);
  assert.equal(calls[0].body.event_id, eid);
  assert.equal(calls[0].body.cidade, 'São Paulo');
  assert.equal(Object.hasOwn(calls[0].body, 'ip'), false);
});

test('an explicit opt-in stores validated platform IP in a separate record', async (t) => {
  const calls = record(t);
  const result = await event({ t: 'view', network: true, ip: '192.0.2.100', path: '/?sensitive=1' });
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].path, 'visit_network_details?on_conflict=event_id');
  assert.deepEqual(calls[1].body, { event_id: eid, ip: '2001:db8::1', path: '/', pais: 'BR', regiao: 'São Paulo', cidade: 'São Paulo' });
});

test('string flags, click events and untrusted or invalid addresses never store a full IP', async (t) => {
  const calls = record(t);
  await event({ t: 'view', network: 'true' });
  await event({ t: 'whatsapp', network: true });
  await event({ t: 'view', network: true }, { 'x-vercel-forwarded-for': '' });
  await event({ t: 'view', network: true }, { 'x-vercel-forwarded-for': 'invalid' });
  assert.equal(calls.length, 4);
  assert.ok(calls.every((call) => call.path.startsWith('pageviews')));
});

test('without the migration, views and click details still reach existing analytics', async (t) => {
  const calls = record(t, (path) => {
    if (path.includes('event_id')) throw Object.assign(new Error('missing column'), { status: 400 });
  });
  const result = await event({ t: 'clique', label: 'Abrir detalhes' });
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.clique, 'Abrir detalhes');
  assert.equal(Object.hasOwn(calls[1].body, 'event_id'), false);
});

test('visitor estimate rotates at midnight in Brasília instead of 21h', (t) => {
  const now = t.mock.method(Date, 'now', () => Date.parse('2026-12-10T00:30:00Z'));
  const req = { headers };
  const first = lib.dailyVisitor(req);
  now.mock.mockImplementation(() => Date.parse('2026-12-09T23:30:00Z'));
  assert.equal(lib.dailyVisitor(req), first);
  now.mock.mockImplementation(() => Date.parse('2026-12-10T03:00:00Z'));
  assert.notEqual(lib.dailyVisitor(req), first);
});

test('recent network details require an admin session and are limited by date', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-09T12:00:00Z'));
  const rows = [{ ip: '2001:db8::1', path: '/', at: '2026-12-09T11:00:00Z' }];
  const calls = record(t, () => rows);
  const req = { method: 'GET', url: '/api/admin?a=activity', headers: {} };
  const signedOut = response();
  await admin(req, signedOut);
  assert.equal(signedOut.statusCode, 401);
  assert.equal(calls.length, 0);
  const login = response();
  lib.setSession(req, login, 'admin@example.invalid');
  req.headers.cookie = login.headers['Set-Cookie'].split(';')[0];
  const signedIn = response();
  await admin(req, signedIn);
  assert.equal(signedIn.headers['Cache-Control'], 'no-store');
  assert.deepEqual(signedIn.body, { ok: true, ready: true, rows });
  const query = new URL(calls[0].path, 'https://db.example.invalid');
  assert.equal(query.searchParams.get('at'), 'gte.2026-12-02T12:00:00.000Z');
  assert.equal(query.searchParams.get('limit'), '50');
});

test('the activity tab stays usable before the migration is installed', async (t) => {
  record(t, () => { throw Object.assign(new Error('missing table'), { status: 404 }); });
  const req = { method: 'GET', url: '/api/admin?a=activity', headers: {} };
  const login = response();
  lib.setSession(req, login, 'admin@example.invalid');
  req.headers.cookie = login.headers['Set-Cookie'].split(';')[0];
  const res = response();
  await admin(req, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, ready: false, rows: [] });
});
