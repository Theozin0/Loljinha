// Aparência do site: cores, fontes, logo e textos editáveis pelo painel (aba "Aparência").
// Tudo é validado antes de aplicar: cores só em #RRGGBB, imagens só https, textos via textContent.
import { db, configured, CONFIG, safeUrl } from './common.js?v=20261201-1507';

export const DEFAULTS = {
  storeName: '',
  colors: { primary: '#16215c', secondary: '#22318a', accent: '#ff0000', button: '#e3350d', bg: '#f6f4ee', card: '#ffffff', text: '#1b1d29' },
  font: 'forte',
  radius: 14,
  logo: '',          // vazio = logo da loja que vem no site (img/logo.webp)
  showName: true,
  heroImage: 'https://gwigbteuyuaucjabajrk.supabase.co/storage/v1/object/public/produtos/191873ae-ec34-4fd0-8c8e-3535b7ba38ec.webp',
  texts: {
    ribbon: '⚡ Frete grátis para Jundiaí e Várzea Paulista',
    eyebrow: 'Pokémon Trading Card Game e Mais!',
    title: 'Cartas avulsas e lacrados',
    highlight: 'pra completar ou iniciar sua coleção.',
    lead: 'Monte o carrinho, envie o pedido e a gente confirma o frete com você. Sem pagamento pelo site.',
    footer: 'Loja especializada em Pokémon TCG: cartas avulsas e produtos lacrados. Frete grátis para Jundiaí e Várzea Paulista.',
  },
  contact: {
    email: 'Pocketboutique.contato@gmail.com',
    instagram: 'https://www.instagram.com/pocketboutiquetcg',
    whatsapp: '',   // vazio = usa o WhatsApp do config.js
  },
};

export const PRESETS = {
  'Pocket Boutique': { primary: '#16215c', secondary: '#22318a', accent: '#ff0000', button: '#e3350d', bg: '#f6f4ee', card: '#ffffff', text: '#1b1d29' },
  'Clássico':  { primary: '#16215c', secondary: '#22318a', accent: '#ffcb05', button: '#e3350d', bg: '#f6f4ee', card: '#ffffff', text: '#1b1d29' },
  'Fogo':      { primary: '#7a1408', secondary: '#c2410c', accent: '#fbbf24', button: '#dc2626', bg: '#fff7ed', card: '#ffffff', text: '#2a1205' },
  'Água':      { primary: '#0c4a6e', secondary: '#0369a1', accent: '#67e8f9', button: '#0284c7', bg: '#f0f9ff', card: '#ffffff', text: '#0b2535' },
  'Planta':    { primary: '#14532d', secondary: '#15803d', accent: '#bef264', button: '#16a34a', bg: '#f4f9f1', card: '#ffffff', text: '#11261a' },
  'Psíquico':  { primary: '#4c1d95', secondary: '#7c3aed', accent: '#f0abfc', button: '#db2777', bg: '#faf5ff', card: '#ffffff', text: '#2e1065' },
  'Elétrico':  { primary: '#1f2937', secondary: '#374151', accent: '#facc15', button: '#eab308', bg: '#fefce8', card: '#ffffff', text: '#1f2937' },
  'Noturno':   { primary: '#0b0f1a', secondary: '#1e293b', accent: '#a78bfa', button: '#8b5cf6', bg: '#111827', card: '#1f2937', text: '#e5e7eb' },
  'Rosa':      { primary: '#831843', secondary: '#be185d', accent: '#fde68a', button: '#ec4899', bg: '#fdf2f8', card: '#ffffff', text: '#3b0a24' },
};

export const FONTS = {
  sistema:     { label: 'Padrão (moderna)', stack: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
  arredondada: { label: 'Arredondada', stack: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", "Varela Round", system-ui, sans-serif' },
  classica:    { label: 'Clássica (serifada)', stack: 'Georgia, "Times New Roman", "Iowan Old Style", "Palatino Linotype", serif' },
  forte:       { label: 'Forte (títulos marcantes)', stack: '"Trebuchet MS", "Segoe UI", "Avenir Next", Verdana, sans-serif' },
  mono:        { label: 'Retrô (monoespaçada)', stack: 'ui-monospace, "SF Mono", Menlo, Consolas, "Courier New", monospace' },
};

const DEFAULT_LOGO = 'img/logo.webp';
const DEFAULT_FAVICON = 'img/logo.png';
const HEX = /^#[0-9a-f]{6}$/i;
const URL_OK = (u) => typeof u === 'string' && /^https:\/\/[^\s"'<>()\\]+$/.test(u) && u.length <= 400;
const clampText = (v, d, max = 200) => (typeof v === 'string' ? v.slice(0, max) : d);

/** Mescla as configurações salvas com os padrões, descartando valores inválidos. */
export function normalize(s = {}) {
  const c = s.colors || {}, t = s.texts || {};
  const colors = {}; for (const k of Object.keys(DEFAULTS.colors)) colors[k] = HEX.test(c[k]) ? c[k].toLowerCase() : DEFAULTS.colors[k];
  const texts = {}; for (const k of Object.keys(DEFAULTS.texts)) texts[k] = clampText(t[k], DEFAULTS.texts[k], k === 'lead' || k === 'footer' ? 300 : 120);
  // rodapé antigo (texto curto padrão) vira a nova descrição padrão
  if (texts.footer === 'Jundiaí/SP · Frete grátis para Jundiaí e Várzea Paulista') texts.footer = DEFAULTS.texts.footer;
  const ct = s.contact || {};
  const contact = {
    email: typeof ct.email === 'string' ? (/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(ct.email.trim()) ? ct.email.trim().slice(0, 120) : '') : DEFAULTS.contact.email,
    instagram: typeof ct.instagram === 'string' ? (/^https:\/\/(www\.)?instagram\.com\/[^\s"'<>]+$/i.test(ct.instagram.trim()) ? ct.instagram.trim().slice(0, 300) : '') : DEFAULTS.contact.instagram,
    whatsapp: typeof ct.whatsapp === 'string' ? (/^https:\/\/(chat\.whatsapp\.com|wa\.me|whatsapp\.com)\/[^\s"'<>]+$/i.test(ct.whatsapp.trim())
      ? ct.whatsapp.trim().slice(0, 300) : ct.whatsapp.replace(/\D/g, '').slice(0, 15)) : DEFAULTS.contact.whatsapp,
  };
  return {
    storeName: clampText(s.storeName, '', 60).trim(),
    colors, texts, contact,
    font: FONTS[s.font] ? s.font : DEFAULTS.font,
    radius: Number.isInteger(s.radius) && s.radius >= 0 && s.radius <= 28 ? s.radius : DEFAULTS.radius,
    logo: URL_OK(s.logo) ? s.logo : '',
    showName: s.showName !== false,
    heroImage: typeof s.heroImage === 'string' ? (URL_OK(s.heroImage) ? s.heroImage : '') : DEFAULTS.heroImage,
  };
}

// --- contraste automático: texto claro ou escuro conforme a cor de fundo
function lum(hex) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
const onColor = (hex) => (lum(hex) > 0.45 ? '#141414' : '#ffffff');
function mix(hex, other, w) {
  const a = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), b = [1, 3, 5].map((i) => parseInt(other.slice(i, i + 2), 16));
  return '#' + a.map((x, i) => Math.round(x * (1 - w) + b[i] * w).toString(16).padStart(2, '0')).join('');
}

/** Aplica o tema na página atual. */
export function applyTheme(raw, { storeName } = {}) {
  const s = normalize(raw);
  const r = document.documentElement.style, c = s.colors;
  const dark = lum(c.bg) < 0.2;
  r.setProperty('--navy', c.primary); r.setProperty('--navy-2', c.secondary);
  r.setProperty('--yellow', c.accent); r.setProperty('--red', c.button);
  r.setProperty('--bg', c.bg); r.setProperty('--card', c.card); r.setProperty('--ink', c.text);
  r.setProperty('--on-navy', onColor(c.primary)); r.setProperty('--on-yellow', onColor(c.accent)); r.setProperty('--on-red', onColor(c.button));
  r.setProperty('--muted', mix(c.text, c.bg, 0.45));
  r.setProperty('--line', mix(c.bg, c.text, dark ? 0.2 : 0.09));
  r.setProperty('--soft', mix(c.bg, c.text, dark ? 0.12 : 0.04));
  r.setProperty('--field', dark ? mix(c.card, c.bg, 0.3) : '#ffffff');
  const darkCard = lum(c.card) < 0.2;
  r.setProperty('--price', darkCard ? c.accent : c.primary);
  r.setProperty('--link', darkCard ? c.accent : c.secondary);
  r.setProperty('--radius', `${s.radius}px`);
  r.setProperty('--font', FONTS[s.font].stack);
  document.documentElement.classList.toggle('theme-dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c.primary);

  // logo
  document.querySelectorAll('[data-logo]').forEach((img) => {
    const src = s.logo || DEFAULT_LOGO;
    if (img.getAttribute('src') !== src) img.src = src;
    img.classList.add('custom-logo');
  });
  const name = s.storeName || storeName;
  if (name && document.body.dataset.page === 'loja') document.title = `${name} — Pokémon TCG`;
  document.querySelectorAll('[data-store-name]').forEach((el) => {
    if (name) el.textContent = name;
    if (el.closest('.brand, .sf-logo')) el.hidden = !s.showName;
  });
  const fav = document.querySelector('link[rel="icon"]');
  if (fav) fav.href = s.logo || DEFAULT_FAVICON;

  // textos
  for (const [k, v] of Object.entries(s.texts)) {
    document.querySelectorAll(`[data-text="${k}"]`).forEach((el) => { el.textContent = v; el.hidden = !v; });
  }
  renderFooterContact(s.contact);

  // imagem de destaque
  const heroImg = document.querySelector('[data-hero-image]');
  const heroCards = document.querySelector('.hero-cards');
  if (heroImg) { heroImg.hidden = !s.heroImage; if (s.heroImage && heroImg.getAttribute('src') !== s.heroImage) heroImg.src = s.heroImage; }
  if (heroCards) heroCards.hidden = !!s.heroImage;
  return s;
}

const CACHE = 'site-theme';
/** Aplica o tema salvo no navegador (instantâneo) e depois busca a versão atual no banco. */
export async function loadTheme(opts) {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch { /* ignore */ }
  // aplica já (cache ou padrão) para o rodapé/contato aparecerem mesmo sem a aba Aparência configurada
  applyTheme(cached || {}, opts);
  if (!configured) return normalize(cached || {});
  try {
    const rows = await db.select('site_settings', 'select=data&id=eq.1');
    const data = rows?.[0]?.data || {};
    try { localStorage.setItem(CACHE, JSON.stringify(data)); } catch { /* ignore */ }
    return applyTheme(data, opts);
  } catch { return normalize(cached || {}); }
}
export async function saveTheme(data) {
  const clean = normalize(data);
  const row = await db.update('site_settings', 'id=eq.1', { data: clean });
  if (!row) throw new Error('Não foi possível salvar (sem permissão ou banco desatualizado). Rode o arquivo supabase/setup.sql no Supabase.');
  try { localStorage.setItem(CACHE, JSON.stringify(clean)); } catch { /* ignore */ }
  return clean;
}

// ---------- Rodapé: contato e redes sociais
const ICONS = {
  instagram: 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H7zm5 3.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM17.5 5.3a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z',
  email: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm0 2v.5l8 5 8-5V7H4zm16 2.8-7.5 4.7a1 1 0 0 1-1 0L4 9.8V17h16V9.8z',
  whatsapp: 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', ICONS[name]); p.setAttribute('fill', 'currentColor');
  svg.append(p); return svg;
}
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, k === 'href' ? safeUrl(v) : v);
  e.append(...kids.filter((k) => k != null));
  return e;
}
function renderFooterContact(c) {
  const list = document.getElementById('sfContact'), social = document.getElementById('sfSocial');
  if (!list || !social) return;
  const wa = c.whatsapp || String(CONFIG.storeWhatsapp || '').replace(/\D/g, '');
  const waUrl = !wa ? '' : wa.startsWith('https://') ? wa : `https://wa.me/${wa.length <= 11 ? `55${wa}` : wa}`;
  const waLabel = !wa ? '' : wa.startsWith('https://') ? (/chat\.whatsapp\.com/i.test(wa) ? 'Grupo do WhatsApp' : 'WhatsApp')
    : (() => { const d = wa.replace(/^55/, ''); return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : 'WhatsApp'; })();
  const igHandle = c.instagram ? `@${(c.instagram.split('instagram.com/')[1] || '').split(/[/?#]/)[0]}` : '';
  const items = [
    c.email && { icon: 'email', href: `mailto:${c.email}`, text: c.email, label: 'E-mail' },
    waUrl && { icon: 'whatsapp', href: waUrl, text: waLabel, label: 'WhatsApp' },
    c.instagram && { icon: 'instagram', href: c.instagram, text: igHandle, label: 'Instagram' },
  ].filter(Boolean);
  const ext = (href) => (href.startsWith('https://') ? { target: '_blank', rel: 'noopener' } : {});
  list.replaceChildren(...items.map((i) => el('li', {}, el('a', { href: i.href, ...ext(i.href) }, icon(i.icon), el('span', {}, i.text)))));
  social.replaceChildren(...['instagram', 'whatsapp', 'email'].map((n) => items.find((i) => i.icon === n)).filter(Boolean)
    .map((i) => el('a', { href: i.href, class: 'sf-ico', 'aria-label': i.label, title: i.label, ...ext(i.href) }, icon(i.icon))));
  const y = document.getElementById('sfYear'); if (y) y.textContent = new Date().getFullYear();
}
