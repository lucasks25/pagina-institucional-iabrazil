'use strict';

const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function storage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    get length() { return items.size; },
    key: index => Array.from(items.keys())[index],
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key),
  };
}

function browser({ choice, responses = [], params = '', sessionStorage = storage() } = {}) {
  const localStorage = storage(choice ? { 'iabr-analytics-consent-v1': choice } : {});
  const requests = [];
  const thirdPartyScripts = [];
  class Element extends EventTarget {
    constructor() {
      super();
      this.children = new Map();
      this.checked = false;
      this.attributes = {};
    }
    querySelector(selector) {
      if (!this.children.has(selector)) this.children.set(selector, new Element());
      return this.children.get(selector);
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    focus() {}
    append() {}
    click() { this.dispatchEvent(new Event('click')); }
  }

  const document = new Element();
  Object.assign(document, {
    documentElement: { lang: 'pt-BR', scrollHeight: 1200 },
    currentScript: { src: 'https://www.iabrazil.com/js/privacy-consent.js' },
    visibilityState: 'visible', createElement: () => new Element(),
    body: { append: (node) => { document.banner = node; } },
    head: { append: (script) => thirdPartyScripts.push(script.src) },
    querySelectorAll: () => [],
  });
  const events = new EventTarget();
  const context = vm.createContext({
    window: null, document, localStorage, sessionStorage,
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    location: new URL('https://www.iabrazil.com/' + params), history: { replaceState() {} },
    crypto: webcrypto, navigator: { userAgent: 'Browser' },
    Event, URL, URLSearchParams, Blob, AbortController,
    scrollY: 0, innerHeight: 600, setInterval: () => 1, clearInterval() {},
    setTimeout: callback => { callback(); return 1; }, clearTimeout() {},
    async fetch(_url, request) {
      requests.push(JSON.parse(request.body));
      const status = responses.shift() || 200;
      return { status, ok: status === 200, json: async () => ({ ok: status === 200 }) };
    },
  });
  context.window = context;
  for (const name of ['privacy-consent', 'track']) {
    vm.runInContext(readFileSync(resolve(__dirname, '../../js', name + '.js'), 'utf8'), context);
  }
  return { context, document, requests, localStorage, thirdPartyScripts };
}

test('existing consent and the essential-only option never authorize IP storage', () => {
  const existing = browser({ choice: 'accepted_ads_v2' });
  assert.equal(existing.requests.length, 1);
  assert.equal(existing.requests[0].network, undefined);
  assert.equal(existing.thirdPartyScripts.length, 1);
  const fresh = browser();
  fresh.document.banner.querySelector('#privacy-consent-network').checked = true;
  fresh.document.banner.querySelector('.privacy-consent-minimum').click();
  assert.equal(fresh.context.IABRPrivacy.allowsNetworkDetails(), false);
  assert.equal(fresh.requests.length, 0);
});

test('the Google Ads base tag uses the standard configuration once after ads consent', () => {
  const { context, document, thirdPartyScripts } = browser({ choice: 'accepted' });
  assert.deepEqual(thirdPartyScripts, []);
  const allowAds = document.banner.querySelector('.privacy-consent-ads');
  allowAds.click();
  allowAds.click();
  assert.deepEqual(thirdPartyScripts, ['https://www.googletagmanager.com/gtag/js?id=AW-18618252788']);
  const commands = Array.from(context.dataLayer, args => Array.from(args));
  const config = commands.filter(([command]) => command === 'config');
  assert.deepEqual(config, [['config', 'AW-18618252788']]);
  assert.equal(commands[0][2].ad_personalization, 'denied');
  assert.equal(commands[1][2].ad_storage, 'granted');
});

test('explicit IP permission marks one view per tab and leaves ads optional', () => {
  const sessionStorage = storage();
  const { context, document, requests, localStorage, thirdPartyScripts } = browser({ sessionStorage });
  document.banner.querySelector('#privacy-consent-network').checked = true;
  document.banner.querySelector('.privacy-consent-accept').click();
  assert.equal(context.IABRPrivacy.allowsNetworkDetails(), true);
  assert.equal(requests[0].network, true);
  assert.match(requests[0].eid, /^[0-9a-f-]{36}$/);
  assert.equal(thirdPartyScripts.length, 0);
  assert.equal(browser({ choice: localStorage.getItem('iabr-analytics-consent-v1'), sessionStorage }).requests[0].network, undefined);
});

test('a transient response retries with the same event ID', async () => {
  const { requests } = browser({ choice: 'accepted', responses: [503, 200] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.ok(requests[0].eid);
});

test('turning on IP permission on an open page never creates a duplicate pageview', () => {
  const sessionStorage = storage();
  const { context, requests } = browser({ choice: 'accepted', sessionStorage });
  const { document } = context;
  document.banner.querySelector('#privacy-consent-network').checked = true;
  document.banner.querySelector('.privacy-consent-accept').click();
  assert.equal(requests.length, 1);
  const navigation = browser({ choice: 'accepted_network', sessionStorage });
  assert.equal(navigation.requests[0].entry, false);
  assert.equal(navigation.requests[0].network, true);
});

test('a restored page records a view on return without creating a new session', () => {
  const { context, requests } = browser({ choice: 'accepted' });
  const restored = new Event('pageshow');
  Object.defineProperty(restored, 'persisted', { value: true });
  context.dispatchEvent(restored);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].t, 'view');
  assert.equal(requests[1].entry, false);
  assert.equal(requests[1].sid, requests[0].sid);
  assert.notEqual(requests[1].eid, requests[0].eid);
});

test('separate clicks count separately even for the same action', () => {
  const { document, requests } = browser({ choice: 'accepted' });
  const link = {
    getAttribute(name) { return name === 'href' ? '/cases' : null; },
    hasAttribute: () => false,
    matches: () => false,
    closest: () => null,
    tagName: 'A',
    textContent: 'Ver projetos',
  };
  for (const type of ['click', 'auxclick']) {
    const event = new Event(type);
    Object.defineProperties(event, {
      isTrusted: { value: true },
      button: { value: type === 'auxclick' ? 1 : 0 },
      target: { value: { closest: () => link } },
    });
    document.dispatchEvent(event);
  }
  const clicks = requests.filter(event => event.t === 'clique');
  assert.equal(clicks.length, 2);
  assert.equal(clicks[0].label, 'Ver projetos');
  assert.notEqual(clicks[0].eid, clicks[1].eid);
});
