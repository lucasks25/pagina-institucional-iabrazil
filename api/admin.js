'use strict';
/* IA BRAZIL — painel interno. Rota: /api/admin?a=login|logout|me|list|update|remove
   Só quem entra com e-mail e senha recebe um cookie de sessão (HttpOnly, assinado); sem ele, nada é lido. */
const L = require('./_lib');

const FAIL_MAX = 6;          // tentativas erradas por visitante
const FAIL_WINDOW = 15 * 60; // em 15 minutos
const contactsFilter = `or=(origem.is.null,origem.neq.${encodeURIComponent(L.NEWSLETTER_ORIGIN)})`;

module.exports = async (req, res) => {
  const action = String((req.query && req.query.a) || new URL(req.url, 'http://x').searchParams.get('a') || '');
  const mutating = req.method !== 'GET';
  if (mutating && (!L.originOk(req) || req.headers['x-iabr'] !== '1')) return L.send(res, 403, { ok: false });

  try {
    if (action === 'login' && req.method === 'POST') return await login(req, res);
    if (action === 'logout' && req.method === 'POST') { L.clearSession(req, res); return L.send(res, 200, { ok: true }); }

    const s = L.session(req);
    if (!s) return L.send(res, 401, { ok: false });

    if (action === 'me' && req.method === 'GET') return L.send(res, 200, { ok: true, email: s.sub });
    if (action === 'list' && req.method === 'GET') return await list(res);
    if (action === 'newsletter' && req.method === 'GET') return await newsletter(res);
    if (action === 'stats' && req.method === 'GET') return await stats(req, res);
    if (action === 'activity' && req.method === 'GET') return await activity(res);
    if (action === 'update' && req.method === 'PATCH') return await update(req, res);
    if (action === 'remove' && req.method === 'DELETE') return await remove(req, res);
    return L.send(res, 404, { ok: false });
  } catch (err) {
    console.error('admin:', err && err.message, err && err.status);
    return L.send(res, err && err.message === 'config' ? 503 : 502, { ok: false, error: 'indisponivel' });
  }
};

// Tira espaços e aspas que às vezes vêm junto quando o valor é colado no painel da Vercel
const unquote = (v) => String(v || '').trim().replace(/^["']+|["']+$/g, '').trim();

async function login(req, res) {
  const adminEmail = unquote(process.env.ADMIN_EMAIL).toLowerCase();
  const hash = unquote(process.env.ADMIN_PASSWORD_HASH);
  const plain = unquote(process.env.ADMIN_PASSWORD); // alternativa mais simples ao hash
  if (!adminEmail || (!hash && !plain)) throw new Error('config');

  const who = L.visitor(req);
  if (await L.tooMany('login', who, FAIL_MAX, FAIL_WINDOW)) return L.send(res, 429, { ok: false, error: 'limite' });

  const body = await L.readBody(req, 2000).catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
  const password = String(body.password || '').slice(0, 200);

  // Todas as conferências sempre rodam, para a resposta não mostrar qual delas errou
  const okEmail = L.equalText(email, adminEmail);
  const okHash = L.checkPassword(password, hash);
  const okPlain = plain ? L.equalText(password, plain) : false;
  if (okEmail && (okHash || okPlain)) {
    L.setSession(req, res, adminEmail);
    return L.send(res, 200, { ok: true, email: adminEmail });
  }
  // Motivo só no log do servidor (Vercel > Logs), sem valores secretos
  console.error('login recusado:', JSON.stringify({ emailConfere: okEmail, hashConfere: okHash, senhaSimplesConfere: okPlain, hashPartes: hash ? hash.split(':').length : 0, hashTamanho: hash.length, temSenhaSimples: !!plain }));
  await L.hit('login', who);
  await L.wait(700);
  return L.send(res, 401, { ok: false, error: 'credenciais' });
}

async function listRows(query) {
  const rows = [];
  for (let page = 0; page < 50; page += 1) {
    const chunk = await L.sb(`leads?${query}&order=created_at.desc,id.desc&limit=1000&offset=${page * 1000}`);
    rows.push(...chunk);
    if (chunk.length < 1000) break;
  }
  return rows;
}

async function list(res) {
  const leads = await listRows(`select=*&${contactsFilter}`);
  return L.send(res, 200, { ok: true, leads });
}

async function newsletter(res) {
  const subscribers = await listRows(`select=email,created_at&origem=eq.${encodeURIComponent(L.NEWSLETTER_ORIGIN)}`);
  return L.send(res, 200, { ok: true, subscribers });
}

async function activity(res) {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  try {
    const rows = await L.sb(`visit_network_details?select=at,ip,cidade,regiao,pais,path&at=gte.${encodeURIComponent(since)}&order=at.desc,event_id.desc&limit=50`);
    return L.send(res, 200, { ok: true, ready: true, rows });
  } catch (err) {
    if (err?.status !== 404) throw err;
    return L.send(res, 200, { ok: true, ready: false, rows: [] });
  }
}

async function update(req, res) {
  const id = String((req.query && req.query.id) || new URL(req.url, 'http://x').searchParams.get('id') || '');
  if (!L.UUID.test(id)) return L.send(res, 400, { ok: false });
  const body = await L.readBody(req, 8000).catch(() => ({}));
  const patch = {};
  if ('status' in body) {
    if (!L.STATUS.includes(body.status)) return L.send(res, 400, { ok: false });
    patch.status = body.status;
  }
  if ('notas' in body) patch.notas = L.clean(body.notas, 'notas') || null;
  // Qualificação registrada pelo painel depois da conversa (cargo, tamanho, faturamento, uso de IA)
  L.QUALIFICACAO.forEach((k) => { if (k in body) patch[k] = L.clean(body[k], k) || null; });
  // Valor da proposta ou do contrato, em reais (vai junto das conversões importadas no Google Ads)
  if ('valor' in body) {
    if (body.valor === null || body.valor === '') patch.valor = null;
    else {
      const v = Number(body.valor);
      if (!Number.isFinite(v) || v < 0 || v >= 1e9) return L.send(res, 400, { ok: false });
      patch.valor = Math.round(v * 100) / 100;
    }
  }
  if (!Object.keys(patch).length) return L.send(res, 400, { ok: false });
  let rows;
  try {
    rows = await L.sb(`leads?id=eq.${id}&${contactsFilter}`, { method: 'PATCH', body: patch, prefer: 'return=representation' });
  } catch (err) {
    // Coluna nova ainda não existe no banco: o SQL atualizado precisa ser rodado
    if (err && err.status === 400) return L.send(res, 409, { ok: false, error: 'sql' });
    throw err;
  }
  if (!rows || !rows.length) return L.send(res, 404, { ok: false });
  return L.send(res, 200, { ok: true, lead: rows[0] });
}

async function remove(req, res) {
  const id = String((req.query && req.query.id) || new URL(req.url, 'http://x').searchParams.get('id') || '');
  if (!L.UUID.test(id)) return L.send(res, 400, { ok: false });
  const rows = await L.sb(`leads?id=eq.${id}&${contactsFilter}`, { method: 'DELETE', prefer: 'return=representation' });
  if (!rows || !rows.length) return L.send(res, 404, { ok: false });
  return L.send(res, 200, { ok: true });
}

/* Resumo das visitas e de onde vêm os contatos. Soma tudo aqui no servidor e manda só os totais. */
const top = (map, n = 10) => Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, n).map(([nome, total]) => ({ nome, total }));
const bump = (map, k, by = 1) => { if (k) map.set(k, (map.get(k) || 0) + by); };
const field = (msg, ...names) => {
  for (const n of names) {
    const m = String(msg || '').match(new RegExp(`(?:^|\\n)${n}:\\s*([^\\n]+)`, 'i'));
    if (m) return m[1].trim().slice(0, 60);
  }
  return '';
};
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const NEW = 'navegador,sistema,regiao,sessao,duracao,rolagem,clique';
const DAY_MS = 86400000;
const BRASILIA_OFFSET_MS = 3 * 3600000;
const brt = (time) => new Date(new Date(time).getTime() - BRASILIA_OFFSET_MS);
const day = (time) => brt(time).toISOString().slice(0, 10);
const pageKey = (path) => path.replace(/\.html$/, '').replace(/\/$/, '') || '/index';
const UNKNOWN_SOURCE = 'Sem origem registrada';

// O ID desempata registros com o mesmo horário e mantém o cursor estável durante novas inserções.
async function statsRows(table, time, columns, start, end, max, filter = '') {
  const rows = [];
  let cursor = '';
  const query = `${table}?select=id,${columns}&${time}=gte.${encodeURIComponent(start)}&${time}=lte.${encodeURIComponent(end)}&order=${time}.desc,id.desc${filter}`;
  while (rows.length <= max) {
    const limit = Math.min(1000, max - rows.length + 1);
    const chunk = await L.sb(`${query}&limit=${limit}${cursor}`);
    if (!chunk.length) break;
    rows.push(...chunk);
    const last = chunk[chunk.length - 1];
    const at = encodeURIComponent(last[time]);
    const next = `&and=(or(${time}.lt.${at},and(${time}.eq.${at},id.lt.${last.id})))`;
    if (next === cursor) throw new Error('cursor repetido nas estatísticas');
    cursor = next;
  }
  return { rows: rows.slice(0, max), truncated: rows.length > max };
}

async function stats(req, res) {
  const q = new URL(req.url, 'http://x').searchParams;
  const days = Math.min(Math.max(parseInt(q.get('days') || '30', 10) || 30, 1), 365);
  const now = Date.now();
  const firstDay = day(now - (days - 1) * DAY_MS);
  const inicio = new Date(`${firstDay}T00:00:00-03:00`).toISOString();
  const fim = new Date(now).toISOString();
  const base = 'at,tipo,path,entrada,canal,detalhe,pais,cidade,dispositivo,vid,utm_campaign';

  let pageviewResult;
  let extra = true;
  const getViews = (columns) => statsRows('pageviews', 'at', columns, inicio, fim, 40000);
  try {
    pageviewResult = await getViews(`${base},${NEW}`);
  } catch (err) {
    if (err?.status === 404) return L.send(res, 200, { ok: true, ready: false });
    if (err?.status !== 400) throw err;
    extra = false;
    try {
      pageviewResult = await getViews(base);
    } catch (legacyErr) {
      if (legacyErr?.status === 400 || legacyErr?.status === 404) return L.send(res, 200, { ok: true, ready: false });
      throw legacyErr;
    }
  }

  const leadBase = 'created_at,status,canal,parcial,mensagem';
  const leadProfile = ',cargo,tamanho_empresa,faturamento,ja_ia';
  const leadSchemas = [
    `${leadBase}${leadProfile},valor,qualificado_em,proposta_em`,
    `${leadBase}${leadProfile}`, leadBase, 'created_at,status,parcial,mensagem', 'created_at,parcial',
  ];
  let leadResult;
  for (const columns of leadSchemas) {
    try {
      leadResult = await statsRows('leads', 'created_at', columns, inicio, fim, 50000, `&${contactsFilter}`);
      break;
    } catch (err) {
      if (err?.status !== 400 || columns === leadSchemas.at(-1)) throw err;
    }
  }

  const daily = new Map(), pages = new Map(), canais = new Map(), paises = new Map(), cidades = new Map(), devs = new Map(), camps = new Map(), refs = new Map();
  const navs = new Map(), sists = new Map(), regs = new Map(), cliques = new Map(), casos = new Map(), abandonos = new Map(), horas = Array(24).fill(0), semana = Array(7).fill(0);
  const visitors = new Set(), leadsByCanal = new Map(), sess = new Map();
  const secoes = new Map(), sessPorPagina = new Map();
  const measuredBySource = new Map(), convertedBySource = new Map();
  const geo = { visitasMedidas: 0, comPais: 0, comRegiao: 0, comCidade: 0 };
  let pageviews = 0, whats = 0, emails = 0, cta = 0, formErrors = 0, legacyVisits = 0;
  const etapa = { interesse: 0, recebidos: 0, qualificados: 0, propostas: 0, vendas: 0, perdidos: 0, valorPropostas: 0, valorVendas: 0 };
  for (let i = days - 1; i >= 0; i -= 1) daily.set(day(now - i * DAY_MS), { views: 0, leads: 0 });
  const getSession = (id) => {
    if (!id) return null;
    if (!sess.has(id)) sess.set(id, { views: 0, duration: 0, scroll: new Map() });
    return sess.get(id);
  };
  function registerOrigin(entry, measured) {
    const name = entry ? entry.canal || 'Direto' : UNKNOWN_SOURCE;
    bump(canais, name);
    if (entry?.detalhe && name !== 'Direto') bump(refs, `${name} · ${entry.detalhe}`);
    if (entry?.utm_campaign) bump(camps, entry.utm_campaign);
    if (measured) {
      bump(measuredBySource, name);
      if (measured.envio) bump(convertedBySource, name);
    }
  }

  for (const v of pageviewResult.rows) {
    const d = day(v.at);
    const slot = daily.get(d);
    if (!slot) continue;
    const ss = getSession(v.sessao);
    switch (v.tipo) {
      case 'whatsapp':
        whats += 1;
        if (ss) { ss.ev = true; ss.whats = true; }
        continue;
      case 'email':
        emails += 1;
        if (ss) { ss.ev = true; ss.email = true; }
        continue;
      case 'tempo':
        if (ss && Number.isFinite(v.duracao)) { ss.duration += v.duracao; ss.hasTime = true; }
        if (ss && Number.isFinite(v.rolagem)) ss.scroll.set(v.path, Math.max(ss.scroll.get(v.path) || 0, v.rolagem));
        continue;
      case 'clique':
        if (ss) ss.ev = true;
        if (/^form_erro_/.test(v.clique || '')) { formErrors += 1; continue; }
        cta += 1;
        bump(cliques, v.clique);
        if (ss) ss.cta = true;
        continue;
      case 'case_view':
        bump(casos, v.clique);
        continue;
      case 'campo':
        // As linhas vêm da mais recente para a mais antiga.
        if (ss && !ss.ultimoCampo) ss.ultimoCampo = v.clique;
        continue;
      case 'secao':
        if (ss && v.clique) {
          if (!secoes.has(v.clique)) secoes.set(v.clique, new Set());
          secoes.get(v.clique).add(v.sessao);
        }
        continue;
      case 'form_inicio':
      case 'envio':
        if (ss) {
          ss.ev = true;
          if (v.clique === 'topo') ss.topo = true;
          else if (v.tipo === 'envio') ss.envio = true;
          else ss.inicio = true;
        }
        continue;
      case 'view':
        break;
      default:
        continue;
    }
    pageviews += 1;
    slot.views += 1;
    bump(pages, v.path);
    if (ss) {
      ss.views += 1;
      const page = pageKey(v.path);
      if (!sessPorPagina.has(page)) sessPorPagina.set(page, new Set());
      sessPorPagina.get(page).add(v.sessao);
      if (v.entrada) ss.entry = v;
      if (v.pais || v.cidade || v.regiao) ss.location = v;
    } else if (v.entrada) {
      legacyVisits += 1;
      registerOrigin(v);
    }
    if (v.vid) visitors.add(`${d}|${v.vid}`);
    const b = brt(v.at);
    horas[b.getUTCHours()] += 1;
    semana[b.getUTCDay()] += 1;
    bump(devs, v.dispositivo || 'Desconhecido');
    if (extra) { bump(navs, v.navegador); bump(sists, v.sistema); }
  }

  const perfil = { tamanho: new Map(), faturamento: new Map(), jaIa: new Map(), cargo: new Map() };
  for (const l of leadResult.rows) {
    const slot = daily.get(day(l.created_at));
    if (!slot) continue;
    if (l.parcial) { etapa.interesse += 1; continue; }
    etapa.recebidos += 1;
    slot.leads += 1;
    bump(leadsByCanal, l.canal || UNKNOWN_SOURCE);
    const valor = Number(l.valor) || 0;
    const proposta = l.status === 'proposta' || l.status === 'fechado' || l.proposta_em;
    if (proposta || l.status === 'qualificado' || l.qualificado_em) etapa.qualificados += 1;
    if (proposta) { etapa.propostas += 1; etapa.valorPropostas += valor; }
    if (l.status === 'fechado') { etapa.vendas += 1; etapa.valorVendas += valor; }
    if (l.status === 'perdido') etapa.perdidos += 1;
    bump(perfil.tamanho, l.tamanho_empresa || field(l.mensagem, 'Tamanho da empresa', 'Company size'));
    bump(perfil.faturamento, l.faturamento || field(l.mensagem, 'Faturamento mensal', 'Monthly revenue'));
    bump(perfil.jaIa, l.ja_ia || field(l.mensagem, 'Já implementou IA', 'Already implemented AI'));
    bump(perfil.cargo, l.cargo || field(l.mensagem, 'Cargo', 'Role'));
  }

  // Sessões com ao menos uma visualização compõem a base das taxas.
  const lista = Array.from(sess.values()).filter((x) => x.views > 0);
  const n = lista.length;
  geo.visitasMedidas = n;
  for (const x of lista) {
    registerOrigin(x.entry, x);
    if (x.ultimoCampo && !x.envio) bump(abandonos, x.ultimoCampo);
    const { pais, cidade, regiao } = x.location || {};
    if (pais) { geo.comPais += 1; bump(paises, pais); }
    if (regiao) { geo.comRegiao += 1; bump(regs, regiao); }
    if (cidade) {
      geo.comCidade += 1;
      bump(cidades, `${cidade}${regiao ? ` · ${regiao}` : ''}${pais && !regiao?.endsWith(`(${pais})`) ? ` (${pais})` : ''}`);
    }
  }
  const comTempo = lista.filter((x) => x.hasTime);
  const scrolls = lista.flatMap((x) => Array.from(x.scroll.values()));
  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const count = (predicate) => lista.filter(predicate).length;
  const metricas = n ? {
    visitasMedidas: n,
    sessoesConvertidas: count((x) => x.envio),
    sessoesWhatsapp: count((x) => x.whats),
    sessoesEmail: count((x) => x.email),
    sessoesCta: count((x) => x.cta),
    sessoesFormulario: count((x) => x.inicio || x.envio),
    sessoesComTempo: comTempo.length,
    paginasComRolagem: scrolls.length,
    tempoMedio: comTempo.length ? Math.round(avg(comTempo.map((x) => x.duration))) : null,
    paginasPorVisita: Math.round(avg(lista.map((x) => x.views)) * 10) / 10,
    rejeicao: comTempo.length ? Math.round((comTempo.filter((x) => x.views === 1 && x.duration < 10 && !x.ev).length / comTempo.length) * 1000) / 10 : null,
    rolagemMedia: scrolls.length ? Math.round(avg(scrolls)) : null,
  } : null;
  const funil = n ? [
    { etapa: 'Visitaram o site', total: n },
    { etapa: 'Exploraram (2+ páginas ou 30s+)', total: count((x) => x.views >= 2 || x.duration >= 30) },
    { etapa: 'Começaram um contato (WhatsApp, e-mail ou formulário)', total: count((x) => x.whats || x.email || x.inicio || x.topo || x.envio) },
    { etapa: 'Enviaram o formulário completo', total: metricas.sessoesConvertidas },
  ] : null;

  const channelRow = (nome, total) => ({
    nome, total, contatos: leadsByCanal.get(nome) || 0,
    visitasMedidas: measuredBySource.get(nome) || 0, sessoesConvertidas: convertedBySource.get(nome) || 0,
  });
  const canalTabela = top(canais, 12).map(({ nome, total }) => channelRow(nome, total));
  const channelNames = new Set(canalTabela.map(({ nome }) => nome));
  leadsByCanal.forEach((_, nome) => { if (!channelNames.has(nome)) canalTabela.push(channelRow(nome, canais.get(nome) || 0)); });

  const sectionPages = new Map();
  for (const [key, sessions] of secoes) {
    const [path, nome] = key.split('#');
    const opened = sessPorPagina.get(path);
    if (!nome || !opened?.size) continue;
    let total = 0;
    for (const id of sessions) if (opened.has(id)) total += 1;
    if (!total) continue;
    if (!sectionPages.has(path)) sectionPages.set(path, []);
    sectionPages.get(path).push({ nome, total, pct: Math.round((total / opened.size) * 100) });
  }
  const pageLabels = { '/index': 'Home', '/software-sob-medida': 'Landing de anúncios' };
  const alcance = Array.from(sectionPages, ([path, secoes]) => ({
    pagina: pageLabels[path] || path,
    visitas: sessPorPagina.get(path).size,
    secoes: secoes.sort((a, b) => b.total - a.total),
  }));
  const truncamentos = { eventos: pageviewResult.truncated, contatos: leadResult.truncated };
  return L.send(res, 200, {
    ok: true, ready: true, days, truncated: truncamentos.eventos || truncamentos.contatos, truncamentos, extra,
    periodo: { inicio, fim, fuso: 'America/Sao_Paulo' },
    totais: {
      visitas: n + legacyVisits, paginasVistas: pageviews, visitantes: visitors.size, contatos: etapa.recebidos,
      interesses: etapa.interesse, cliquesWhatsapp: whats, cliquesEmail: emails, cliquesCta: cta, errosFormulario: formErrors,
    },
    etapas: etapa, metricas, funil, geo,
    diario: Array.from(daily.entries(), ([dia, values]) => ({ dia, ...values })),
    canais: canalTabela, paginas: top(pages, 12), paises: top(paises, 8), cidades: top(cidades, 8), dispositivos: top(devs, 4), campanhas: top(camps, 8), origens: top(refs, 10),
    navegadores: top(navs, 6), sistemas: top(sists, 6), regioes: top(regs, 10), cliques: top(cliques, 10), casos: top(casos, 10), abandonos: top(abandonos, 10),
    alcance, horas, semana: semana.map((total, i) => ({ nome: DIAS[i], total })),
    perfil: { tamanho: top(perfil.tamanho, 6), faturamento: top(perfil.faturamento, 6), jaIa: top(perfil.jaIa, 4), cargo: top(perfil.cargo, 8) },
  });
}
