/* IA BRAZIL — estatísticas próprias com consentimento. O código da visita dura enquanto
   a aba estiver aberta. A coleta de IP requer uma permissão extra nas preferências. */
(() => {
  'use strict';
  const noop = () => {};
  let stopTracking;
  window.IABRTrack = noop;
  const openAIReferenceKey = 'iabr-openai-click';
  const googleAdsDestination = 'AW-18618252788/ZxIBCKyonMgdEPT7761F';
  const googleAdsTagId = googleAdsDestination.split('/')[0];
  let googleAdsEnabled = false;
  let googleAdsTagStarted = false;

  function syncGoogleAds(enabled) {
    if (enabled === googleAdsEnabled) return;
    googleAdsEnabled = enabled;
    const measurementConsent = enabled ? 'granted' : 'denied';

    if (!googleAdsTagStarted) {
      window.dataLayer ||= [];
      window.gtag ||= function () { window.dataLayer.push(arguments); };
      window.gtag('consent', 'default', {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      });
    }

    window.gtag('consent', 'update', {
      ad_storage: measurementConsent,
      ad_user_data: measurementConsent,
    });
    if (googleAdsTagStarted) return;

    window.gtag('js', new Date());
    window.gtag('config', googleAdsTagId, { send_page_view: false });
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${googleAdsTagId}`;
    document.head.append(script);
    googleAdsTagStarted = true;
  }

  function syncOpenAIReference(allowed) {
    try {
      if (!allowed) {
        sessionStorage.removeItem(openAIReferenceKey);
        return;
      }
      const reference = new URLSearchParams(location.search).get('oppref');
      if (reference && reference.length <= 2048 && !/\s/.test(reference)) {
        sessionStorage.setItem(openAIReferenceKey, reference);
      }
    } catch {}
  }

  function clearVisitStorage() {
    try {
      const keys = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i));
      keys.filter(key => /^iabr-(?:ft$|sid$|network-view$|form_inicio|envio|campo|secao|case_view|clique)/.test(key))
        .forEach(key => sessionStorage.removeItem(key));
    } catch {}
  }

  function syncTracking() {
    const privacy = window.IABRPrivacy;
    let optedOut = navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl;
    try { optedOut ||= Boolean(localStorage.getItem('iabr-no-track')); } catch {}
    const analyticsAllowed = privacy?.allowsAnalytics() && !optedOut && !/bot|crawl|spider|headless|lighthouse/i.test(navigator.userAgent);
    syncOpenAIReference(analyticsAllowed && privacy.allowsAdsMeasurement?.());
    syncGoogleAds(Boolean(analyticsAllowed && privacy.allowsGoogleAdsMeasurement?.() &&
      ['iabrazil.com', 'www.iabrazil.com'].includes(location.hostname)));
    if (!analyticsAllowed) {
      stopTracking?.();
      stopTracking = undefined;
      clearVisitStorage();
      return;
    }
    stopTracking ||= startTracking();
  }

  function startTracking() {
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const observers = [];
    const allowed = () => !signal.aborted && window.IABRPrivacy.allowsAnalytics();
    const networkAllowed = () => window.IABRPrivacy.allowsNetworkDetails?.() === true;
    const KEY = 'iabr-ft'; // primeira página da visita (fica só nesta aba, some ao fechar)
    const localPreview = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const q = new URLSearchParams(location.search);
    const utm = {};
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach((k) => {
      const v = q.get(k);
      if (v) utm[k] = v.slice(0, 80);
    });
    // Código do clique no anúncio do Google: guardado só nesta aba, e só vai junto se a pessoa enviar o formulário
    const ads = {};
    ['gclid', 'gbraid', 'wbraid'].forEach((k) => {
      const v = q.get(k);
      if (v && /^[\w.-]{4,200}$/.test(v)) ads[k] = v;
    });
    // Anúncio sem UTM (só com o código do Google) conta como anúncio, não como acesso direto
    if (Object.keys(ads).length && !utm.utm_source) Object.assign(utm, { utm_source: 'google', utm_medium: 'cpc' });

    // Preserva identificadores de anúncio mesmo antes da autorização para o Google Ads.
    // Se a pessoa autorizar depois, a tag poderá ler a referência de clique.
    const googleTag = !!document.querySelector('script[src*="googletagmanager.com"]');
    if (!googleTag && !Object.keys(ads).length && Object.keys(utm).length) {
      try {
        Object.keys(utm).forEach((k) => q.delete(k));
        const rest = q.toString();
        history.replaceState(history.state, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
      } catch {}
    }

    window.dataLayer = window.dataLayer || [];

    // Site de origem só conta se for outro site (sem parâmetros)
    let ref = '';
    try {
      const r = new URL(document.referrer);
      if (r.origin !== location.origin) ref = r.origin + r.pathname;
    } catch {}

    let first = false;
    try {
      if (!sessionStorage.getItem(KEY)) {
        first = true;
        sessionStorage.setItem(KEY, JSON.stringify({ ref, landing: location.pathname, ...utm, ...ads }));
      } else if (Object.keys(ads).length) {
        // Chegou por um anúncio no meio da visita: guarda o código do clique sem trocar a página de entrada
        sessionStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(KEY)), ...ads }));
      }
    } catch { first = true; }

    // Código da visita: aleatório, vale só para esta aba e some ao fechá-la
    const rand = () => {
      try { return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join(''); } catch { return Math.random().toString(16).slice(2, 18).padEnd(16, '0'); }
    };
    let sid = '';
    try { sid = sessionStorage.getItem('iabr-sid') || ''; if (!sid) { sid = rand(); sessionStorage.setItem('iabr-sid', sid); } } catch { sid = rand(); }

    function eventId() {
      try {
        return crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
      } catch { return undefined; }
    }

    function send(body, leaving = false) {
      if (!allowed() || localPreview) return; // O preview estático não possui as funções /api.
      const id = eventId();
      const data = JSON.stringify({ sid, eid: id, path: location.pathname, ...body });
      try {
        if (leaving && navigator.sendBeacon && navigator.sendBeacon('/api/track', new Blob([data], { type: 'application/json' }))) return;
      } catch {}

      const post = async (canRetry) => {
        if (!allowed() || (body.network && !networkAllowed())) return;
        try {
          const response = await fetch('/api/track', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: data, signal });
          if (response.ok && (await response.json()).ok) return;
          if (!response.ok && response.status < 500 && response.status !== 408) return;
        } catch {}
        // A mesma chave permite repetir uma requisição mesmo se a resposta anterior se perdeu.
        if (canRetry && allowed()) setTimeout(() => post(false), 500);
      };
      void post(!!id);
    }
    /* Eventos do site sem campos preenchidos no formulário. Clique no WhatsApp é uma interação distinta. */
    const layer = (event, params) => {
      if (!allowed()) return;
      try {
        window.dataLayer.push({ event, page_path: location.pathname, ...params });
        if (event === 'generate_lead' && googleAdsEnabled) {
          window.gtag('event', 'conversion', { send_to: googleAdsDestination });
        }
      } catch {}
    };
    const LAYER = { form_inicio: 'lead_form_start', case_view: 'case_view' };

    const once = new Set(); // cada etapa do funil conta uma vez por visita
    const step = (t, label) => {
      if (!allowed()) return;
      if (t === 'clique') { send({ t, label }); return; }
      const k = t + label;
      try { if (sessionStorage.getItem('iabr-' + k)) return; sessionStorage.setItem('iabr-' + k, '1'); } catch { if (once.has(k)) return; once.add(k); }
      send({ t, label });
      // Só o formulário completo é generate_lead. O e-mail do topo é interesse inicial (lead_interest) e vale menos.
      if (t === 'envio' && label === 'topo') layer('lead_interest', { form_location: 'topo', lead_stage: 'interesse_inicial' });
      else if (t === 'envio') layer('generate_lead', { form_location: label || 'formulario', lead_stage: 'lead_recebido' });
      else if (LAYER[t]) layer(LAYER[t], t === 'case_view' ? { case_id: label } : { form_location: label || 'formulario' });
    };
    window.IABRTrack = (t, label) => step(t, label || '');

    let networkView = false;
    function recordView(entry = false) {
      const view = { t: 'view', entry, ref: entry ? ref : '', utm: entry ? utm : undefined, lang: document.documentElement.lang || '' };
      if (networkAllowed() && !networkView) {
        networkView = true;
        try {
          if (!sessionStorage.getItem('iabr-network-view')) {
            sessionStorage.setItem('iabr-network-view', '1');
            view.network = true;
          }
        } catch {}
      }
      send(view);
    }
    recordView(first);

    /* Tempo na página (só enquanto a aba está visível) e até onde rolou */
    let since = document.visibilityState === 'visible' ? Date.now() : 0;
    let acc = 0, maxScroll = 0, sentScroll = 0;
    const measure = () => {
      const h = document.documentElement;
      maxScroll = Math.max(maxScroll, Math.min(100, Math.round(((window.scrollY + window.innerHeight) / Math.max(h.scrollHeight, 1)) * 100)));
    };
    addEventListener('scroll', measure, { passive: true, signal });
    measure();
    const flush = (leaving) => {
      if (since) {
        const now = Date.now();
        acc += Math.max(0, now - since);
        since = leaving === 'beat' ? now : 0;
      }
      const dur = Math.floor(acc / 1000);
      if (dur >= 1 || maxScroll > sentScroll) {
        send({ t: 'tempo', dur, scroll: maxScroll }, leaving === true);
        acc -= dur * 1000;
        sentScroll = maxScroll;
      }
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); else since = Date.now(); }, { signal });
    addEventListener('pagehide', () => flush(true), { signal });
    addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      recordView();
      if (!since && document.visibilityState === 'visible') since = Date.now();
    }, { signal });
    // Aviso a cada 20 s enquanto a pessoa está na página: o tempo não se perde se o navegador fechar de repente
    const heartbeat = setInterval(() => { if (document.visibilityState === 'visible') flush('beat'); }, 20000);

    /* Cliques: conversa (WhatsApp, e-mail) e botões do site */
    const recordClick = (e) => {
      if (!e.isTrusted || !allowed()) return;
      const a = e.target?.closest?.('a[href], button, [role="button"]');
      if (!a || a.closest('.privacy-consent, .privacy-consent-preferences') || a.matches(':disabled, [aria-disabled="true"]')) return;
      if (e.type === 'auxclick' && (e.button !== 1 || a.tagName !== 'A')) return;
      const href = a.getAttribute('href') || '';
      if (a.hasAttribute('data-wa') || /^https?:\/\/(?:wa\.me|(?:api|web)\.whatsapp\.com)\//i.test(href)) {
        send({ t: 'whatsapp' }); layer('contact_whatsapp_click', {}); return;
      }
      if (/^mailto:/i.test(href)) { send({ t: 'email' }); layer('contact_email_click', {}); return; }
      const label = (a.getAttribute('data-cta') || a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (label) send({ t: 'clique', label });
    };
    const clickOptions = { capture: true, passive: true, signal };
    document.addEventListener('click', recordClick, clickOptions);
    document.addEventListener('auxclick', recordClick, clickOptions);

    /* Funil: começou a preencher o e-mail do topo ou o formulário */
    document.addEventListener('focusin', (e) => {
      const f = e.target.closest && e.target.closest('form');
      if (!f) return;
      if (f.matches('[data-hero-capture]')) step('form_inicio', 'topo');
      else if (f.matches('#form-contato, .lead-form, form[data-compose]')) step('form_inicio', 'formulario');
    }, { signal });

    /* Abandono do formulário: cada campo conta uma vez por visita quando a pessoa termina de preenchê-lo (sai dele com algo escrito).
       Vai só o nome do campo, nunca o que foi digitado. O painel cruza com os envios para mostrar onde as pessoas param. */
    const page = location.pathname.replace(/\.html$/, '').replace(/^\/$/, '/index') || '/index';
    document.addEventListener('focusout', (e) => {
      const el = e.target;
      const f = el && el.closest && el.closest('form');
      if (!f || !el.name || el.name === 'site' || !f.matches('#form-contato, .lead-form, form[data-compose]')) return;
      if (String(el.value || '').trim()) step('campo', `${page}:${el.name}`.slice(0, 40));
    }, { signal });

    /* Até onde a pessoa chega: cada seção conta uma vez por visita quando cruza o meio da tela */
    const secoes = document.querySelectorAll('main section[id]');
    if (secoes.length && 'IntersectionObserver' in window) {
      const so = new IntersectionObserver((entries) => {
        entries.forEach((e) => { if (e.isIntersecting) { step('secao', `${page}#${e.target.id}`.slice(0, 40)); so.unobserve(e.target); } });
      }, { rootMargin: '0px 0px -50% 0px' });
      observers.push(so);
      secoes.forEach((s) => so.observe(s));
    }

    /* Cases vistos: conta uma vez por visita quando metade do case aparece na tela */
    const cases = document.querySelectorAll('article.case-row[id], article[data-case-id]');
    if (cases.length && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((e) => { if (e.isIntersecting) { step('case_view', (e.target.dataset.caseId || e.target.id).slice(0, 40)); io.unobserve(e.target); } });
      }, { threshold: 0.5 });
      observers.push(io);
      cases.forEach((c) => io.observe(c));
    }

    return () => {
      lifetime.abort();
      clearInterval(heartbeat);
      observers.forEach(observer => observer.disconnect());
      window.IABRTrack = noop;
    };
  }

  addEventListener('iabr:privacy-change', syncTracking);
  syncTracking();
})();
