const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../api/_lib');
const admin = require('../../api/admin');

const NOW = '2026-12-09T00:40:00.000Z';
const AT = '2026-12-08T22:00:00.000Z';
const url = '/api/admin?a=stats&days=1';
const view = (id, sessao, extra = {}) => ({ id, at: AT, tipo: 'view', path: '/', sessao, ...extra });
const lead = (id, extra = {}) => ({ id, created_at: AT, ...extra });

async function stats(t, { views = [], leads = [], rowLimit = Infinity, authenticated = true } = {}) {
  t.mock.method(Date, 'now', () => Date.parse(NOW));
  t.mock.method(L, 'session', () => authenticated ? { sub: 'test@example.invalid' } : null);
  const storage = t.mock.method(L, 'sb', async (path) => {
    const query = new URL(path, 'https://fixtures.invalid');
    const pageviews = query.pathname === '/pageviews';
    const key = pageviews ? 'at' : 'created_at';
    const filters = query.searchParams.getAll(key);
    const min = filters.find((f) => f.startsWith('gte.'))?.slice(4);
    const max = filters.find((f) => f.startsWith('lte.'))?.slice(4);
    const cursor = query.searchParams.get('and')?.match(/,id\.lt\.([^)]+)\)\)\)$/);
    const cursorAt = query.searchParams.get('and')?.match(/\.lt\.([^,]+),/);
    const rows = (pageviews ? views : leads).filter((row) =>
      (!min || Date.parse(row[key]) >= Date.parse(min)) &&
      (!max || Date.parse(row[key]) <= Date.parse(max)) &&
      (!cursor || Date.parse(row[key]) < Date.parse(cursorAt[1]) ||
       (Date.parse(row[key]) === Date.parse(cursorAt[1]) && row.id < (pageviews ? Number(cursor[1]) : cursor[1])))
    ).sort((a, b) => Date.parse(b[key]) - Date.parse(a[key]) || (a.id < b.id ? 1 : -1));
    const offset = Number(query.searchParams.get('offset') || 0);
    return rows.slice(offset, offset + Math.min(Number(query.searchParams.get('limit')), rowLimit));
  });
  const res = {
    setHeader() {},
    end(body) { this.body = JSON.parse(body); },
  };
  await admin({ method: 'GET', url, headers: {} }, res);
  return { ...res, calls: storage.mock.calls };
}

test('totals and graph share the same Brasília day and exclude future timestamps', async (t) => {
  const { body } = await stats(t, {
    views: [
      view(1, 'prior', { at: '2026-12-08T02:59:59.999Z', entrada: true }),
      view(2, 'start', { at: '2026-12-08T03:00:00.000Z', entrada: true }),
      view(3, 'now', { at: NOW, entrada: true }),
      view(4, 'future', { at: '2026-12-09T00:40:01.000Z', entrada: true }),
    ],
    leads: [
      lead('a', { created_at: '2026-12-08T02:50:00.000Z' }),
      lead('b', { created_at: '2026-12-08T03:00:00.000Z' }),
    ],
  });
  assert.deepEqual(body.periodo, { inicio: '2026-12-08T03:00:00.000Z', fim: NOW, fuso: 'America/Sao_Paulo' });
  assert.equal(body.totais.paginasVistas, 2);
  assert.equal(body.totais.contatos, 1);
  assert.deepEqual(body.diario, [{ dia: '2026-12-08', views: 2, leads: 1 }]);
});

test('rates pair activity with an eligible session and keep all saved contacts separate', async (t) => {
  const { body } = await stats(t, {
    views: [
      view(1, 'a', { entrada: true, canal: 'Google Ads' }),
      view(2, 'a', { entrada: true, canal: 'Google Ads' }),
      view(3, 'b', { entrada: true, canal: 'Google Ads' }),
      view(4, 'c'),
      view(5, null, { entrada: true, canal: 'Legado' }),
      view(6, 'a', { tipo: 'whatsapp' }),
      view(7, 'a', { tipo: 'whatsapp' }),
      view(8, 'a', { tipo: 'envio', clique: 'formulario' }),
      view(9, 'a', { tipo: 'envio', clique: 'formulario' }),
      view(10, 'b', { tipo: 'envio', clique: 'topo' }),
      view(11, 'orphan', { tipo: 'envio', clique: 'formulario' }),
      view(12, 'b', { tipo: 'email' }),
      view(13, 'b', { tipo: 'clique', clique: 'Orçamento' }),
      view(14, 'b', { tipo: 'clique', clique: 'Orçamento' }),
      view(15, 'c', { tipo: 'clique', clique: 'form_erro_envio' }),
      view(16, 'c', { tipo: 'form_inicio', clique: 'topo' }),
    ],
    leads: Array.from({ length: 5 }, (_, i) => lead(String(i), { canal: 'Google Ads' })),
  });
  assert.equal(body.totais.visitas, 4);
  assert.equal(body.totais.contatos, 5);
  assert.equal(body.totais.cliquesWhatsapp, 2);
  assert.equal(body.totais.cliquesCta, 2);
  assert.equal(body.totais.errosFormulario, 1);
  assert.equal(body.metricas.visitasMedidas, 3);
  assert.equal(body.metricas.sessoesConvertidas, 1);
  assert.equal(body.metricas.sessoesWhatsapp, 1);
  assert.equal(body.metricas.sessoesEmail, 1);
  assert.equal(body.metricas.sessoesCta, 1);
  assert.equal(body.metricas.sessoesFormulario, 1);
  assert.deepEqual(body.canais.find((c) => c.nome === 'Google Ads'), {
    nome: 'Google Ads', total: 2, contatos: 5, visitasMedidas: 2, sessoesConvertidas: 1,
  });
  assert.deepEqual(body.abandonos, []);
});

test('geography counts a session once and section rates exclude sessions without that page', async (t) => {
  const { body } = await stats(t, {
    views: [
      view(1, 'a', { entrada: true, pais: 'BR', cidade: 'Palmas', regiao: 'Tocantins' }),
      view(2, 'a', { path: '/software-sob-medida' }),
      view(3, 'b', { entrada: true, pais: 'BR', cidade: 'Palmas', regiao: 'Paraná' }),
      view(4, 'c', { entrada: true, path: '/software-sob-medida' }),
      view(5, 'a', { tipo: 'secao', clique: '/index#sobre' }),
      view(6, 'c', { tipo: 'secao', clique: '/index#sobre' }),
      view(7, 'orphan', { tipo: 'secao', clique: '/index#sobre' }),
    ],
  });
  assert.deepEqual(body.geo, { visitasMedidas: 3, comPais: 2, comRegiao: 2, comCidade: 2 });
  assert.deepEqual(body.cidades.map((c) => c.nome).sort(), ['Palmas · Paraná (BR)', 'Palmas · Tocantins (BR)']);
  assert.deepEqual(body.alcance, [{ pagina: 'Home', visitas: 2, secoes: [{ nome: 'sobre', total: 1, pct: 50 }] }]);
});

test('duration coverage excludes missing samples and the scrolling average includes zero', async (t) => {
  const { body } = await stats(t, {
    views: [
      view(1, 'a'),
      view(2, 'b'),
      view(3, 'c'),
      view(4, 'a', { tipo: 'tempo', duracao: 0, rolagem: 0 }),
      view(5, 'b', { tipo: 'tempo', duracao: 20, rolagem: 100 }),
    ],
  });
  assert.equal(body.metricas.sessoesComTempo, 2);
  assert.equal(body.metricas.tempoMedio, 10);
  assert.equal(body.metricas.rejeicao, 50);
  assert.equal(body.metricas.paginasComRolagem, 2);
  assert.equal(body.metricas.rolagemMedia, 50);
});

test('paginates views and contacts beyond a small backend row limit with equal timestamps', async (t) => {
  const { body, calls } = await stats(t, {
    views: Array.from({ length: 5 }, (_, i) => view(i + 1, String(i))),
    leads: Array.from({ length: 5 }, (_, i) => lead(String(i))),
    rowLimit: 2,
  });
  assert.equal(body.totais.paginasVistas, 5);
  assert.equal(body.totais.contatos, 5);
  assert.equal(body.truncated, false);
  assert.ok(calls.every(({ arguments: [q] }) => q.includes('.desc,id.desc')));
});

test('without a valid admin session there are no database analytics reads', async (t) => {
  const { statusCode, calls } = await stats(t, { authenticated: false });
  assert.equal(statusCode, 401);
  assert.equal(calls.length, 0);
});
