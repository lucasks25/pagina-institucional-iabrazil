import {mountBrandCarousel} from './brand-carousel.js?v=20261207-numeros';
import Lenis from './vendor/lenis/lenis.mjs';
import './decorative-video.js?v=20261111-v1';
document.querySelectorAll('[data-brand-carousel]').forEach(mountBrandCarousel);
const reduced=matchMedia('(prefers-reduced-motion:reduce)');
const dialog=document.querySelector('#contact-dialog');
let smooth=null;
const syncSmooth=()=>{
  if(reduced.matches){smooth?.destroy();smooth=null;return;}
  if(!smooth)smooth=new Lenis({autoRaf:true,lerp:.1,smoothWheel:true,syncTouch:false,anchors:{offset:-32},prevent:node=>!!node.closest('#contact-dialog')});
  if(document.hidden||dialog?.open)smooth.stop();else smooth.start();
};
syncSmooth();reduced.addEventListener('change',syncSmooth);document.addEventListener('visibilitychange',syncSmooth);
const openContact=()=>{if(dialog?.showModal&&!dialog.open){dialog.showModal();syncSmooth();}};
const syncContactHash=()=>{if(location.hash==='#analise')openContact();};
window.addEventListener('hashchange',syncContactHash);syncContactHash();
document.querySelectorAll('[data-contact]').forEach(link=>link.addEventListener('click',event=>{
  if(!dialog||!dialog.showModal)return;
  event.preventDefault();
  const select=dialog.querySelector('select[name=interesse]');
  if(select&&link.dataset.interest)select.value=link.dataset.interest;
  openContact();
  document.querySelector('.site-header')?.classList.remove('nav-open');
  document.documentElement.classList.remove('menu-locked');
  const toggle=document.querySelector('.menu-toggle');toggle?.setAttribute('aria-expanded','false');toggle?.setAttribute('aria-label','Abrir menu');
}));
const footerForm = document.querySelector('.circular-footer-form');
const footerEmail = footerForm?.querySelector('input[type=email]');
const footerSubmit = footerForm?.querySelector('button[type=submit]');
const footerFeedback = footerForm?.querySelector('#footer-newsletter-status');
if (footerEmail && footerSubmit && footerFeedback && window.Leads?.subscribe) {
  const newsletterMessage = (message, state) => {
    footerFeedback.dataset.state = state;
    if (footerFeedback.textContent !== message) footerFeedback.textContent = message;
  };
  footerSubmit.disabled = false;
  footerEmail.addEventListener('invalid', event => {
    event.preventDefault();
    footerEmail.setAttribute('aria-invalid', 'true');
    footerEmail.focus();
    newsletterMessage(footerEmail.validity.valueMissing
      ? 'Informe seu e-mail para assinar.'
      : 'Confira o formato do e-mail.', 'error');
  });
  footerEmail.addEventListener('input', () => {
    footerEmail.removeAttribute('aria-invalid');
    newsletterMessage('', '');
  });
  footerForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (footerSubmit.disabled) return;
    footerSubmit.disabled = true;
    footerEmail.readOnly = true;
    newsletterMessage('Registrando sua inscrição…', 'pending');
    try {
      await window.Leads.subscribe(footerEmail.value);
      footerForm.reset();
      newsletterMessage('Inscrição confirmada.', 'success');
    } catch (error) {
      newsletterMessage(error.message || 'Não foi possível concluir a inscrição.', 'error');
    } finally {
      footerEmail.readOnly = false;
      footerSubmit.disabled = false;
    }
  });
}
document.querySelector('[data-close-contact]')?.addEventListener('click',()=>dialog.close());
dialog?.addEventListener('close',()=>{if(location.hash==='#analise')history.replaceState(history.state,'',location.pathname+location.search);syncSmooth();});
dialog?.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
const hero=document.querySelector('.haptic-hero'),rail=document.querySelector('.contact-rail');
let projectNoticeItem;
if(rail){
  rail.querySelectorAll('.floating-card').forEach(card=>{
    const brandMark=card.querySelector('.floating-mark:not(.work-mark)');
    if(brandMark && !brandMark.querySelector('img')){const symbol=document.createElement('img');symbol.src=new URL('../assets/brand-symbol.svg',import.meta.url).href;symbol.alt='';symbol.width=30;symbol.height=30;brandMark.replaceChildren(symbol);}
    const item=document.createElement('div');item.className='floating-item';
    if (card.classList.contains('project-notice')) {
      item.classList.add('floating-item--project');
      projectNoticeItem = item;
    }
    card.before(item);item.append(card);
    const dismiss=document.createElement('button');
    dismiss.type='button';dismiss.className='rail-dismiss';dismiss.setAttribute('aria-label',`Fechar ${card.querySelector('strong')?.textContent.toLowerCase()||'atalho'}`);
    dismiss.innerHTML='<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><path d="m2 2 8 8M10 2 2 10"/></svg>';
    dismiss.addEventListener('click',()=>{item.hidden=true;});item.append(dismiss);
    const arrow=document.createElement('span');arrow.className='floating-arrow';arrow.setAttribute('aria-hidden','true');
    arrow.innerHTML='<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><path d="M2.5 6h7M6 2.5 9.5 6 6 9.5"/></svg>';
    card.append(arrow);
  });
}
const siteHeader = document.querySelector('.site-header');
const heroInViewport = () => {
  const bounds = hero?.getBoundingClientRect();
  return Boolean(bounds && bounds.bottom > 0 && bounds.top < innerHeight);
};

let heroVisible = heroInViewport();
function syncHero() {
  document.documentElement.classList.toggle('hero-running', heroVisible && !document.hidden && !reduced.matches);
  siteHeader?.classList.toggle('is-on-light', !heroVisible || hero?.classList.contains('hero--light'));
  if (projectNoticeItem) {
    projectNoticeItem.inert = !heroVisible;
    projectNoticeItem.classList.toggle('is-outside-hero', !heroVisible);
  }
}

function refreshHero() {
  heroVisible = heroInViewport();
  syncHero();
}

if (hero && 'IntersectionObserver' in window) {
  new IntersectionObserver(refreshHero, {threshold: [0, .001]}).observe(hero);
} else if (hero) {
  addEventListener('scroll', refreshHero, {passive: true});
  addEventListener('resize', refreshHero);
}
addEventListener('pageshow', refreshHero);
reduced.addEventListener('change', syncHero);
document.addEventListener('visibilitychange', syncHero);
syncHero();

// Mesmas molas declaradas nos dados de entrada da referência, amostradas em WAAPI.
function springFrames(distance,stiffness,damping,mass){
  const w=Math.sqrt(stiffness/mass),z=damping/(2*Math.sqrt(stiffness*mass));
  return Array.from({length:91},(_,i)=>{
    const t=i/60;let progress;
    if(z<1){const d=w*Math.sqrt(1-z*z);progress=1-Math.exp(-z*w*t)*(Math.cos(d*t)+z*w/d*Math.sin(d*t));}
    else{const root=Math.sqrt(damping*damping-4*mass*stiffness),a=(-damping+root)/(2*mass),b=(-damping-root)/(2*mass);progress=1-(b*Math.exp(a*t)-a*Math.exp(b*t))/(b-a);}
    if(i===90)progress=1;
    return{offset:i/90,opacity:Math.min(1,.001+.999*progress),transform:`translateY(${distance*(1-progress)}px)`};
  });
}
if(!reduced.matches){
  const entrances=[];
  const heroEntrances = hero?.classList.contains('hero--light') ? [] : [
    [document.querySelector('.hero-content h1'), 50, 60, 200],
    [document.querySelector('.hero-description'), 50, 60, 250],
    [document.querySelector('.hero-actions'), 50, 60, 300],
  ];
  [...heroEntrances,...Array.from(document.querySelectorAll('.floating-card'),el=>[el,40,30,1000])].forEach(([el,distance,damping,delay])=>{if(!el)return;const animation=el.animate(springFrames(distance,400,damping,1),{duration:1500,delay,fill:'both',easing:'linear'});entrances.push(animation);animation.finished.then(()=>animation.cancel()).catch(()=>{});});
  reduced.addEventListener('change',()=>{if(reduced.matches)entrances.forEach(animation=>animation.cancel());});
}
const introLines = document.querySelectorAll('#intro-title, .intro-continuation');
if (introLines.length) {
  const lines = [...introLines].map(line => {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    const words = [];
    for (const node of textNodes) {
      const parts = node.textContent.split(/(\s+)/).map(part => {
        if (!part.trim()) return part;
        const word = document.createElement('span');
        word.className = 'intro-word';
        word.textContent = part;
        words.push(word);
        return word;
      });
      node.replaceWith(...parts);
    }
    const fadeSpan = Math.min(4, Math.max(2, words.length / 3));
    return { line, words, fadeSpan };
  });

  let queued = false;
  function revealIntro() {
    queued = false;
    const start = innerHeight * .9;
    for (const { line, words, fadeSpan } of lines) {
      const { top, height } = line.getBoundingClientRect();
      const end = innerHeight * .72 - height;
      const progress = reduced.matches ? 1 : Math.min(1, Math.max(0, (start - top) / (start - end)));
      // Sobrepõe a transição de palavras vizinhas na mesma posição de rolagem.
      const cursor = progress * (words.length - 1 + fadeSpan);
      words.forEach((word, index) => {
        const reveal = Math.min(1, Math.max(0, (cursor - index) / fadeSpan));
        const eased = reveal * reveal * (3 - 2 * reveal);
        const opacity = String(Math.round((.24 + .76 * eased) * 1000) / 1000);
        if (word.style.opacity !== opacity) word.style.opacity = opacity;
      });
    }
  }
  function queueIntroReveal() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(revealIntro);
  }
  addEventListener('scroll', queueIntroReveal, { passive: true });
  addEventListener('resize', queueIntroReveal, { passive: true });
  reduced.addEventListener('change', queueIntroReveal);
  document.fonts?.ready.then(queueIntroReveal);
  revealIntro();
}

const metrics = document.querySelector('#numeros');
if (metrics) {
  const counters = [...metrics.querySelectorAll('[data-count]')].map(element => ({
    element,
    value: Number(element.dataset.count),
  }));
  let frame = 0;

  function drawMetrics() {
    frame = 0;
    const start = innerHeight * .92;
    const length = innerHeight * .43;
    const top = metrics.getBoundingClientRect().top;
    const progress = reduced.matches ? 1 : Math.max(0, Math.min(1, (start - top) / length));
    for (const { element, value } of counters) {
      const number = String(Math.round(value * progress));
      if (element.textContent !== number) element.textContent = number;
    }
  }

  function queueMetrics() {
    if (!frame) frame = requestAnimationFrame(drawMetrics);
  }

  addEventListener('scroll', queueMetrics, { passive: true });
  addEventListener('resize', queueMetrics, { passive: true });
  reduced.addEventListener('change', queueMetrics);
  queueMetrics();
}
