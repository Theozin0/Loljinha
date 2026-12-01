import { h, brl, toast, STATUS_LABEL, formatDate, productDetail, productImage, db, CONFIG, configured, orderMessage, waLink, closeOnBackdrop, install } from './common.js?v=20261130-2337';
import { loadTheme, applyTheme } from './theme.js?v=20261130-2337';

const $ = (s) => document.querySelector(s);
const newFilters = () => ({ langs: new Set(), conds: new Set(), sets: new Set(), min: null, max: null, inStock: true, onSale: false });
/** % de desconto (0 se não estiver em promoção) */
const offPct = (p) => (p.compare_at_cents > p.price_cents ? Math.max(1, Math.round((1 - p.price_cents / p.compare_at_cents) * 100)) : 0);
const state = { products: [], filter: 'todos', search: '', sort: 'destaque', f: newFilters(), cart: loadCart() };
const FREE = ['jundiai', 'varzea paulista'];
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// ---------- Carrinho (localStorage)
/** Lê o carrinho salvo, descartando qualquer coisa estranha (id inválido, quantidade quebrada…). */
function loadCart() {
  const cart = {};
  try {
    const raw = JSON.parse(localStorage.getItem('cart') || '{}');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [id, qty] of Object.entries(raw)) {
        if (/^[1-9]\d{0,14}$/.test(id) && Number.isInteger(qty) && qty >= 1 && qty <= 100) cart[id] = qty;
      }
    }
  } catch { /* carrinho corrompido: começa vazio */ }
  return cart;
}
function saveCart() { try { localStorage.setItem('cart', JSON.stringify(state.cart)); } catch { /* modo privado */ } renderCart(); }
const product = (id) => state.products.find((p) => p.id === Number(id));
function cartLines() {
  return Object.entries(state.cart).map(([id, qty]) => ({ p: product(id), qty })).filter((l) => l.p);
}
function addToCart(p, qty = 1) {
  const cur = state.cart[p.id] || 0;
  if (cur + qty > p.stock) return toast(`Só temos ${p.stock} em estoque.`, 'warn');
  if (cur + qty > 100) return toast('Máximo de 100 unidades por produto em um pedido.', 'warn');
  state.cart[p.id] = cur + qty;
  saveCart();
  toast(`${p.name} adicionado ao carrinho`);
  bump();
}
function bump() {
  for (const b of [$('#cartCount'), $('#cartCountBottom')]) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
  navigator.vibrate?.(12);
}

// ---------- Vitrine
const PRODUCTS_CACHE = 'products-cache-v3';
function skeletons(n = 8) {
  $('#grid').replaceChildren(...Array.from({ length: n }, () => h('div', { class: 'product skeleton', 'aria-hidden': 'true' },
    h('div', { class: 'product-media' }),
    h('div', { class: 'product-body' }, h('div', { class: 'sk-line w80' }), h('div', { class: 'sk-line w60' }), h('div', { class: 'sk-line w40' })))));
}
function setProducts(rows) {
  state.products = [...rows.filter((p) => p.stock > 0), ...rows.filter((p) => p.stock <= 0)];
}
/** Mostra na hora a última lista conhecida (cache) e atualiza em segundo plano. */
function loadCachedProducts() {
  try {
    const c = JSON.parse(localStorage.getItem(PRODUCTS_CACHE) || 'null');
    if (c && Date.now() - c.t < 24 * 3600_000 && Array.isArray(c.rows)) {
      const rows = c.rows.filter((p) => p && Number.isInteger(p.id) && typeof p.name === 'string' && Number.isInteger(p.price_cents) && Number.isInteger(p.stock));
      if (!rows.length) return false;
      setProducts(rows); renderGrid(); renderCart(); return true;
    }
  } catch { /* cache corrompido: ignora */ }
  return false;
}
async function loadProducts() {
  try {
    if (!configured) throw new Error('Loja em configuração. Volte em breve!');
    const cols = 'id,type,name,set_name,card_number,condition,language,rarity,description,price_cents,stock,image,featured,created_at';
    const q = '&active=eq.true&order=featured.desc,created_at.desc';
    // colunas que dependem do banco estar atualizado: se alguma ainda não existir
    // (erro 400 citando a coluna), busca sem ela. Qualquer outro erro é mostrado.
    let optional = ['photos', 'compare_at_cents'], rows;
    for (;;) {
      try { rows = await db.select('products', `select=${[cols, ...optional].join(',')}${q}`); break; }
      catch (e) {
        const missing = e.status === 400 ? optional.filter((c) => String(e.raw || '').includes(c)) : [];
        if (!missing.length) throw e;
        optional = optional.filter((c) => !missing.includes(c));
      }
    }
    if (!Array.isArray(rows)) throw new Error('Resposta inesperada do servidor. Tente recarregar a página.');
    setProducts(rows);
    try { localStorage.setItem(PRODUCTS_CACHE, JSON.stringify({ t: Date.now(), rows })); } catch { /* ignore */ }
    // remove do carrinho o que saiu de estoque
    for (const [id, qty] of Object.entries(state.cart)) {
      const p = product(id);
      if (!p || p.stock <= 0) delete state.cart[id];
      else if (qty > p.stock) state.cart[id] = p.stock;
    }
    saveCart();
    renderGrid();
  } catch (e) {
    if (!state.products.length) { $('#grid').replaceChildren(h('p', { class: 'empty' }, e.message)); $('#resultCount').textContent = ''; }
    else if (e.status === 0 && !offlineWarned) { offlineWarned = true; toast('Sem internet: mostrando a última lista de produtos salva.', 'warn'); }
  } finally { $('#grid').setAttribute('aria-busy', 'false'); }
}
let offlineWarned = false;

function renderGrid() {
  const q = norm(state.search);
  const f = state.f;
  let list = state.products.filter((p) =>
    (state.filter === 'todos' || p.type === state.filter) &&
    (!f.inStock || p.stock > 0) &&
    (!f.langs.size || f.langs.has(p.language)) &&
    (!f.conds.size || f.conds.has(p.condition)) &&
    (!f.sets.size || f.sets.has(p.set_name)) &&
    (f.min == null || p.price_cents >= f.min * 100) &&
    (f.max == null || p.price_cents <= f.max * 100) &&
    (!f.onSale || offPct(p) > 0) &&
    (!q || norm([p.name, p.set_name, p.card_number, p.rarity, p.description].join(' ')).includes(q)));
  const sorters = {
    menor: (a, b) => a.price_cents - b.price_cents,
    maior: (a, b) => b.price_cents - a.price_cents,
    nome: (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
    recentes: (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')),
    desconto: (a, b) => offPct(b) - offPct(a),
  };
  if (sorters[state.sort]) list = [...list].sort(sorters[state.sort]);
  const grid = $('#grid');
  const total = list.length;
  $('#resultCount').replaceChildren(...(state.products.length
    ? [h('b', {}, total), ` ${total === 1 ? 'item encontrado' : 'itens encontrados'}${q ? ` para “${state.search.trim()}”` : ''}`] : []));
  renderActiveFilters();
  if (!list.length) return grid.replaceChildren(h('p', { class: 'empty' }, state.products.length ? 'Nenhum produto encontrado com esses filtros.' : 'Em breve novos produtos por aqui!'));
  grid.replaceChildren(...list.map((p, i) => productCard(p, i)));
}

function productCard(p, i = 99) {
  const out = p.stock <= 0, lang = langBadge(p.language), cond = condCode(p.condition), off = offPct(p);
  return h('article', { class: `product ${out ? 'out' : ''} ${off ? 'has-off' : ''}` },
    h('button', { class: 'product-media', onclick: () => openProduct(p), 'aria-label': `Ver ${p.name}` },
      productImage(p, 'thumb', { eager: i < 4 }),
      h('span', { class: `tag ${p.type}` }, p.type === 'lacrado' ? 'Lacrado' : 'Avulsa'),
      p.featured ? h('span', { class: 'tag star' }, '★') : null,
      off ? h('span', { class: 'off-ribbon', 'aria-label': `${off}% de desconto` }, `-${off}%`) : null,
      lang ? h('span', { class: 'pill-badge lang', title: p.language }, h('small', {}, lang[0]), lang[1]) : null,
      (cond || p.photos?.length) ? h('span', { class: 'badges-right' },
        p.photos?.length ? h('span', { class: 'pill-badge cam', title: `${p.photos.length} foto(s) real(is) da carta` }, CAM_ICON()) : null,
        cond ? h('span', { class: 'pill-badge cond', title: p.condition }, cond) : null) : null),
    h('div', { class: 'product-body' },
      h('h3', {}, p.name, p.card_number ? h('span', { class: 'num' }, ` (${p.card_number})`) : null),
      h('p', { class: 'detail' }, [p.set_name, p.rarity].filter(Boolean).join(' · ') || ' '),
      h('div', { class: 'price-row' },
        h('span', { class: `units ${out ? 'low' : ''}` }, out ? 'Esgotado' : `${p.stock} un.`),
        h('span', { class: 'price-col' },
          off ? h('s', { class: 'old-price', 'aria-label': `de ${brl(p.compare_at_cents)}` }, brl(p.compare_at_cents)) : null,
          h('strong', { class: `price ${off ? 'sale' : ''}` }, brl(p.price_cents)))),
      h('button', { class: 'btn primary buy', disabled: out, onclick: () => addToCart(p) }, out ? 'Esgotado' : 'Comprar')));
}

// ---------- Filtros (idioma, condição, coleção, preço)
const LANGS = {
  'Português': ['BR', 'PT-BR'], 'Inglês': ['US', 'ENG'], 'Japonês': ['JP', 'JP'], 'Espanhol': ['ES', 'ESP'],
  'Chinês': ['CN', 'CH'], 'Coreano': ['KR', 'KOR'], 'Francês': ['FR', 'FRA'], 'Alemão': ['DE', 'ALE'], 'Italiano': ['IT', 'ITA'],
};
function langBadge(l) { return l ? (LANGS[l] || [l.slice(0, 2).toUpperCase(), l]) : null; }
function condCode(c) { const m = /^([A-Z]{1,3})\b/.exec(c || ''); return m ? m[1] : (c ? c.slice(0, 3).toUpperCase() : ''); }
function condLabel(c) { const m = /^([A-Z]{1,3})\s*\((.+)\)\s*$/.exec(c || ''); return m ? `${m[1]} · ${m[2]}` : c; }
const TITLES = { todos: 'Todos os produtos', avulsa: 'Cartas Avulsas', lacrado: 'Lacrados' };

let draft = null;
const cloneF = (f) => ({ ...f, langs: new Set(f.langs), conds: new Set(f.conds), sets: new Set(f.sets) });
const activeCount = (f) => f.langs.size + f.conds.size + f.sets.size + (f.min != null || f.max != null ? 1 : 0) + (f.inStock ? 0 : 1) + (f.onSale ? 1 : 0);

function priceBounds(list) {
  if (!list.length) return null;
  const prices = list.map((p) => p.price_cents / 100);
  return { lo: Math.floor(Math.min(...prices)), hi: Math.ceil(Math.max(...prices)) };
}
function countBy(list, key) {
  const m = new Map();
  for (const p of list) if (p[key]) m.set(p[key], (m.get(p[key]) || 0) + 1);
  return [...m.entries()];
}

function openFilters() {
  draft = cloneF(state.f);
  renderFilterBody();
  $('#filterDialog').showModal();
}
function renderFilterBody() {
  const base = state.products.filter((p) => (state.filter === 'todos' || p.type === state.filter) && (!draft.inStock || p.stock > 0));
  const section = (title, entries, set, label = (v) => v, prefix) => entries.length ? h('fieldset', { class: 'f-group' },
    h('legend', {}, title),
    h('div', { class: 'f-chips' }, entries.map(([v, n]) => {
      const pre = prefix?.(v);
      return h('button', { type: 'button', class: `f-chip ${set.has(v) ? 'on' : ''}`, 'aria-pressed': String(set.has(v)),
        onclick: (e) => { set.has(v) ? set.delete(v) : set.add(v); e.currentTarget.classList.toggle('on'); e.currentTarget.setAttribute('aria-pressed', String(set.has(v))); } },
        pre ? h('small', { class: 'f-pre' }, pre) : null, label(v), h('span', { class: 'f-n' }, n));
    }))) : null;

  const order = (arr, pref) => arr.sort((a, b) => (pref.indexOf(a[0]) + 1 || 99) - (pref.indexOf(b[0]) + 1 || 99) || b[1] - a[1]);
  const langs = order(countBy(base, 'language'), Object.keys(LANGS));
  const conds = order(countBy(base, 'condition'), ['NM', 'SP', 'MP', 'HP', 'D'].map((c) => base.find((p) => condCode(p.condition) === c)?.condition).filter(Boolean));
  const sets = countBy(base, 'set_name').sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR')).slice(0, 24);

  const bounds = priceBounds(base);
  let priceSec = null;
  if (bounds && bounds.hi > bounds.lo) {
    const step = Math.max(1, Math.round((bounds.hi - bounds.lo) / 200));
    bounds.hi = bounds.lo + Math.ceil((bounds.hi - bounds.lo) / step) * step;   // o máximo cai exatamente num passo
    const lo = Math.max(bounds.lo, Math.min(draft.min ?? bounds.lo, bounds.hi)), hi = Math.min(bounds.hi, Math.max(draft.max ?? bounds.hi, bounds.lo));
    const rMin = h('input', { type: 'range', min: bounds.lo, max: bounds.hi, step, value: lo, 'aria-label': 'Preço mínimo' });
    const rMax = h('input', { type: 'range', min: bounds.lo, max: bounds.hi, step, value: hi, 'aria-label': 'Preço máximo' });
    const fill = h('i'), summary = h('p', { class: 'f-range-sum' }), minL = h('b'), maxL = h('b');
    const reais = (v) => `R$ ${Number(v).toLocaleString('pt-BR')}`;
    const sync = (which) => {
      let a = Number(rMin.value), b = Number(rMax.value);
      if (a > b) { if (which === 'min') rMin.value = a = b; else rMax.value = b = a; }
      const pct = (v) => ((v - bounds.lo) / (bounds.hi - bounds.lo)) * 100;
      fill.style.left = `${pct(a)}%`; fill.style.right = `${100 - pct(b)}%`;
      summary.textContent = `${reais(a)} – ${reais(b)}`; minL.textContent = reais(a); maxL.textContent = reais(b);
      draft.min = a > bounds.lo ? a : null; draft.max = b < bounds.hi ? b : null;
    };
    rMin.addEventListener('input', () => sync('min')); rMax.addEventListener('input', () => sync('max'));
    priceSec = h('fieldset', { class: 'f-group' }, h('legend', {}, 'Preço'), summary,
      h('div', { class: 'range2' }, h('div', { class: 'range2-track' }, fill), rMin, rMax),
      h('div', { class: 'f-range-labels' }, h('span', {}, 'Mín: ', minL), h('span', {}, 'Máx: ', maxL)));
    sync();
  }

  const stockToggle = h('label', { class: 'f-switch' },
    h('input', { type: 'checkbox', checked: draft.inStock, onchange: (e) => { draft.inStock = e.target.checked; renderFilterBody(); } }),
    h('span', { class: 'f-switch-ui', 'aria-hidden': 'true' }), 'Mostrar só itens em estoque');

  $('#filterBody').replaceChildren(...[
    section('Idioma', langs, draft.langs, (v) => langBadge(v)[1], (v) => langBadge(v)[0]),
    section('Condição', conds, draft.conds, condLabel),
    section('Coleção', sets, draft.sets),
    priceSec,
    h('fieldset', { class: 'f-group' }, h('legend', {}, 'Disponibilidade'), stockToggle,
      base.some((p) => offPct(p)) ? h('label', { class: 'f-switch' },
        h('input', { type: 'checkbox', checked: draft.onSale, onchange: (e) => { draft.onSale = e.target.checked; } }),
        h('span', { class: 'f-switch-ui', 'aria-hidden': 'true' }), `🏷️ Só promoções (${base.filter((p) => offPct(p)).length})`) : null),
  ].filter(Boolean));   // seções sem opções (ex.: preço quando só há 1 valor) não aparecem
}
function applyFilters(f) {
  state.f = f;
  const n = activeCount(f);
  $('#filterCount').textContent = n; $('#filterCount').hidden = !n;
  $('#openFilters').classList.toggle('on', n > 0);
  renderGrid();
}
function renderActiveFilters() {
  const f = state.f, pills = [];
  const pill = (text, remove) => pills.push(h('button', { type: 'button', class: 'a-pill', onclick: remove, 'aria-label': `Remover filtro ${text}` }, text, h('span', { 'aria-hidden': 'true' }, '✕')));
  for (const v of f.langs) pill(langBadge(v)[1], () => { f.langs.delete(v); applyFilters(f); });
  for (const v of f.conds) pill(condCode(v) || v, () => { f.conds.delete(v); applyFilters(f); });
  for (const v of f.sets) pill(v, () => { f.sets.delete(v); applyFilters(f); });
  const r = (v) => `R$ ${Number(v).toLocaleString('pt-BR')}`;
  if (f.min != null || f.max != null) pill(f.min != null && f.max != null ? `${r(f.min)} – ${r(f.max)}` : f.min != null ? `A partir de ${r(f.min)}` : `Até ${r(f.max)}`, () => { f.min = f.max = null; applyFilters(f); });
  if (!f.inStock) pill('Incluindo esgotados', () => { f.inStock = true; applyFilters(f); });
  if (f.onSale) pill('🏷️ Promoções', () => { f.onSale = false; applyFilters(f); });
  const box = $('#activeFilters');
  if (pills.length > 1) pills.push(h('button', { type: 'button', class: 'link', onclick: () => applyFilters(newFilters()) }, 'Limpar tudo'));
  box.replaceChildren(...pills); box.hidden = !pills.length;
}

function openProduct(p) {
  const dlg = $('#productDialog');
  let qty = 1;
  const qtyEl = h('span', { class: 'qty-val' }, '1');
  const setQty = (n) => { qty = Math.max(1, Math.min(p.stock, n)); qtyEl.textContent = qty; };
  const rows = [['Coleção', p.set_name], ['Número', p.card_number], ['Raridade', p.rarity], ['Condição', p.condition], ['Idioma', p.language]].filter(([, v]) => v);
  dlg.replaceChildren(
    h('div', { class: 'dialog-head' }, h('span', { class: `tag inline ${p.type}` }, p.type === 'lacrado' ? 'Produto lacrado' : 'Carta avulsa'),
      h('button', { class: 'icon-btn', onclick: () => dlg.close(), 'aria-label': 'Fechar' }, '✕')),
    h('div', { class: 'pd' },
      magnifier(h('div', { class: 'pd-media' }, productImage(p, 'pd-img', { eager: true }))),
      h('div', { class: 'pd-info' },
        h('h2', {}, p.name),
        h('dl', { class: 'specs' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v,
          k === 'Condição' && p.photos?.length ? h('button', { type: 'button', class: 'cam-btn', 'data-tip': 'Ver fotos reais da carta', 'aria-label': 'Ver fotos reais da carta', onclick: () => openPhotos(p) }, CAM_ICON()) : null)])),
        p.photos?.length ? h('button', { type: 'button', class: 'photos-link', onclick: () => openPhotos(p) }, CAM_ICON(), ` Ver ${p.photos.length === 1 ? 'foto real' : `${p.photos.length} fotos reais`} da carta`) : null,
        p.description ? h('p', { class: 'pd-desc' }, p.description) : null,
        offPct(p) ? h('p', { class: 'pd-old' }, h('s', {}, brl(p.compare_at_cents)), h('span', { class: 'off-chip' }, `-${offPct(p)}%`)) : null,
        h('p', { class: `price big ${offPct(p) ? 'sale' : ''}` }, brl(p.price_cents)),
        h('p', { class: 'muted small' }, p.stock > 0 ? `${p.stock} disponível(is)` : 'Esgotado'),
        p.stock > 0 ? h('div', { class: 'pd-buy' },
          h('div', { class: 'qty' }, h('button', { onclick: () => setQty(qty - 1), 'aria-label': 'Menos' }, '−'), qtyEl, h('button', { onclick: () => setQty(qty + 1), 'aria-label': 'Mais' }, '+')),
          h('button', { class: 'btn primary', onclick: () => { addToCart(p, qty); dlg.close(); } }, 'Adicionar ao carrinho')) : null)));
  dlg.showModal();
}

// ---------- Carrinho UI
function renderCart() {
  const lines = cartLines();
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + l.qty * l.p.price_cents, 0);
  $('#cartCount').textContent = count;
  $('#cartCountBottom').textContent = count; $('#cartCountBottom').hidden = !count;
  $('#cartSubtotal').textContent = brl(subtotal);
  $('#checkoutBtn').disabled = !count;
  $('#cartItems').replaceChildren(...(lines.length ? lines.map(({ p, qty }) =>
    h('div', { class: 'cart-line' },
      productImage(p, 'cart-thumb'),
      h('div', { class: 'cart-info' },
        h('strong', {}, p.name),
        h('small', { class: 'muted' }, productDetail(p)),
        h('div', { class: 'qty sm' },
          h('button', { 'aria-label': 'Menos', onclick: () => { if (qty <= 1) delete state.cart[p.id]; else state.cart[p.id] = qty - 1; saveCart(); } }, '−'),
          h('span', { class: 'qty-val' }, qty),
          h('button', { 'aria-label': 'Mais', onclick: () => { if (qty < p.stock) { state.cart[p.id] = qty + 1; saveCart(); } else toast(`Só temos ${p.stock} em estoque.`, 'warn'); } }, '+'))),
      h('div', { class: 'cart-right' },
        h('strong', {}, brl(p.price_cents * qty)),
        h('button', { class: 'link danger', onclick: () => { delete state.cart[p.id]; saveCart(); } }, 'remover'))))
    : [h('p', { class: 'empty' }, 'Seu carrinho está vazio.')]));
}
function openCart(open) {
  $('#cart').classList.toggle('open', open);
  $('#cart').setAttribute('aria-hidden', String(!open));
  $('#cartBackdrop').hidden = !open;
}

// ---------- Checkout
// ---------- Checkout simplificado: nome, WhatsApp, CEP e número
const co = { addr: null, cepDone: '', manual: false, delivery: 'entrega' };
const isPickup = () => co.delivery === 'retirada';
const onlyDigits = (v) => String(v || '').replace(/\D/g, '');
function maskPhone(v) {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
const maskCep = (v) => { const d = onlyDigits(v).slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };

// mesma regra do banco: cidade E CEP de Jundiaí (13200-001 a 13219-999) ou Várzea Paulista (13220-001 a 13229-999)
function isFree(city, uf, cep = $('#checkoutForm').cep.value) {
  const d = onlyDigits(cep);
  return FREE.includes(norm(city)) && norm(uf) === 'sp' && d.length === 8 && d >= '13200000' && d <= '13229999';
}

function renderSummary() {
  const lines = cartLines();
  const subtotal = lines.reduce((s, l) => s + l.qty * l.p.price_cents, 0);
  const f = $('#checkoutForm');
  const city = co.addr?.city || f.city.value, uf = co.addr?.state || f.state.value;
  const ship = isPickup() ? h('span', { class: 'co-free' }, 'Sem frete 🤝')
    : !city ? h('span', { class: 'muted' }, 'informe o CEP')
    : isFree(city, uf) ? h('span', { class: 'co-free' }, 'GRÁTIS 🎉') : h('span', { class: 'muted' }, 'a combinar');
  $('#coSummary').replaceChildren(
    h('ul', { class: 'co-items' }, lines.map(({ p, qty }) => h('li', {},
      productImage(p, 'co-thumb'),
      h('span', { class: 'co-name' }, qty > 1 ? `${qty}× ` : '', p.name),
      h('span', {}, brl(p.price_cents * qty))))),
    h('div', { class: 'co-totals' },
      h('div', {}, h('span', {}, 'Frete'), ship),
      h('div', { class: 'co-total' }, h('span', {}, 'Total'), h('strong', {}, brl(subtotal), !isPickup() && (!city || !isFree(city, uf)) ? h('small', {}, ' + frete') : null))));
}

function showManual(show, focus) {
  co.manual = show;
  $('#coManual').hidden = !show;
  const f = $('#checkoutForm');
  for (const n of ['street', 'district', 'city', 'state']) f[n].required = show;
  if (show && co.addr) { f.street.value ||= co.addr.street; f.district.value ||= co.addr.district; f.city.value ||= co.addr.city; f.state.value ||= co.addr.state; }
  if (show && focus) (f.street.value ? f.number : f.street).focus();
  renderAddress(); renderSummary();
}
function renderAddress() {
  const box = $('#coAddress');
  if (!co.addr || co.manual) { box.hidden = true; return; }
  const a = co.addr;
  box.hidden = false;
  box.replaceChildren(
    h('span', { class: 'co-pin', 'aria-hidden': 'true' }, '📍'),
    h('span', { class: 'co-addr-text' }, a.street ? `${a.street}, ${a.district} — ` : '', h('b', {}, `${a.city}/${a.state}`),
      isFree(a.city, a.state) ? h('span', { class: 'co-free-tag' }, 'Frete grátis') : null),
    h('button', { type: 'button', class: 'link', onclick: () => showManual(true, true) }, 'corrigir'));
}

async function lookupCep() {
  const f = $('#checkoutForm');
  const cep = onlyDigits(f.cep.value);
  if (cep.length !== 8 || cep === co.cepDone) return;
  co.cepDone = cep;
  const box = $('#coAddress');
  box.hidden = false; box.replaceChildren(h('span', { class: 'muted' }, 'Buscando endereço…'));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);       // ViaCEP fora do ar não trava o checkout
  let offline = false;
  try {
    let d;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: ctrl.signal });
      if (!r.ok) throw new Error('http');
      d = await r.json();
    } catch (e) { offline = true; throw e; }
    if (onlyDigits(f.cep.value) !== cep) return;            // o cliente já mudou o CEP
    if (!d || d.erro) throw new Error('nao encontrado');
    const txt = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    co.addr = { street: txt(d.logradouro, 150), district: txt(d.bairro, 80), city: txt(d.localidade, 80), state: /^[A-Za-z]{2}$/.test(d.uf) ? d.uf.toUpperCase() : '' };
    for (const k of ['street', 'district', 'city', 'state']) f[k].value = co.addr[k];
    // CEP de cidade inteira (sem rua): pede só rua e bairro
    showManual(!co.addr.street || !co.addr.district || !co.addr.city || !co.addr.state, false);
    if (!co.manual) f.number.focus();
  } catch {
    if (onlyDigits(f.cep.value) !== cep) return;
    co.addr = null;
    if (offline) co.cepDone = '';                            // falha de rede: deixa tentar de novo
    box.replaceChildren(h('span', { class: 'co-warn' }, offline
      ? 'Não consegui buscar o endereço agora. Preencha abaixo ou tente o CEP de novo.'
      : 'Não achamos esse CEP. Confira o número ou preencha o endereço abaixo.'));
    showManual(true, false); box.hidden = false;
  } finally { clearTimeout(timer); }
}

function openCheckout() {
  const lines = cartLines();
  if (!lines.length) return;
  const f = $('#checkoutForm');
  try {
    const saved = JSON.parse(localStorage.getItem('customer') || '{}');
    for (const k of ['name', 'phone', 'cep', 'number', 'complement']) if (saved[k] && !f[k].value) f[k].value = saved[k];
    if (saved.street && onlyDigits(saved.cep) === onlyDigits(f.cep.value)) {
      co.addr = { street: saved.street, district: saved.district, city: saved.city, state: saved.state };
      co.cepDone = onlyDigits(saved.cep);
      for (const k of ['street', 'district', 'city', 'state']) f[k].value = saved[k] || '';
    }
    if (saved.complement) { $('[data-extra="complement"]').hidden = false; $('[data-more="complement"]').hidden = true; }
  } catch { /* ignore */ }
  f.phone.value = maskPhone(f.phone.value); f.cep.value = maskCep(f.cep.value);
  try { const sv = JSON.parse(localStorage.getItem('customer') || '{}'); if (!$('#coDelivery').hidden && sv.delivery) setDelivery(sv.delivery); } catch { /* ignore */ }
  showManual(false, false);
  if (onlyDigits(f.cep.value).length === 8 && !co.addr) lookupCep();
  renderSummary();
  openCart(false);
  $('#checkoutDialog').showModal();
  setTimeout(() => (['name', 'phone', 'cep', 'number'].map((n) => f[n]).find((i) => !i.value) || $('#placeOrder')).focus(), 50);
}

function setDelivery(v) {
  co.delivery = v === 'retirada' ? 'retirada' : 'entrega';
  const f = $('#checkoutForm');
  f.querySelectorAll('[name=delivery]').forEach((r) => { r.checked = r.value === co.delivery; });
  $('#coShip').hidden = isPickup();
  $('#coPickupInfo').hidden = !isPickup();
  f.querySelector('[data-more="complement"]').hidden = isPickup() || !f.querySelector('[data-extra="complement"]').hidden;
  if (isPickup()) f.querySelector('[data-extra="complement"]').hidden = true;
  f.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
  renderSummary();
}

function checkoutErrors(f) {
  const errs = [];
  if (f.name.value.trim().length < 3) errs.push([f.name, 'Informe seu nome']);
  if (onlyDigits(f.phone.value).length < 10) errs.push([f.phone, 'WhatsApp com DDD']);
  if (isPickup()) return errs;   // retirada: só nome e WhatsApp
  if (onlyDigits(f.cep.value).length !== 8) errs.push([f.cep, 'CEP com 8 números']);
  else if (!co.addr && !co.manual) errs.push([f.cep, 'CEP válido']);
  if (!f.number.value.trim()) errs.push([f.number, 'Número da casa (ou "s/n")']);
  if (co.manual) for (const [n, m] of [['street', 'Rua'], ['district', 'Bairro'], ['city', 'Cidade'], ['state', 'UF']])
    if (!f[n].value.trim()) errs.push([f[n], m]);
  if (co.manual && f.state.value.trim() && !/^[A-Za-z]{2}$/.test(f.state.value.trim())) errs.push([f.state, 'UF com 2 letras (ex.: SP)']);
  return errs;
}

let ordering = false;   // impede pedido duplicado (duplo clique / Enter repetido)
async function placeOrder(ev) {
  ev.preventDefault();
  if (ordering) return;
  ordering = true;
  const f = ev.target;
  const btn = $('#placeOrder');
  btn.disabled = true;
  let waWin = null;
  try {
    f.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
    if (!isPickup() && onlyDigits(f.cep.value).length === 8 && !co.addr && !co.manual) await lookupCep();
    const errs = checkoutErrors(f);
    if (errs.length) {
      errs.forEach(([el]) => el.classList.add('invalid'));
      errs[0][0].focus();
      return toast(`Falta: ${errs.map(([, m]) => m).join(', ')}`, 'warn');
    }
    // abre a aba do WhatsApp já no clique (senão o navegador bloqueia por ser "pop-up")
    waWin = CONFIG.storeWhatsapp ? window.open('', '_blank') : null;
    btn.textContent = 'Enviando…';
    await sendOrder(f, waWin);
  } catch (e) {
    toast(e.message, 'err');
    if (/estoque|disponível/i.test(e.message)) loadProducts();
    try { waWin?.close(); } catch { /* ignore */ }
  } finally { ordering = false; btn.disabled = false; btn.textContent = 'Finalizar'; }
}

async function sendOrder(f, waWin) {
  const customer = Object.fromEntries(new FormData(f));
  customer.phone = maskPhone(customer.phone);
  customer.cep = maskCep(customer.cep);
  if (!co.manual && co.addr) Object.assign(customer, co.addr);
  if (isPickup()) {
    customer.delivery = 'retirada';
    for (const k of ['cep', 'street', 'number', 'complement', 'district', 'city', 'state']) customer[k] = '';
  } else customer.delivery = 'entrega';
  customer.state = String(customer.state || '').toUpperCase();
  const lines = cartLines();
  if (!lines.length) throw new Error('Seu carrinho está vazio.');
  const expected = lines.reduce((s, l) => s + l.qty * l.p.price_cents, 0);
  const order = await db.rpc('place_order', { p_customer: customer, p_items: lines.map(({ p, qty }) => ({ id: p.id, qty })) });
  if (!order?.code || !Array.isArray(order.items)) throw new Error('Resposta inesperada do servidor. Confira em "Meu pedido" antes de tentar de novo.');
  const whatsappUrl = CONFIG.storeWhatsapp ? waLink(CONFIG.storeWhatsapp, orderMessage(order, customer)) : null;
  try {
    const prev = JSON.parse(localStorage.getItem('customer') || '{}');
    const { notes, ...keep } = customer;
    // na retirada não apaga o endereço que o cliente já tinha salvo
    localStorage.setItem('customer', JSON.stringify(isPickup() ? { ...(prev && typeof prev === 'object' ? prev : {}), name: keep.name, phone: keep.phone, delivery: 'retirada' } : keep));
  } catch { /* modo privado */ }
  f.notes.value = '';
  state.cart = {}; saveCart();
  $('#checkoutDialog').close();
  // o preço que vale é o do servidor: avisa se mudou desde que o carrinho foi montado
  showDone(order, whatsappUrl, customer, order.subtotal_cents !== expected);
  if (waWin) { try { waWin.opener = null; waWin.location.href = whatsappUrl; } catch { /* usa o botão da tela final */ } }
  loadProducts();
}

function showDone(order, whatsappUrl, customer = {}, priceChanged = false) {
  const dlg = $('#doneDialog');
  const last4 = String(customer.phone || '').replace(/\D/g, '').slice(-4);
  const copyBtn = h('button', { type: 'button', class: 'code code-copy', title: 'Toque para copiar', onclick: () => {
    navigator.clipboard?.writeText(order.code).then(() => toast('Código copiado'), () => {});
  } }, order.code);
  dlg.replaceChildren(
    h('div', { class: 'done' },
      h('div', { class: 'done-icon' }, '✓'),
      h('h2', {}, 'Pedido solicitado!'),
      h('p', { class: 'muted' }, order.delivery === 'retirada'
        ? 'Vamos conferir o estoque e combinar o local e o horário da retirada com você pelo WhatsApp.'
        : order.free_shipping
        ? 'Seu frete é GRÁTIS. Vamos conferir o estoque e confirmar o pedido com você pelo WhatsApp.'
        : 'Vamos conferir o estoque, calcular o frete e te responder pelo WhatsApp com o valor total.'),
      priceChanged ? h('p', { class: 'notice small' }, `⚠️ O preço de algum item foi atualizado pela loja. Valor dos produtos no pedido: ${brl(order.subtotal_cents)}.`) : null,
      h('div', { class: 'done-help' },
        h('p', { class: 'done-help-title' }, '📦 Como consultar seu pedido'),
        h('ol', {},
          h('li', {}, 'Toque em ', h('b', {}, 'Meu pedido'), ' no menu da loja'),
          h('li', {}, 'Digite o código ', copyBtn),
          h('li', {}, 'e os 4 últimos números do seu WhatsApp', last4 ? [': ', h('b', {}, last4)] : '')),
        h('p', { class: 'small muted' }, 'Lá você vê se o pedido foi confirmado, o valor do frete e o total.')),
      whatsappUrl ? h('a', { class: 'btn whatsapp block', href: whatsappUrl, target: '_blank', rel: 'noopener' }, 'Enviar pedido pelo WhatsApp') : null,
      whatsappUrl ? h('p', { class: 'small muted' }, 'Se o WhatsApp não abriu sozinho, toque no botão acima.') : null,
      h('button', { class: 'btn ghost block', onclick: () => {
        dlg.close(); location.hash = 'pedido';
        const lf = $('#lookupForm');
        lf.code.value = order.code; if (last4) lf.phone.value = last4;
        if (last4) lf.requestSubmit();
      } }, 'Acompanhar pedido agora')));
  dlg.showModal();
}

// ---------- Sugestões
async function sendSuggestion(ev) {
  ev.preventDefault();
  const f = ev.target;
  const btn = f.querySelector('button');
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const d = Object.fromEntries(new FormData(f));
    if (!d.website) await db.rpc('submit_suggestion', { p_name: d.name, p_contact: d.contact, p_product: d.product, p_details: d.details });
    f.reset();
    toast('Sugestão enviada. Obrigado!');
  } catch (e) { toast(e.message, 'err'); } finally { btn.disabled = false; }
}

// ---------- Consulta de pedido
let looking = false;
async function lookupOrder(ev) {
  ev.preventDefault();
  if (looking) return;
  looking = true;
  const out = $('#lookupResult');
  const btn = ev.target.querySelector('button');
  if (btn) btn.disabled = true;
  try {
    const d = Object.fromEntries(new FormData(ev.target));
    const o = await db.rpc('lookup_order', { p_code: String(d.code || '').trim().toUpperCase(), p_phone: d.phone });
    if (!o || o.error || !Array.isArray(o.items)) throw new Error(o?.error || 'Pedido não encontrado. Confira o código e o telefone.');
    out.replaceChildren(h('div', { class: 'card order-view' },
      h('div', { class: 'order-top' }, h('strong', { class: 'code sm' }, o.code), h('span', { class: `status s-${o.status}` }, STATUS_LABEL[o.status] || o.status)),
      h('p', { class: 'muted small' }, `Feito em ${formatDate(o.created_at)} · ${o.delivery === 'retirada' ? 'Retirada em mãos' : `Entrega em ${o.city}/${o.state}`}`),
      h('ul', { class: 'order-items' }, o.items.map((i) => h('li', {}, h('span', {}, `${i.qty}× ${i.name}`), h('span', {}, brl(i.qty * i.price_cents))))),
      h('div', { class: 'sum' }, h('span', {}, 'Subtotal'), h('span', {}, brl(o.subtotal_cents))),
      h('div', { class: 'sum' }, h('span', {}, 'Frete'), h('span', {}, o.delivery === 'retirada' ? 'Retirada em mãos' : o.free_shipping ? 'Grátis' : o.shipping_cents == null ? 'a calcular' : brl(o.shipping_cents))),
      h('div', { class: 'sum big' }, h('span', {}, 'Total'), h('strong', {}, o.total_cents == null ? '—' : brl(o.total_cents))),
      o.admin_note ? h('p', { class: 'notice' }, o.admin_note) : null));
  } catch (e) { out.replaceChildren(h('p', { class: 'empty' }, e.message)); }
  finally { looking = false; if (btn) btn.disabled = false; }
}

// ---------- Navegação
function route() {
  const view = (location.hash || '#loja').slice(1);
  const valid = ['loja', 'sugestoes', 'pedido'].includes(view) ? view : 'loja';
  const current = document.querySelector('.view:not([hidden])')?.id;
  const apply = () => {
    document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== `view-${valid}`; });
    document.querySelectorAll('[data-nav]').forEach((a) => {
      a.classList.toggle('active', a.dataset.nav === valid);
      if (a.dataset.nav === valid) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  };
  if (current === `view-${valid}`) return apply();
  if (document.startViewTransition && current) document.startViewTransition(apply); else apply();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// ---------- Init
async function init() {
  document.querySelectorAll('[data-store-name]').forEach((el) => { el.textContent = CONFIG.storeName; });
  document.title = `${CONFIG.storeName} — Pokémon TCG`;
  // Prévia ao vivo da aba "Aparência" (o painel abre a loja num quadro e envia o rascunho)
  const preview = new URLSearchParams(location.search).has('previa') && window.parent !== window;
  if (preview) {
    window.addEventListener('message', (e) => {
      if (e.origin === location.origin && e.data?.type === 'theme-preview') applyTheme(e.data.settings, { storeName: CONFIG.storeName });
    });
    window.parent.postMessage({ type: 'preview-ready' }, location.origin);
  } else loadTheme({ storeName: CONFIG.storeName });

  $('#openFilters').addEventListener('click', openFilters);
  // links "Cartas avulsas" / "Lacrados" do rodapé já aplicam o tipo
  document.querySelectorAll('.site-footer [data-go]').forEach((a) => a.addEventListener('click', () => {
    setTimeout(() => {
      document.querySelector(`[data-filter="${a.dataset.go}"]`)?.click();
      document.querySelector('.shop-head')?.scrollIntoView({ behavior: 'smooth' });
    }, 30);
  }));
  $('#filterForm').addEventListener('submit', (e) => { e.preventDefault(); applyFilters(draft); $('#filterDialog').close(); });
  $('#clearFilters').addEventListener('click', () => { draft = newFilters(); renderFilterBody(); });
  document.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    $('#shopTitle').textContent = TITLES[b.dataset.filter] || TITLES.todos;
    document.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    state.filter = b.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach((x) => x.classList.toggle('active', x === b));
    renderGrid();
  }));
  let searchTimer;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.search = e.target.value; renderGrid(); }, 120);
  });
  // atalho: "/" abre a busca
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]') && !document.querySelector('dialog[open]')) {
      e.preventDefault(); if (location.hash && location.hash !== '#loja') location.hash = 'loja'; $('#search').focus();
    }
  });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; renderGrid(); });

  $('#openCart').addEventListener('click', () => openCart(true));
  $('#openCartBottom').addEventListener('click', () => openCart(true));
  $('#closeCart').addEventListener('click', () => openCart(false));
  $('#cartBackdrop').addEventListener('click', () => openCart(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') openCart(false); });
  $('#checkoutBtn').addEventListener('click', openCheckout);

  const f = $('#checkoutForm');
  f.addEventListener('submit', placeOrder);
  f.phone.addEventListener('input', () => { f.phone.value = maskPhone(f.phone.value); });
  f.querySelectorAll('[name=delivery]').forEach((r) => r.addEventListener('change', () => setDelivery(r.value)));
  // a opção de retirada só aparece se o banco estiver atualizado (supabase/setup.sql)
  if (configured) db.rpc('store_features').then((ft) => { $('#coDelivery').hidden = !ft?.retirada; }, () => {});
  f.cep.addEventListener('input', () => {
    f.cep.value = maskCep(f.cep.value);
    if (onlyDigits(f.cep.value).length === 8) lookupCep();
    else if (co.addr) { co.addr = null; co.cepDone = ''; showManual(false, false); }
  });
  f.cep.addEventListener('blur', lookupCep);
  for (const n of ['city', 'state']) f[n].addEventListener('input', renderSummary);
  f.addEventListener('input', (e) => e.target.classList.remove('invalid'));
  f.querySelectorAll('[data-more]').forEach((b) => b.addEventListener('click', () => {
    const box = f.querySelector(`[data-extra="${b.dataset.more}"]`);
    box.hidden = false; b.hidden = true; box.querySelector('input, textarea').focus();
  }));
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach(closeOnBackdrop);

  $('#suggestForm').addEventListener('submit', sendSuggestion);
  $('#lookupForm').addEventListener('submit', lookupOrder);

  window.addEventListener('hashchange', route);
  route();
  renderCart();
  setupScrollUX();
  setupInstall();
  // app aberto de novo depois de um tempo (ou a internet voltou): atualiza preços e estoque
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 5 * 60_000) loadProducts();
  });
  addEventListener('online', () => { offlineWarned = false; loadProducts(); });
  if (!loadCachedProducts()) skeletons();
  await loadProducts();
}
init();

// ---------- Instalar como app (ícone na tela inicial)
/** ícone "Compartilhar" do iPhone (quadrado com seta para cima) */
function SHARE_ICON() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ios-share'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'ícone Compartilhar');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M12 3v12M8 7l4-4 4 4M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H16');
  for (const [k, v] of [['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]) path.setAttribute(k, v);
  svg.append(path);
  return svg;
}
function setupInstall() {
  const APP_HIDE = 'app-banner-off';
  const link = $('#installLink');
  const canOffer = () => !install.standalone && (install.available || install.ios);
  const dismissed = () => { try { return Date.now() - Number(localStorage.getItem(APP_HIDE) || 0) < 30 * 86400_000; } catch { return false; } };
  let banner = null;
  const close = (remember) => {
    banner?.remove(); banner = null;
    if (remember) try { localStorage.setItem(APP_HIDE, String(Date.now())); } catch { /* modo privado */ }
  };
  const show = () => {
    if (banner || !canOffer() || window.parent !== window) return;
    const ios = !install.available && install.ios;
    banner = h('aside', { class: 'app-banner', 'aria-label': 'Instalar o app' },
      h('img', { src: 'img/app/loja-maskable-192.png', alt: '', width: 44, height: 44 }),
      h('div', {},
        h('strong', {}, 'Instale o app da loja'),
        h('small', {}, ios ? ['No Safari, toque em Compartilhar ', SHARE_ICON(), ' e depois em ', h('b', {}, '“Adicionar à Tela de Início”'), '.']
          : 'Abre mais rápido, direto da tela inicial.')),
      ios ? null : h('button', { type: 'button', class: 'btn primary sm', onclick: async () => {
        close(false);
        if (await install.prompt()) toast('App instalado! Procure o ícone na sua tela inicial.');
      } }, 'Instalar'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fechar', onclick: () => close(true) }, '✕'));
    document.body.append(banner);
  };
  const refresh = () => {
    if (link) link.hidden = !canOffer();
    if (!canOffer()) close(false);
    else if (!dismissed()) setTimeout(show, 4000);
  };
  link?.addEventListener('click', async (e) => {
    e.preventDefault();
    if (install.available) { if (await install.prompt()) toast('App instalado! Procure o ícone na sua tela inicial.'); }
    else show();
  });
  install.onChange(refresh);
  refresh();
}

// ---------- Rolagem: cabeçalho que encolhe/esconde, filtros fixos, voltar ao topo
function setupScrollUX() {
  const root = document.documentElement, top = $('.topbar'), filters = $('#filters'), toTop = $('#toTop');
  const small = matchMedia('(max-width: 47.99rem)');
  new ResizeObserver(([e]) => root.style.setProperty('--header-h', `${Math.round(e.borderBoxSize?.[0]?.blockSize ?? top.offsetHeight)}px`)).observe(top);
  let lastY = scrollY, ticking = false;
  const update = () => {
    ticking = false;
    const y = scrollY, dy = y - lastY;
    top.classList.toggle('scrolled', y > 8);
    const busy = $('#cart').classList.contains('open') || document.querySelector('dialog[open]') || document.activeElement === $('#search');
    if (small.matches && !busy && Math.abs(dy) > 6) root.classList.toggle('nav-hidden', dy > 0 && y > 220);
    if (y < 80) root.classList.remove('nav-hidden');
    if (filters && !filters.closest('[hidden]')) {
      const headerH = root.classList.contains('nav-hidden') ? 0 : top.offsetHeight;
      filters.classList.toggle('stuck', filters.getBoundingClientRect().top <= headerH + 1 && y > 200);
    }
    toTop.classList.toggle('show', y > 900);
    lastY = y;
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  toTop.addEventListener('click', () => { scrollTo({ top: 0, behavior: 'smooth' }); $('#conteudo').focus({ preventScroll: true }); });
  update();
}

// ---------- Lupa: amplia a imagem do produto ao passar o mouse (ou tocar e arrastar no celular)
function magnifier(media) {
  const img = media.querySelector('img');
  if (!img) return media;
  const touchOnly = matchMedia('(hover: none)').matches;
  const lens = h('div', { class: 'zoom-lens', 'aria-hidden': 'true' });
  const hint = h('span', { class: 'zoom-hint', 'aria-hidden': 'true' }, touchOnly ? '🔍 Toque e arraste para ampliar' : '🔍 Passe o mouse para ampliar · role para ajustar');
  media.classList.add('zoomable');
  media.append(lens, hint);
  let zoom = 2.6, last = null;

  // área real da imagem dentro do quadro (object-fit: contain + padding)
  const box = () => {
    const r = img.getBoundingClientRect(), cs = getComputedStyle(img);
    const pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight), pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom);
    const cw = r.width - pl - pr, ch = r.height - pt - pb;
    const nw = img.naturalWidth || cw, nh = img.naturalHeight || ch;
    const k = Math.min(cw / nw, ch / nh), w = nw * k, hh = nh * k;
    return { x: r.left + pl + (cw - w) / 2, y: r.top + pt + (ch - hh) / 2, w, h: hh };
  };
  const hide = () => { lens.classList.remove('on'); media.classList.remove('zooming'); last = null; };
  const show = (cx, cy, touch) => {
    if (!img.complete || !img.naturalWidth) return;
    const b = box();
    if (cx < b.x || cx > b.x + b.w || cy < b.y || cy > b.y + b.h) return hide();
    last = { cx, cy, touch };
    const size = lens.clientWidth, r = lens.offsetWidth / 2, gap = 8;
    // como antes: no toque a lupa fica sempre acima do dedo (e segue o mouse no computador);
    // só "encosta" na borda da tela para nunca sair dela
    const lift = touch ? lens.offsetHeight * 0.75 : 0;
    const lx = Math.min(Math.max(cx, r + gap), innerWidth - r - gap);
    const ly = Math.min(Math.max(cy - lift, r + gap), innerHeight - r - gap);
    lens.style.left = `${lx}px`;
    lens.style.top = `${ly}px`;
    lens.style.backgroundImage = `url(${JSON.stringify(img.currentSrc || img.src)})`;
    lens.style.backgroundSize = `${b.w * zoom}px ${b.h * zoom}px`;
    lens.style.backgroundPosition = `${-((cx - b.x) * zoom - size / 2)}px ${-((cy - b.y) * zoom - size / 2)}px`;
    lens.classList.add('on'); media.classList.add('zooming');
  };

  media.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || e.pointerType === 'pen' || e.buttons) show(e.clientX, e.clientY, e.pointerType === 'touch');
  });
  media.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') { media.setPointerCapture(e.pointerId); show(e.clientX, e.clientY, true); }
  });
  media.addEventListener('pointerleave', hide);
  media.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') hide(); });
  media.addEventListener('pointercancel', hide);
  // roda do mouse ajusta o nível de zoom (1,5× a 5×)
  media.addEventListener('wheel', (e) => {
    if (!last) return;
    e.preventDefault();
    zoom = Math.min(5, Math.max(1.5, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    show(last.cx, last.cy, last.touch);
  }, { passive: false });
  return media;
}

// ---------- Fotos reais da carta (visualizador)
function CAM_ICON() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'cam-ico');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M4 7h3l1.6-2.2A1.5 1.5 0 0 1 9.8 4h4.4a1.5 1.5 0 0 1 1.2.8L17 7h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z');
  const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', '12'); c.setAttribute('cy', '13'); c.setAttribute('r', '4');
  for (const el of [path, c]) { el.setAttribute('fill', 'none'); el.setAttribute('stroke', 'currentColor'); el.setAttribute('stroke-width', '2'); el.setAttribute('stroke-linejoin', 'round'); }
  svg.append(path, c);
  return svg;
}

function openPhotos(p, start = 0) {
  const list = (p.photos || []).filter((u) => typeof u === 'string' && u.startsWith('https://'));
  if (!list.length) return;
  const dlg = $('#photoDialog');
  let i = Math.min(start, list.length - 1);
  const img = h('img', { class: 'pv-img', alt: '', decoding: 'async' });
  const counter = h('span', { class: 'pv-counter' });
  const thumbs = list.map((u, k) => h('button', { type: 'button', class: 'pv-thumb', 'aria-label': `Foto ${k + 1}`, onclick: () => go(k) },
    h('img', { src: u, alt: '', loading: 'lazy', decoding: 'async' })));
  const go = (k) => {
    i = (k + list.length) % list.length;
    img.src = list[i]; img.alt = `${p.name} — foto real ${i + 1} de ${list.length}`;
    counter.textContent = `${i + 1} / ${list.length}`;
    thumbs.forEach((t, k2) => { t.classList.toggle('on', k2 === i); if (k2 === i) t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    // pré-carrega a próxima
    if (list.length > 1) { const n = new Image(); n.src = list[(i + 1) % list.length]; }
  };
  const many = list.length > 1;
  const stage = h('div', { class: 'pv-stage' }, img,
    many ? h('button', { type: 'button', class: 'pv-nav prev', 'aria-label': 'Foto anterior', onclick: () => go(i - 1) }, '‹') : null,
    many ? h('button', { type: 'button', class: 'pv-nav next', 'aria-label': 'Próxima foto', onclick: () => go(i + 1) }, '›') : null,
    many ? counter : null);
  magnifier(stage);
  // arrastar para o lado no celular troca de foto (toque rápido; segurar abre a lupa)
  let sx = null, st = 0;
  stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; st = Date.now(); }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (sx == null || !many) return;
    const dx = e.changedTouches[0].clientX - sx;
    if (Math.abs(dx) > 60 && Date.now() - st < 350) go(dx < 0 ? i + 1 : i - 1);
    sx = null;
  });

  const lang = langBadge(p.language), out = p.stock <= 0;
  dlg.replaceChildren(
    h('div', { class: 'dialog-head' },
      h('h2', {}, p.name, p.card_number ? h('span', { class: 'num' }, ` (${p.card_number})`) : null),
      h('button', { type: 'button', class: 'icon-btn', onclick: () => dlg.close(), 'aria-label': 'Fechar' }, '✕')),
    h('div', { class: 'pv-info' },
      offPct(p) ? h('s', { class: 'old-price' }, brl(p.compare_at_cents)) : null,
      h('strong', { class: `price ${offPct(p) ? 'sale' : ''}` }, brl(p.price_cents)),
      h('span', { class: 'units' }, out ? 'Esgotado' : `${p.stock} un.`),
      h('button', { type: 'button', class: 'btn primary sm', disabled: out, onclick: () => { addToCart(p); dlg.close(); $('#productDialog').close(); } }, '🛒 Comprar')),
    h('div', { class: 'pv-tags' },
      p.condition ? h('span', { class: 'pv-tag' }, h('i', { class: 'dot' }), condLabel(p.condition)) : null,
      lang ? h('span', { class: 'pv-tag' }, h('small', {}, lang[0]), ` ${p.language}`) : null,
      p.rarity ? h('span', { class: 'pv-tag' }, p.rarity) : null),
    stage,
    many ? h('div', { class: 'pv-thumbs' }, thumbs) : null,
    h('p', { class: 'pv-note' }, '📷 Fotos reais desta unidade. A lupa amplia os detalhes da condição.'));
  const onKey = (e) => { if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); };
  dlg.addEventListener('keydown', onKey);
  dlg.addEventListener('close', () => dlg.removeEventListener('keydown', onKey), { once: true });
  go(i);
  dlg.showModal();
}
