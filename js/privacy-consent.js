(() => {
  'use strict';

  const key = 'iabr-analytics-consent-v1';
  const changeEvent = 'iabr:privacy-change';
  const networkSuffix = '_network';
  const analyticsChoices = ['accepted', 'accepted_ads', 'accepted_ads_v2'];
  const english = document.documentElement.lang.toLowerCase().startsWith('en');
  const copy = english ? {
    title: 'Cookie preferences',
    description: 'Allowing analytics also lets us keep your public IP for up to 7 days to check visit measurements. You can also allow us to measure whether ChatGPT or Google ads led to a submitted contact form.',
    policy: 'Privacy Policy',
    minimum: 'Essential only',
    accept: 'Allow analytics',
    ads: 'Allow analytics and ad measurement',
  } : {
    title: 'Preferências de cookies',
    description: 'Ao aceitar estatísticas, você também permite guardar seu IP público por até 7 dias para conferir as visitas. Você também pode permitir que a gente meça se anúncios do ChatGPT ou do Google geraram envios do formulário de contato.',
    policy: 'Política de Privacidade',
    minimum: 'Aceitar o mínimo',
    accept: 'Aceitar estatísticas',
    ads: 'Aceitar estatísticas e medição de anúncios',
  };
  let fallbackChoice = null;

  function readChoice() {
    if (fallbackChoice) return fallbackChoice;
    try { return localStorage.getItem(key); } catch { return null; }
  }

  const choiceType = () => readChoice()?.replace(/_network$/, '');

  window.IABRPrivacy = {
    allowsAnalytics: () => analyticsChoices.includes(choiceType()),
    allowsAdsMeasurement: () => ['accepted_ads', 'accepted_ads_v2'].includes(choiceType()),
    allowsGoogleAdsMeasurement: () => choiceType() === 'accepted_ads_v2',
    allowsNetworkDetails: () => analyticsChoices.includes(choiceType()) && readChoice()?.endsWith(networkSuffix) === true,
  };

  const banner = document.createElement('section');
  banner.className = 'privacy-consent';
  banner.setAttribute('aria-labelledby', 'privacy-consent-title');
  banner.hidden = true;
  banner.innerHTML = `
    <div class="privacy-consent-copy">
      <h2 id="privacy-consent-title" tabindex="-1">${copy.title}</h2>
      <p>${copy.description} <a class="privacy-consent-policy">${copy.policy}</a></p>
    </div>
    <div class="privacy-consent-actions">
      <button class="privacy-consent-minimum" type="button">${copy.minimum}</button>
      <button class="privacy-consent-accept" type="button">${copy.accept}</button>
      <button class="privacy-consent-minimum privacy-consent-ads" type="button">${copy.ads}</button>
    </div>`;
  banner.querySelector('.privacy-consent-policy').href = new URL('../privacidade.html#cookies', document.currentScript.src).href;
  document.body.append(banner);

  let preferencesButton;
  let openedFromFooter = false;
  const legal = document.querySelector('#rodape .circular-footer-legal');
  if (legal) {
    preferencesButton = document.createElement('button');
    preferencesButton.type = 'button';
    preferencesButton.className = 'privacy-consent-preferences';
    preferencesButton.textContent = copy.title;
    preferencesButton.addEventListener('click', () => {
      openedFromFooter = true;
      banner.hidden = false;
      banner.querySelector('h2').focus();
    });
    legal.append(preferencesButton);
  }

  function syncChoice() {
    if (!openedFromFooter) {
      const choice = choiceType();
      banner.hidden = choice === 'rejected' || window.IABRPrivacy.allowsNetworkDetails();
    }
    window.dispatchEvent(new Event(changeEvent));
  }

  function closePreferences() {
    banner.hidden = true;
    if (openedFromFooter) preferencesButton.focus();
    openedFromFooter = false;
  }

  function choose(choice) {
    const next = analyticsChoices.includes(choice) ? choice + networkSuffix : choice;
    try { localStorage.setItem(key, next); } catch { fallbackChoice = next; }
    closePreferences();
    syncChoice();
  }

  banner.querySelector('.privacy-consent-minimum').addEventListener('click', () => choose('rejected'));
  banner.querySelector('.privacy-consent-accept').addEventListener('click', () => choose('accepted'));
  banner.querySelector('.privacy-consent-ads').addEventListener('click', () => choose('accepted_ads_v2'));
  banner.addEventListener('keydown', event => {
    if (event.key === 'Escape' && openedFromFooter && readChoice()) closePreferences();
  });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) syncChoice();
  });
  window.addEventListener('pageshow', syncChoice);
  syncChoice();
})();
