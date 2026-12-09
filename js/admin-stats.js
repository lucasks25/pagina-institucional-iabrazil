/* IA BRAZIL — abas de visitas e inscrições da newsletter.
   Tudo é montado com textContent (nenhum dado vira HTML). Os dados vêm do servidor, só com login. */
(() => {
  'use strict';
  const L = window.Leads;
  const $ = (id) => document.getElementById(id);
  if (!L || !$('tela-visitas')) return;

  const abas = $('abas'), painel = $('tela-painel'), vis = $('tela-visitas'), login = $('tela-login'), usuario = $('usuario');
  const corpo = $('visitas-corpo'), aviso = $('visitas-aviso');
  const atividade = $('visitas-atividade'), atividadeCorpo = $('visitas-atividade-corpo');
  const mostrarAtividade = $('visitas-mostrar-atividade');
  const newsletter = $('tela-newsletter'), newsletterAtualizar = $('newsletter-atualizar');
  const newsletterTotal = $('newsletter-total'), newsletterEstado = $('newsletter-estado');
  const newsletterTabela = $('newsletter-tabela'), newsletterLinhas = $('newsletter-linhas');
  let dias = 30, statsRequest, activityRequest, newsletterRequest;

  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    // style vai pelo CSSOM: a política de segurança do painel (CSP) bloqueia o atributo style escrito em HTML
    Object.entries(attrs || {}).forEach(([k, v]) => { if (k === 'text') n.textContent = v; else if (k === 'style') n.style.cssText = v; else if (v != null) n.setAttribute(k, v); });
    kids.flat().forEach((k) => { if (k != null) n.append(k); });
    return n;
  };
  const nf = new Intl.NumberFormat('pt-BR');
  const num = (v) => nf.format(v || 0);
  const pct = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toLocaleString('pt-BR')}%` : '–');
  const loggedIn = () => !usuario.hidden && login.hidden && L.hasSession();

  /* ---------- Abas ---------- */
  function show(aba) {
    const logged = loggedIn();
    abas.hidden = !logged;
    painel.hidden = !logged || aba !== 'contatos';
    vis.hidden = !logged || aba !== 'visitas';
    if (newsletter) newsletter.hidden = !logged || aba !== 'newsletter';
    abas.querySelectorAll('button').forEach((b) => {
      if (b.dataset.aba === aba) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    if (vis.hidden) {
      statsRequest = undefined;
      hideActivity();
    }
    if (!logged) {
      corpo.replaceChildren();
      clearNewsletter();
    } else if (aba === 'visitas') load();
    else if (aba === 'newsletter') loadNewsletter();
  }
  abas.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-aba]');
    if (b) show(b.dataset.aba);
  });
  // Quando o painel entra ou sai (login, sair, sessão vencida), volta para "Contatos"
  const sessionObserver = new MutationObserver(() => {
    if (!loggedIn() || abas.hidden) show('contatos');
  });
  [usuario, login].forEach((node) => sessionObserver.observe(node, { attributes: true, attributeFilter: ['hidden'] }));
  $('sair').addEventListener('click', () => show('contatos'));
  window.addEventListener('pagehide', hideActivity);

  // Se a página foi recarregada já logado, o painel abre antes deste arquivo carregar: monta as abas agora
  show('contatos');

  document.querySelectorAll('[data-dias]').forEach((b) => b.addEventListener('click', () => {
    dias = Number(b.dataset.dias);
    document.querySelectorAll('[data-dias]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    load();
  }));

  $('visitas-atualizar').addEventListener('click', () => {
    load();
    if (!atividade.hidden) loadActivity();
  });
  mostrarAtividade.addEventListener('click', () => {
    if (!loggedIn() || vis.hidden) return;
    if (!atividade.hidden) {
      hideActivity();
      return;
    }
    atividade.hidden = false;
    mostrarAtividade.setAttribute('aria-expanded', 'true');
    mostrarAtividade.textContent = 'Ocultar IPs recentes';
    loadActivity();
  });

  /* ---------- IPs recentes ---------- */
  function hideActivity() {
    activityRequest = undefined;
    atividade.hidden = true;
    atividadeCorpo.replaceChildren();
    mostrarAtividade.setAttribute('aria-expanded', 'false');
    mostrarAtividade.textContent = 'Mostrar IPs recentes';
  }

  async function loadActivity() {
    const request = activityRequest = {};
    const status = (text) => atividadeCorpo.replaceChildren(el('p', { class: 'vs-vazio', role: 'status', text }));
    status('Carregando IPs…');
    try {
      const data = await L.activity();
      if (request !== activityRequest || !loggedIn()) return;
      if (!data.ready || !data.rows.length) {
        status(data.ready ? 'Nenhum IP registrado no período.' : 'O registro de IPs ainda está indisponível.');
        return;
      }
      const cols = [
        { t: 'Horário de Brasília', v: ({ at }) => subscriptionDate.format(new Date(at)) },
        { t: 'IP público', v: ({ ip }) => ip },
        { t: 'Localização estimada', v: ({ cidade, regiao, pais }) => [cidade, regiao, regiao?.endsWith(`(${pais})`) ? '' : pais].filter(Boolean).join(', ') || 'Desconhecida' },
        { t: 'Página registrada', v: ({ path }) => path || '—' },
      ];
      const table = el('table', { class: 'vs-tab vs-activity-tab', role: 'table', 'aria-labelledby': 'visitas-atividade-titulo' },
        el('thead', null, el('tr', null, cols.map(({ t }) => el('th', { scope: 'col', text: t })))),
        el('tbody', null, data.rows.map((row) => el('tr', null,
          cols.map(({ t, v }) => el('td', { 'data-label': t, text: v(row) }))))));
      atividadeCorpo.replaceChildren(table);
    } catch (err) {
      if (request !== activityRequest) return;
      if (err instanceof L.AuthError) { hideActivity(); location.reload(); return; }
      if (loggedIn()) status('Não foi possível carregar os IPs recentes.');
    }
  }

  /* ---------- Newsletter ---------- */
  const subscriptionDate = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
  });

  function newsletterStatus(message) {
    newsletterEstado.textContent = message;
    newsletterEstado.hidden = !message;
  }

  function clearNewsletter() {
    if (!newsletter) return;
    newsletterRequest = undefined;
    newsletterLinhas.replaceChildren();
    newsletterTotal.textContent = '';
    newsletterTabela.hidden = true;
    newsletterAtualizar.disabled = false;
    newsletterStatus('');
  }

  async function loadNewsletter() {
    if (!newsletter || !loggedIn() || newsletterRequest) return;
    const request = newsletterRequest = {};
    newsletterAtualizar.disabled = true;
    newsletterStatus('Carregando inscrições…');
    try {
      const subscribers = await L.newsletter();
      if (request !== newsletterRequest || !loggedIn()) return;
      const rows = subscribers.map(({ email, created_at }) => {
        const date = new Date(created_at || NaN);
        const time = Number.isNaN(date.getTime()) ? '—' : el('time', { datetime: created_at, text: subscriptionDate.format(date) });
        return el('tr', null, el('td', { 'data-label': 'E-mail', text: email }), el('td', { 'data-label': 'Data de inscrição' }, time));
      });
      newsletterLinhas.replaceChildren(...rows);
      newsletterTotal.textContent = `${num(rows.length)} ${rows.length === 1 ? 'inscrito' : 'inscritos'}`;
      newsletterTabela.hidden = rows.length === 0;
      newsletterStatus(rows.length ? '' : 'Nenhuma inscrição na newsletter ainda.');
    } catch (err) {
      if (request !== newsletterRequest) return;
      if (err instanceof L.AuthError) {
        show('contatos');
        location.reload();
      } else if (loggedIn()) {
        newsletterStatus('Não foi possível carregar as inscrições. Tente atualizar.');
      }
    } finally {
      if (request === newsletterRequest) {
        newsletterRequest = undefined;
        newsletterAtualizar.disabled = false;
      }
    }
  }

  newsletterAtualizar?.addEventListener('click', loadNewsletter);

  /* ---------- Peças visuais ---------- */
  const card = (rotulo, valor, nota) => el('li', { class: 'vs-card' }, el('span', { class: 'vs-k', text: rotulo }), el('strong', { text: valor }), nota ? el('small', { text: nota }) : null);

  function tabela(titulo, linhas, cols, nota = '') {
    const box = el('section', { class: 'vs-box' }, el('h2', { text: titulo }));
    if (!linhas.length) { box.append(el('p', { class: 'vs-vazio', text: 'Ainda sem dados neste período.' })); return box; }
    const t = el('table', { class: 'vs-tab' });
    t.append(el('thead', null, el('tr', null, cols.map((c, i) => el('th', { scope: 'col', class: i ? 'n' : '', text: c.t })))));
    t.append(el('tbody', null, linhas.map((l) => el('tr', null, cols.map((c, i) => el('td', { class: i ? 'n' : '', text: c.v(l) }))))));
    box.append(el('div', { class: 'vs-table-scroll' }, t));
    if (nota) box.append(el('p', { class: 'vs-leg', text: nota }));
    return box;
  }

  function barras(titulo, linhas, total) {
    const box = el('section', { class: 'vs-box' }, el('h2', { text: titulo }));
    if (!linhas.length) { box.append(el('p', { class: 'vs-vazio', text: 'Ainda sem dados neste período.' })); return box; }
    const max = Math.max(...linhas.map((l) => l.total), 1);
    box.append(el('ul', { class: 'vs-bars' }, linhas.map((l) => el('li', null,
      el('span', { class: 'vs-n', text: l.nome }),
      el('span', { class: 'vs-trilho', 'aria-hidden': 'true' }, el('i', { style: `width:${Math.round((l.total / max) * 100)}%` })),
      el('span', { class: 'vs-v', text: `${num(l.total)} · ${pct(l.total, total)}` })))));
    return box;
  }

  const fmtTempo = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}min ${String(sec % 60).padStart(2, '0')}s` : `${sec}s`);

  function funil(linhas, titulo, nota) {
    const box = el('section', { class: 'vs-box vs-wide' }, el('h2', { text: titulo }));
    const max = Math.max(linhas[0].total, 1);
    box.append(el('ul', { class: 'vs-funil' }, linhas.map((l) => el('li', null,
      el('span', { class: 'vs-n', text: l.etapa }),
      el('span', { class: 'vs-trilho', 'aria-hidden': 'true' }, el('i', { style: `width:${Math.round((l.total / max) * 100)}%` })),
      el('span', { class: 'vs-v', text: `${num(l.total)} · ${pct(l.total, linhas[0].total)}` })))));
    if (nota) box.append(el('p', { class: 'vs-leg', text: nota }));
    return box;
  }

  // Colunas simples (horário do dia)
  function colunas(titulo, valores, rotulo) {
    const box = el('section', { class: 'vs-box' }, el('h2', { text: titulo }));
    const max = Math.max(...valores, 1);
    if (!valores.some((v) => v)) { box.append(el('p', { class: 'vs-vazio', text: 'Ainda sem dados neste período.' })); return box; }
    box.append(el('div', { class: 'vs-cols', role: 'img', 'aria-label': titulo },
      valores.map((v, i) => el('span', { class: 'vs-col', title: `${rotulo(i)}: ${v} página(s) vista(s)` }, el('i', { style: `height:${Math.max(v ? 4 : 0, Math.round((v / max) * 100))}%` })))),
      el('div', { class: 'vs-cols-lab' }, el('span', { text: '0h' }), el('span', { text: '6h' }), el('span', { text: '12h' }), el('span', { text: '18h' }), el('span', { text: '23h' })));
    return box;
  }

  // Gráfico de barras por dia (SVG montado por DOM, sem biblioteca)
  function grafico(diario) {
    const W = 760, H = 180, pad = 24, n = diario.length, max = Math.max(...diario.map((d) => d.views), 1);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H + 24}`);
    svg.setAttribute('class', 'vs-chart');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Páginas vistas por dia, de ${diario[0].dia} a ${diario[n - 1].dia}`);
    const bw = (W - pad * 2) / n;
    diario.forEach((d, i) => {
      const h = Math.round((d.views / max) * (H - 10));
      const r = document.createElementNS(ns, 'rect');
      r.setAttribute('x', String(pad + i * bw + bw * 0.12)); r.setAttribute('width', String(Math.max(1, bw * 0.76)));
      r.setAttribute('y', String(H - h)); r.setAttribute('height', String(Math.max(h, d.views ? 2 : 0))); r.setAttribute('rx', '2');
      r.setAttribute('class', d.leads ? 'vs-bar has-lead' : 'vs-bar');
      const t = document.createElementNS(ns, 'title');
      t.textContent = `${d.dia.split('-').reverse().join('/')}: ${d.views} página(s) vista(s), ${d.leads} contato(s)`;
      r.append(t); svg.append(r);
      if (d.leads) {
        const c = document.createElementNS(ns, 'circle');
        c.setAttribute('cx', String(pad + i * bw + bw / 2)); c.setAttribute('cy', String(Math.max(6, H - h - 8))); c.setAttribute('r', '4'); c.setAttribute('class', 'vs-dot');
        svg.append(c);
      }
    });
    const lab = (x, anchor, txt) => { const t = document.createElementNS(ns, 'text'); t.setAttribute('x', String(x)); t.setAttribute('y', String(H + 18)); t.setAttribute('text-anchor', anchor); t.setAttribute('class', 'vs-lab'); t.textContent = txt; svg.append(t); };
    const f = (d) => d.split('-').reverse().slice(0, 2).join('/');
    lab(pad, 'start', f(diario[0].dia)); lab(W - pad, 'end', f(diario[n - 1].dia));
    return svg;
  }

  function render(d) {
    corpo.replaceChildren();
    aviso.hidden = true;
    if (!d.ready) {
      aviso.hidden = false;
      aviso.textContent = 'As tabelas de visitas ainda não existem no banco. Rode de novo o arquivo scripts/supabase-leads.sql no SQL Editor do Supabase e atualize esta tela.';
      return;
    }
    const t = d.totais;
    const m = d.metricas;
    const reportDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: d.periodo?.fuso || 'America/Sao_Paulo' });
    if (d.periodo) {
      const inicio = reportDate.format(new Date(d.periodo.inicio));
      const fim = reportDate.format(new Date(d.periodo.fim));
      corpo.append(el('p', { class: 'vs-periodo', text: `${inicio} a ${fim} · horário de Brasília` }));
    }
    const alerts = [];
    if (d.truncamentos?.eventos) alerts.push('O período excedeu o limite de 40 mil eventos. Selecione um intervalo menor para obter o total.');
    if (d.truncamentos?.contatos) alerts.push('O período excedeu o limite de 50 mil contatos. Selecione um intervalo menor para obter o total.');
    if (d.truncated && !alerts.length) alerts.push('O período excedeu o limite do relatório. Selecione um intervalo menor.');
    if (!d.extra) alerts.push('O histórico disponível tem menos detalhes de navegação.');
    if (alerts.length) { aviso.hidden = false; aviso.textContent = alerts.join(' '); }

    const scope = num(m?.visitasMedidas);
    const sessionRate = (metricName) => m?.[metricName] == null ? '—' : pct(m[metricName], m.visitasMedidas);
    const clickNote = (metricName) => m?.[metricName] == null ? '' : `${sessionRate(metricName)} das visitas medidas clicaram`;
    corpo.append(el('ul', { class: 'vs-cards vs-cards-4 vs-cards-primary', 'aria-label': 'Resumo do período' },
      card('Visitas', num(t.visitas), 'sessões com visualização registrada'),
      card('Páginas vistas', num(t.paginasVistas), 'visualizações registradas'),
      card('Contatos recebidos', num(t.contatos), t.interesses ? `formulários completos · ${num(t.interesses)} só com e-mail` : 'formulários completos salvos'),
      card('Conversão em formulário', sessionRate('sessoesConvertidas'), m?.sessoesConvertidas == null ? 'aguardando dados de visitas' : `${num(m.sessoesConvertidas)} de ${scope} visitas medidas`)));

    corpo.append(el('h2', { class: 'vs-secao', text: 'Interações' }),
      el('ul', { class: 'vs-cards vs-cards-4', 'aria-label': 'Interações registradas' },
        card('Cliques no WhatsApp', num(t.cliquesWhatsapp), clickNote('sessoesWhatsapp')),
        card('Cliques no e-mail', num(t.cliquesEmail), clickNote('sessoesEmail')),
        card('Cliques em botões e links', t.cliquesCta == null ? '—' : num(t.cliquesCta), clickNote('sessoesCta')),
        card('Visitantes por dia', num(t.visitantes), 'estimativas diárias somadas')));

    if (m) {
      corpo.append(el('h2', { class: 'vs-secao', text: 'Engajamento' }),
        el('ul', { class: 'vs-cards vs-cards-4', 'aria-label': 'Engajamento registrado' },
          card('Tempo médio no site', m.tempoMedio == null ? '—' : fmtTempo(m.tempoMedio), `${num(m.sessoesComTempo)} visitas com tempo medido`),
          card('Páginas por visita', nf.format(m.paginasPorVisita), `${scope} visitas medidas`),
          card('Rejeição', m.rejeicao == null ? '—' : `${nf.format(m.rejeicao)}%`, 'uma página, menos de 10 segundos e sem interação'),
          card('Rolagem média', m.rolagemMedia == null ? '—' : `${nf.format(m.rolagemMedia)}%`, `${num(m.paginasComRolagem)} páginas com rolagem medida`)));
    }
    corpo.append(el('section', { class: 'vs-box vs-wide' }, el('h2', { text: 'Páginas vistas por dia' }), grafico(d.diario), el('p', { class: 'vs-leg', text: 'Os pontos indicam os dias que tiveram contatos recebidos.' })));
    if (d.funil) {
      const erros = t.errosFormulario ? ` Ocorrências de erro no formulário: ${num(t.errosFormulario)}.` : '';
      corpo.append(funil(d.funil, 'Da visita ao contato', `Os percentuais usam o total de visitas medidas no período.${erros}`));
    }
    const e = d.etapas;
    if (e && e.recebidos) {
      const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      corpo.append(funil([
        { etapa: 'Leads recebidos (formulário completo)', total: e.recebidos },
        { etapa: 'Oportunidades qualificadas', total: e.qualificados },
        { etapa: 'Propostas enviadas', total: e.propostas },
        { etapa: 'Vendas (contratos fechados)', total: e.vendas },
      ], 'Etapas comerciais',
      `Percentuais sobre os contatos completos do período. Interesses iniciais por e-mail: ${num(e.interesse)}. Contatos perdidos: ${num(e.perdidos)}.`
        + (e.valorPropostas ? ` Em propostas: ${brl(e.valorPropostas)}.` : '') + (e.valorVendas ? ` Vendido: ${brl(e.valorVendas)}.` : '')));
    }
    if (d.extra) corpo.append(el('div', { class: 'vs-grid vs-grid-top' },
      colunas('Horário de pico (horário de Brasília)', d.horas, (i) => `${i}h`),
      barras('Dia da semana', d.semana, t.paginasVistas)));
    corpo.append(el('div', { class: 'vs-grid vs-grid-top' },
      tabela('Principais origens das visitas e dos contatos', d.canais, [
        { t: 'Origem', v: (l) => l.nome },
        { t: 'Visitas', v: (l) => num(l.total) },
        { t: 'Contatos', v: (l) => num(l.contatos) },
        { t: 'Conversão', v: (l) => pct(l.sessoesConvertidas, l.visitasMedidas) },
      ], 'A conversão usa as visitas medidas de cada origem. A coluna de contatos inclui os formulários salvos no período.'),
      tabela('Páginas mais acessadas', d.paginas, [{ t: 'Página', v: (l) => l.nome }, { t: 'Vistas', v: (l) => num(l.total) }]),
      tabela('Sites de origem', d.origens, [{ t: 'Site', v: (l) => l.nome }, { t: 'Visitas', v: (l) => num(l.total) }]),
      tabela('Campanhas (UTM)', d.campanhas, [{ t: 'Campanha', v: (l) => l.nome }, { t: 'Visitas', v: (l) => num(l.total) }]),
      barras('Aparelhos', d.dispositivos, t.paginasVistas),
      d.extra ? barras('Navegadores', d.navegadores, t.paginasVistas) : null,
      d.extra ? barras('Sistemas', d.sistemas, t.paginasVistas) : null,
      d.extra ? tabela('Botões e links mais clicados', d.cliques, [{ t: 'Botão', v: (l) => l.nome }, { t: 'Cliques', v: (l) => num(l.total) }]) : null,
      d.extra && d.abandonos?.length ? tabela('Onde abandonam o formulário', d.abandonos, [{ t: 'Página e último campo', v: (l) => l.nome }, { t: 'Abandonos', v: (l) => num(l.total) }]) : null,
      ...(d.alcance || []).map((a) => tabela(`Alcance das seções • ${a.pagina}`, a.secoes, [{ t: 'Seção', v: (l) => l.nome }, { t: 'Visitas', v: (l) => num(l.total) }, { t: '% na página', v: (l) => `${l.pct}%` }], `${num(a.visitas)} visitas abriram esta página.`)),
      d.extra && d.casos?.length ? tabela('Cases mais vistos', d.casos, [{ t: 'Case', v: (l) => l.nome }, { t: 'Visitas que viram', v: (l) => num(l.total) }]) : null));

    if (d.geo) {
      const g = d.geo;
      const coverage = g.visitasMedidas
        ? `Localização estimada pelo IP. País disponível para ${pct(g.comPais, g.visitasMedidas)} das visitas medidas, estado ou região para ${pct(g.comRegiao, g.visitasMedidas)} e cidade para ${pct(g.comCidade, g.visitasMedidas)}.`
        : 'Localização estimada pelo IP, ainda sem cobertura para este período.';
      corpo.append(el('h2', { class: 'vs-secao', text: 'Localização' }), el('p', { class: 'vs-geonota', text: coverage }),
        el('div', { class: 'vs-grid vs-grid-top' }, barras('Países', d.paises, g.visitasMedidas),
          barras('Estados e regiões', d.regioes, g.visitasMedidas),
          tabela('Cidades', d.cidades, [{ t: 'Cidade', v: (l) => l.nome }, { t: 'Visitas', v: (l) => num(l.total) }])));
    }
    const pf = d.perfil || {};
    const soma = (arr) => (arr || []).reduce((a, b) => a + b.total, 0);
    if (soma(pf.tamanho) + soma(pf.faturamento) + soma(pf.jaIa) + soma(pf.cargo) > 0) {
      corpo.append(el('h2', { class: 'vs-secao', text: 'Perfil de quem preencheu o formulário' }));
      corpo.append(el('div', { class: 'vs-grid' },
        barras('Tamanho da empresa', pf.tamanho || [], soma(pf.tamanho)), barras('Faturamento mensal', pf.faturamento || [], soma(pf.faturamento)),
        barras('Já implementou IA?', pf.jaIa || [], soma(pf.jaIa)), barras('Cargo', pf.cargo || [], soma(pf.cargo))));
    }
  }

  async function load() {
    if (!loggedIn() || vis.hidden) return;
    const request = statsRequest = {};
    corpo.replaceChildren();
    aviso.hidden = false; aviso.textContent = 'Carregando…';
    try {
      const result = await L.stats(dias);
      if (request === statsRequest && loggedIn()) render(result);
    } catch (err) {
      if (request !== statsRequest) return;
      if (err instanceof L.AuthError) { aviso.hidden = true; hideActivity(); location.reload(); return; }
      aviso.hidden = false; aviso.textContent = err.message || 'Não foi possível carregar agora.';
    }
  }
})();
