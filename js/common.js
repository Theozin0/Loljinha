// Utilidades compartilhadas + cliente mínimo do Supabase (sem bibliotecas externas).
// Todo texto entra na página via textContent — nunca innerHTML com dados.
import { CONFIG } from './config.js?v=20261130-2337';

export { CONFIG };
// aceita a URL com ou sem /rest/v1 no final
const BASE = String(CONFIG.supabaseUrl || '').trim().replace(/\/+$/, '').replace(/\/(rest|auth|storage)\/v1$/, '');
const KEY = CONFIG.supabaseKey;
const BUCKET = 'produtos';
export const configured = /^https:\/\//.test(BASE) && !BASE.includes('SEU-PROJETO') && !String(KEY || '').includes('COLE_AQUI');

// ---------------------------------------------------------------- Proteção contra "clickjacking"
// Impede que outro site embuta a loja/painel num quadro invisível para enganar cliques.
// (O GitHub Pages não deixa configurar o cabeçalho que faz isso; a prévia da aba
//  Aparência continua funcionando porque o painel é do mesmo site.)
if (window.top !== window.self) {
  let sameSite = false;
  try { sameSite = window.top.location.origin === location.origin; } catch { /* outro site */ }
  if (!sameSite) {
    const a = Object.assign(document.createElement('a'), { href: location.href, target: '_blank', rel: 'noopener', textContent: 'Abrir em uma nova aba' });
    document.body.replaceChildren(a);
    throw new Error('Página embutida em outro site: bloqueada.');
  }
}

// ---------------------------------------------------------------- App instalável (PWA)
if ('serviceWorker' in navigator && window.isSecureContext && window.top === window.self) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { /* sem app: o site funciona igual */ }));
}
let installEvent = null;
const installWatchers = new Set();
const notifyInstall = () => installWatchers.forEach((f) => { try { f(); } catch { /* ignore */ } });
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; notifyInstall(); });
addEventListener('appinstalled', () => { installEvent = null; notifyInstall(); });
export const install = {
  /** já está aberto como app (ícone na tela inicial) */
  get standalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },
  /** Android / computador: o navegador deixa instalar com um clique */
  get available() { return !!installEvent; },
  /** iPhone/iPad: instala pelo menu Compartilhar */
  get ios() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); },
  onChange(f) { installWatchers.add(f); },
  async prompt() {
    const e = installEvent;
    if (!e) return false;
    installEvent = null; notifyInstall();
    await e.prompt();
    return (await e.userChoice)?.outcome === 'accepted';
  },
};

// ---------------------------------------------------------------- DOM
/** Só deixa passar endereços seguros (https, http, mailto, tel ou páginas do próprio site). */
export function safeUrl(v) {
  const s = String(v ?? '');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s.replace(/[\u0000- \u007f-\u009f]/g, ''));
  return !scheme || /^(https?|mailto|tel)$/i.test(scheme[1]) ? s : '';
}
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (URL_ATTRS.has(k)) el.setAttribute(k, safeUrl(v));
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const brl = (cents) => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** "1.234,56", "1234,56", "1.234", "12.50" ou "R$ 10" → centavos (null se inválido). */
export function parseBRL(text) {
  let s = String(text ?? '').replace(/R\$|\s/gi, '');
  if (!s || /[^\d.,]/.test(s)) return null;                                  // letras, sinal de menos…
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');           // 1.234,56
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');          // 1.234 = mil duzentos e trinta e quatro
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [int, dec = ''] = s.split('.');
  const n = Number(int) * 100 + Number((dec + '00').slice(0, 2));
  return Number.isSafeInteger(n) ? n : null;
}
export const centsToInput = (c) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));

export function toast(msg, kind = 'ok') {
  let box = document.querySelector('.toasts');
  if (!box) { box = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
  const t = h('div', { class: `toast toast-${kind}` }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('out'), 3200);
  setTimeout(() => t.remove(), 3700);
}

/** Fecha o diálogo só num clique de verdade fora dele
 *  (não fecha ao clicar na borda nem ao arrastar uma seleção de texto para fora). */
export function closeOnBackdrop(dlg) {
  const outside = (e) => {
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let armed = false;
  dlg.addEventListener('pointerdown', (e) => { armed = e.target === dlg && outside(e); });
  dlg.addEventListener('click', (e) => { if (armed && e.target === dlg && outside(e)) dlg.close(); armed = false; });
}

export const STATUS_LABEL = {
  pendente: 'Aguardando confirmação', confirmado: 'Confirmado', enviado: 'Enviado',
  concluido: 'Concluído', recusado: 'Recusado', cancelado: 'Cancelado',
};
export function formatDate(d) {
  const date = new Date(d);
  return isNaN(date) ? String(d) : date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}
export function productDetail(p) {
  return [p.set_name, p.card_number && `#${p.card_number}`, p.rarity, p.condition, p.language].filter(Boolean).join(' · ');
}
export function productImage(p, cls = 'thumb', { eager = false } = {}) {
  if (p.image) {
    const img = h('img', { class: cls, alt: p.name, decoding: 'async', loading: eager ? 'eager' : 'lazy', referrerpolicy: 'no-referrer', 'data-loading': '' });
    if (eager) img.setAttribute('fetchpriority', 'high');
    const done = () => img.removeAttribute('data-loading');
    img.addEventListener('load', done, { once: true }); img.addEventListener('error', done, { once: true });
    img.src = p.image;
    return img;
  }
  return h('div', { class: `${cls} thumb-empty ${p.type}`, 'aria-hidden': 'true' },
    h('span', {}, p.type === 'lacrado' ? 'LACRADO' : 'CARTA'));
}
export const waPhone = (phone) => { const d = String(phone).replace(/\D/g, ''); return d.length <= 11 ? `55${d}` : d; };
export const waLink = (phone, text) => `https://wa.me/${waPhone(phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

/** Mensagem do pedido enviada ao lojista */
export function orderMessage(o, c) {
  const pickup = (o.delivery || c.delivery) === 'retirada';
  const lines = [
    `*Novo pedido ${o.code}* — ${CONFIG.storeName}`, '',
    ...o.items.map((i) => `• ${i.qty}x ${i.name}${i.detail ? ` (${i.detail})` : ''} — ${brl(i.price_cents * i.qty)}`), '',
    `Subtotal: ${brl(o.subtotal_cents)}`,
    pickup ? 'Entrega: 🤝 *Retirar em mãos* (combinar local e horário)' : `Frete: ${o.free_shipping ? 'GRÁTIS (Jundiaí/Várzea Paulista)' : 'a calcular pelo lojista'}`, '',
    `*Cliente:* ${c.customer_name || c.name}`,
    `Telefone: ${c.phone}${c.email ? ` | E-mail: ${c.email}` : ''}`,
    pickup ? null : `Endereço: ${c.street}, ${c.number}${c.complement ? ` - ${c.complement}` : ''} — ${c.district}, ${c.city}/${c.state} — CEP ${c.cep}`,
  ].filter((l) => l !== null);
  if (c.notes) lines.push(`Obs.: ${c.notes}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------- Sessão do admin
let session = null;
try { session = JSON.parse(sessionStorage.getItem('sb-session') || 'null'); } catch { /* ignore */ }
function setSession(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token,
    expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), email: s.user?.email || session?.email } : null;
  try { session ? sessionStorage.setItem('sb-session', JSON.stringify(session)) : sessionStorage.removeItem('sb-session'); } catch { /* ignore */ }
}

class ApiError extends Error { constructor(msg, status, raw) { super(msg); this.status = status; this.raw = raw || msg; } }

async function authCall(path, body) {
  let res;
  try {
    res = await fetch(`${BASE}/auth/v1/${path}`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new ApiError('Sem conexão com o servidor.', 0); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const raw = data.error_description || data.msg || data.message || '';
    const msg = /invalid login|invalid_credentials|invalid_grant/i.test(raw + data.error_code + data.code + data.error) ? 'E-mail ou senha incorretos'
      : /rate|too many/i.test(raw) || res.status === 429 ? 'Muitas tentativas. Aguarde alguns minutos.'
      : /not confirmed/i.test(raw) ? 'E-mail ainda não confirmado no Supabase.' : (raw || `Erro ${res.status}`);
    throw new ApiError(msg, res.status, raw);
  }
  return data;
}

let refreshing = null;
async function accessToken() {
  if (!session) return null;
  if (session.expires_at * 1000 - Date.now() > 60_000) return session.access_token;
  // sem internet não desloga: só descarta a sessão se o Supabase recusar a renovação
  refreshing ||= authCall('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
    .then(setSession).catch((e) => { if (e.status !== 0) setSession(null); }).finally(() => { refreshing = null; });
  await refreshing;
  return session?.access_token || null;
}

export const auth = {
  get email() { return session?.email || null; },
  get loggedIn() { return !!session; },
  async login(email, password) { setSession(await authCall('token?grant_type=password', { email, password })); },
  async logout() {
    const t = await accessToken();
    if (t) fetch(`${BASE}/auth/v1/logout`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${t}` } }).catch(() => {});
    setSession(null);
  },
};

// ---------------------------------------------------------------- REST / RPC / Storage
async function request(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
  if (!configured) throw new ApiError('Loja ainda não configurada: edite o arquivo js/config.js.', 0);
  const token = await accessToken();
  const h2 = { apikey: KEY, ...headers };
  if (token) h2.Authorization = `Bearer ${token}`;
  let payload = body;
  if (body !== undefined && !raw) { h2['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try { res = await fetch(`${BASE}${path}`, { method, headers: h2, body: payload }); }
  catch { throw new ApiError('Sem conexão com o servidor. Tente novamente.', 0); }
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const original = String((data && (data.message || data.error_description || data.msg || data.error)) || `Erro ${res.status}`);
    if (token && (res.status === 401 || /JWT expired|invalid JWT/i.test(original))) {
      setSession(null); throw new ApiError('Sessão expirada. Entre novamente.', 401, original);
    }
    // guarda a mensagem original (o site usa para descobrir colunas que ainda não existem)
    throw new ApiError(friendly(original, res.status), res.status, original);
  }
  return data;
}

// mensagens técnicas do banco → mensagens que dá para entender
const FRIENDLY = [
  [/Invalid API key|No API key/i, 'Chave do Supabase inválida: confira o arquivo js/config.js.'],
  [/permission denied|row-level security|Acesso negado/i, 'Sem permissão. Entre novamente como administrador.'],
  [/PGRST|schema cache|does not exist/i, 'Banco desatualizado: rode o arquivo supabase/setup.sql no Supabase (SQL Editor, papel "postgres").'],
  [/products_photos_check/, 'Fotos reais inválidas: use até 8 imagens enviadas pelo painel.'],
  [/products_compare_at_check/, 'Promoção: o preço original precisa ser maior que o preço de venda (máx. R$ 1.000.000,00).'],
  [/products_image_check/, 'Link da imagem inválido: use um endereço que comece com https:// e não tenha espaços.'],
  [/products_price_cents_check/, 'Preço inválido (de R$ 0,00 a R$ 1.000.000,00).'],
  [/products_stock_check/, 'Estoque inválido (de 0 a 100.000).'],
  [/products_name_check/, 'O nome do produto precisa ter de 1 a 150 caracteres.'],
  [/violates check constraint|violates not-null/i, 'Algum campo está com valor inválido. Confira os dados.'],
  [/value too long|out of range|invalid input syntax/i, 'Algum valor está em formato inválido ou longo demais.'],
  [/rate limit|too many requests/i, 'Muitas requisições seguidas. Aguarde um pouco e tente de novo.'],
];
function friendly(msg, status) {
  const hit = FRIENDLY.find(([re]) => re.test(msg));
  if (hit) return hit[1];
  if (status === 429) return 'Muitas requisições seguidas. Aguarde um pouco e tente de novo.';
  if (status >= 500) return 'O servidor está instável no momento. Tente de novo em instantes.';
  return msg;
}

export const db = {
  select: (table, query = '') => request(`/rest/v1/${table}?${query}`),
  insert: (table, row) => request(`/rest/v1/${table}`, { method: 'POST', body: row, headers: { Prefer: 'return=representation' } }).then((r) => r?.[0]),
  update: (table, query, patch) => request(`/rest/v1/${table}?${query}`, { method: 'PATCH', body: patch, headers: { Prefer: 'return=representation' } }).then((r) => r?.[0]),
  // devolve as linhas apagadas (lista vazia = nada foi apagado, ex.: sem permissão)
  remove: (table, query) => request(`/rest/v1/${table}?${query}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } }).then((r) => r || []),
  rpc: (fn, args = {}) => request(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args }),
};

const PUBLIC_PREFIX = `${BASE}/storage/v1/object/public/${BUCKET}/`;
const OK_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const toBlob = (canvas, type, quality) => new Promise((r) => canvas.toBlob(r, type, quality));
/** Reduz e converte antes de enviar (fotos de celular de 4 MB viram ~150 KB).
 *  WebP quando o navegador sabe gerar; no Safari/iPhone (que não gera WebP) usa JPEG,
 *  e PNG continua PNG para não perder a transparência de um logo. */
async function optimizeImage(file, maxSide) {
  const native = Object.keys(OK_TYPES).includes(file.type);
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return native ? file : null; }
  try {
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), hh = Math.max(1, Math.round(bmp.height * scale));
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: hh });
    canvas.getContext('2d').drawImage(bmp, 0, 0, w, hh);
    const webp = await toBlob(canvas, 'image/webp', 0.84);
    if (webp?.type === 'image/webp' && (!native || webp.size < file.size || scale < 1)) return webp;
    if (native && scale === 1) return file;
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const out = await toBlob(canvas, type, 0.88);
    if (out?.type === type) return out;
  } catch { /* usa o original abaixo */ } finally { bmp.close?.(); }
  return native ? file : null;
}
const randomId = () => crypto.randomUUID?.()
  ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export async function uploadImage(original, { maxSide = 1400 } = {}) {
  const looksImage = /^image\//.test(original?.type || '') || /\.(jpe?g|png|webp|heic|heif|avif|gif)$/i.test(original?.name || '');
  if (!looksImage) throw new ApiError('Envie uma imagem JPG, PNG ou WEBP.', 400);
  if (original.size > 30_000_000) throw new ApiError('Imagem muito grande (máx. 30 MB).', 413);
  const file = await optimizeImage(original, maxSide);
  if (!file) throw new ApiError('Não consegui abrir esse formato de imagem. Envie JPG, PNG ou WEBP.', 415);
  if (file.size > 5_000_000) throw new ApiError('Imagem muito grande mesmo após otimizar (máx. 5 MB).', 413);
  const ext = OK_TYPES[file.type];
  const name = `${randomId()}.${ext}`;
  await request(`/storage/v1/object/${BUCKET}/${name}`, { method: 'POST', body: file, raw: true, headers: { 'Content-Type': file.type, 'Cache-Control': 'max-age=31536000' } });
  return PUBLIC_PREFIX + name;
}
export async function deleteImage(url) {
  if (!url || !url.startsWith(PUBLIC_PREFIX)) return;
  await request(`/storage/v1/object/${BUCKET}/${url.slice(PUBLIC_PREFIX.length)}`, { method: 'DELETE' }).catch(() => {});
}
