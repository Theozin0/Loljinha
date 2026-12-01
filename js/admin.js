import { h, brl, toast, parseBRL, centsToInput, STATUS_LABEL, formatDate, productDetail, productImage, db, auth, configured, orderMessage, waLink, waPhone, uploadImage, deleteImage, install } from './common.js?v=20261201-1507';
import { DEFAULTS, PRESETS, FONTS, normalize, applyTheme, loadTheme, saveTheme } from './theme.js?v=20261201-1507';

const $ = (s) => document.querySelector(s);
const state = { orderStatus: 'pendente', products: [], productType: '', productSearch: '', editing: null };

// ---------- Sessão
async function boot() {
  if (!configured) { showLogin(); return toast('Edite o arquivo js/config.js com os dados do Supabase.', 'warn'); }
  if (!auth.loggedIn) return showLogin();
  try { await db.rpc('admin_stats'); start(); }
  catch (e) {
    // só desloga se o login realmente não vale mais; queda de internet não tira você do painel
    if (e.status === 0 || e.status >= 500) {
      showLogin(); toast(`${e.message} Recarregue a página quando a conexão voltar.`, 'err');
      return;
    }
    await auth.logout(); showLogin();
  }
}
function showLogin() { $('#panel').hidden = true; $('#login').hidden = false; $('#loginForm').email.focus(); }
function start() {
  $('#whoami').textContent = auth.email || '';
  $('#login').hidden = true; $('#panel').hidden = false;
  loadOrders(); loadStats();
}
async function handle(fn) {
  try { return await fn(); }
  catch (e) { if (e.status === 401) { toast('Sessão expirada. Entre novamente.', 'warn'); showLogin(); } else toast(e.message, 'err'); }
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button'); btn.disabled = true;
  try {
    const d = Object.fromEntries(new FormData(e.target));
    await auth.login(d.email.trim(), d.password);
    try { await db.rpc('admin_stats'); }
    catch (err) {
      await auth.logout();
      throw (err.status === 0 || err.status >= 500) ? err : new Error('Este usuário não é administrador da loja.');
    }
    e.target.reset();
    start();
  } catch (err) { toast(err.message, 'err'); } finally { btn.disabled = false; }
});
$('#logout').addEventListener('click', () => handle(async () => { await auth.logout(); showLogin(); }));

// ---------- Instalar o painel como app (ícone "Painel TCG" na tela inicial)
const installBtn = $('#installApp');
const syncInstall = () => { installBtn.hidden = install.standalone || !(install.available || install.ios); };
install.onChange(syncInstall); syncInstall();
installBtn.addEventListener('click', async () => {
  if (install.available) { if (await install.prompt()) toast('Painel instalado! Procure o ícone “Painel TCG” na tela inicial.'); }
  else toast('No Safari: toque em Compartilhar (o quadrado com a seta ↑) e depois em “Adicionar à Tela de Início”.', 'warn');
});

// ---------- Abas
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('main > .view').forEach((v) => { v.hidden = v.id !== `tab-${b.dataset.tab}`; });
  ({ pedidos: loadOrders, produtos: loadProducts, sugestoes: loadSuggestions, aparencia: loadAppearance })[b.dataset.tab]();
  loadStats();
}));

async function loadStats() {
  await handle(async () => {
    const s = await db.rpc('admin_stats');
    const set = (id, n) => { const b = $(id); b.hidden = !n; b.textContent = n; };
    set('#badgePending', s.pending); set('#badgeSugg', s.newSuggestions); set('#badgeStock', s.lowStock);
    document.title = s.pending ? `(${s.pending}) Painel do administrador` : 'Painel do administrador';
  });
}
setInterval(() => { if (!$('#panel').hidden) { loadStats(); if (!$('#tab-pedidos').hidden && state.orderStatus === 'pendente' && !document.activeElement?.closest('.order')) loadOrders(); } }, 60_000);

// ---------- Pedidos
document.querySelectorAll('#orderFilter [data-status]').forEach((b) => b.addEventListener('click', () => {
  state.orderStatus = b.dataset.status;
  document.querySelectorAll('#orderFilter .chip').forEach((x) => x.classList.toggle('active', x === b));
  loadOrders();
}));
$('#refreshOrders').addEventListener('click', () => { loadOrders(); loadStats(); });

async function loadOrders() {
  await handle(async () => {
    const list = (await db.select('orders', `select=*&order=created_at.desc&limit=500${state.orderStatus ? `&status=eq.${state.orderStatus}` : ''}`)).map(withTotals);
    $('#orders').replaceChildren(...(list.length ? list.map(orderCard) : [h('p', { class: 'empty' }, 'Nenhum pedido aqui.')]));
  });
}

function withTotals(o) {
  const shipping = o.free_shipping ? 0 : o.shipping_cents;
  return { ...o, shipping_cents: shipping, total_cents: shipping == null ? null : o.subtotal_cents + shipping };
}
function customerMessage(o) {
  const ship = o.delivery === 'retirada' ? 'sem frete (retirada em mãos)' : o.free_shipping ? 'GRÁTIS' : brl(o.shipping_cents);
  const head = {
    confirmado: `Olá, ${o.customer_name.split(' ')[0]}! Seu pedido *${o.code}* foi confirmado ✅`,
    recusado: `Olá, ${o.customer_name.split(' ')[0]}! Infelizmente não conseguimos atender o pedido *${o.code}*.`,
    enviado: `Olá, ${o.customer_name.split(' ')[0]}! Seu pedido *${o.code}* foi enviado 📦`,
  }[o.status] || `Olá, ${o.customer_name.split(' ')[0]}! Sobre o seu pedido *${o.code}*:`;
  const lines = [head, '', ...o.items.map((i) => `• ${i.qty}x ${i.name} — ${brl(i.qty * i.price_cents)}`), '',
    `Subtotal: ${brl(o.subtotal_cents)}`];
  if (o.shipping_cents != null || o.free_shipping) lines.push(`Frete: ${ship}`, `*Total: ${brl(o.total_cents)}*`);
  if (o.admin_note) lines.push('', o.admin_note);
  return lines.join('\n');
}

function orderCard(o) {
  const editable = ['pendente', 'confirmado'].includes(o.status);
  const shipInput = h('input', { class: 'money', inputmode: 'decimal', placeholder: '0,00', value: centsToInput(o.shipping_cents), disabled: !editable || o.free_shipping });
  const noteInput = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Mensagem para o cliente (aparece na consulta do pedido)', disabled: !editable }, o.admin_note || '');
  const totalEl = h('strong', {}, '');
  const updateTotal = () => {
    const s = o.free_shipping ? 0 : parseBRL(shipInput.value);
    totalEl.textContent = s == null ? '—' : brl(o.subtotal_cents + s);
  };
  shipInput.addEventListener('input', updateTotal); updateTotal();

  const save = async () => {
    const raw = shipInput.value.trim();
    const shipping_cents = o.free_shipping ? 0 : raw === '' ? null : parseBRL(raw);
    if (raw && shipping_cents == null) throw new Error('Valor de frete inválido (use, por exemplo, 25,90)');
    if (shipping_cents > 10_000_000) throw new Error('Frete acima do máximo (R$ 100.000,00)');
    await db.rpc('admin_update_order', { p_id: o.id, p_shipping_cents: shipping_cents, p_note: noteInput.value });
  };
  const setStatus = (status, confirmText) => handle(async () => {
    if (confirmText && !confirm(confirmText)) return;
    if (editable) await save();
    await db.rpc('admin_set_order_status', { p_id: o.id, p_status: status });
    const updated = withTotals((await db.select('orders', `select=*&id=eq.${o.id}`))[0] || o);
    toast(`Pedido ${o.code}: ${STATUS_LABEL[status]}`);
    if (['confirmado', 'recusado', 'enviado'].includes(status) && confirm('Abrir WhatsApp para avisar o cliente?')) {
      window.open(waLink(updated.phone, customerMessage(updated)), '_blank', 'noopener');
    }
    loadOrders(); loadStats();
  });

  const actions = {
    pendente: [
      h('button', { class: 'btn ghost sm', onclick: () => handle(async () => { await save(); toast('Frete/observação salvos'); }) }, 'Salvar'),
      h('button', { class: 'btn danger sm', onclick: () => setStatus('recusado', `Recusar o pedido ${o.code}? Os itens voltam para o estoque.`) }, 'Recusar'),
      h('button', { class: 'btn success sm', onclick: () => setStatus('confirmado') }, 'Confirmar pedido'),
    ],
    confirmado: [
      h('button', { class: 'btn ghost sm', onclick: () => handle(async () => { await save(); toast('Salvo'); }) }, 'Salvar'),
      h('button', { class: 'btn danger sm', onclick: () => setStatus('cancelado', `Cancelar o pedido ${o.code}? Os itens voltam para o estoque.`) }, 'Cancelar'),
      h('button', { class: 'btn primary sm', onclick: () => setStatus('enviado') }, 'Marcar como enviado'),
    ],
    enviado: [h('button', { class: 'btn success sm', onclick: () => setStatus('concluido') }, 'Marcar como concluído')],
  }[o.status] || [];

  return h('article', { class: `order card s-border-${o.status}` },
    h('div', { class: 'order-top' },
      h('div', {}, h('strong', { class: 'code sm' }, o.code), h('span', { class: 'muted small' }, ` · ${formatDate(o.created_at)}`)),
      h('span', { class: `status s-${o.status}` }, STATUS_LABEL[o.status])),
    h('div', { class: 'order-grid' },
      h('div', { class: 'order-customer' },
        h('h4', {}, o.customer_name),
        h('p', {}, h('a', { href: waLink(o.phone), target: '_blank', rel: 'noopener' }, `📱 ${o.phone}`), o.email ? ` · ${o.email}` : ''),
        ...(o.delivery === 'retirada'
          ? [h('p', { class: 'pickup-tag' }, '🤝 Retirar em mãos — combinar local e horário pelo WhatsApp')]
          : [h('p', {}, `${o.street}, ${o.number}${o.complement ? ` - ${o.complement}` : ''}`),
             h('p', {}, `${o.district} — ${o.city}/${o.state} — CEP ${o.cep.replace(/(\d{5})(\d{3})/, '$1-$2')}`)]),
        o.notes ? h('p', { class: 'notice small' }, `Obs. do cliente: ${o.notes}`) : null),
      h('div', { class: 'order-items-box' },
        h('ul', { class: 'order-items' }, o.items.map((i) => h('li', {},
          h('span', {}, h('b', {}, `${i.qty}× `), i.name, i.detail ? h('small', { class: 'muted' }, ` — ${i.detail}`) : ''),
          h('span', {}, brl(i.qty * i.price_cents))))),
        h('div', { class: 'sum' }, h('span', {}, 'Subtotal'), h('span', {}, brl(o.subtotal_cents))),
        h('div', { class: 'sum ship-row' }, h('span', {}, 'Frete'),
          o.delivery === 'retirada' ? h('span', { class: 'free-badge' }, 'Retirada em mãos') : o.free_shipping ? h('span', { class: 'free-badge' }, 'GRÁTIS · Jundiaí/Várzea') : h('label', { class: 'inline-money' }, 'R$ ', shipInput)),
        h('div', { class: 'sum big' }, h('span', {}, 'Total'), totalEl))),
    editable ? noteInput : (o.admin_note ? h('p', { class: 'notice small' }, o.admin_note) : null),
    h('div', { class: 'order-actions' },
      h('button', { class: 'link', onclick: () => navigator.clipboard.writeText(orderMessage(o, o)).then(() => toast('Pedido copiado')) }, 'Copiar pedido'),
      h('a', { class: 'link', href: waLink(o.phone, customerMessage(o)), target: '_blank', rel: 'noopener' }, 'Falar com o cliente'),
      h('span', { class: 'spacer' }), ...actions));
}

// ---------- Produtos
document.querySelectorAll('#productFilter [data-type]').forEach((b) => b.addEventListener('click', () => {
  state.productType = b.dataset.type;
  document.querySelectorAll('#productFilter .chip').forEach((x) => x.classList.toggle('active', x === b));
  renderProducts();
}));
$('#productSearch').addEventListener('input', (e) => { state.productSearch = e.target.value.toLowerCase(); renderProducts(); });
$('#newProduct').addEventListener('click', () => openProductForm(null));

async function loadProducts() {
  await handle(async () => {
    state.products = await db.select('products', 'select=*&order=created_at.desc');
    // colunas "photos" e "compare_at_cents": só existem com o banco atualizado (supabase/setup.sql)
    state.hasPhotos = state.products.length ? 'photos' in state.products[0]
      : await db.select('products', 'select=photos&limit=1').then(() => true, () => false);
    state.hasDiscount = state.products.length ? 'compare_at_cents' in state.products[0]
      : await db.select('products', 'select=compare_at_cents&limit=1').then(() => true, () => false);
    renderProducts();
  });
}
function renderProducts() {
  const q = state.productSearch;
  const list = state.products.filter((p) =>
    (!state.productType || (state.productType === 'baixo' ? p.stock <= 1 : p.type === state.productType)) &&
    (!q || `${p.name} ${p.set_name} ${p.card_number}`.toLowerCase().includes(q)));
  $('#productRows').replaceChildren(...(list.length ? list.map(productRow)
    : [h('tr', {}, h('td', { colspan: 7, class: 'empty' }, state.products.length ? 'Nenhum produto com esse filtro.' : 'Nenhum produto ainda. Clique em “+ Novo produto”.'))]));
}
function productRow(p) {
  const stockEl = h('span', { class: `stock-val ${p.stock <= 1 ? 'low' : ''}` }, p.stock);
  const adjust = (delta) => handle(async () => {
    const stock = await db.rpc('admin_adjust_stock', { p_id: p.id, p_delta: delta });
    p.stock = stock; stockEl.textContent = stock; stockEl.classList.toggle('low', stock <= 1); loadStats();
  });
  const toggle = h('input', { type: 'checkbox', checked: !!p.active, 'aria-label': 'Visível na loja', onchange: (e) => handle(async () => {
    const want = e.target.checked;
    e.target.checked = !want;   // só muda de verdade depois que o banco confirmar
    const u = await db.update('products', `id=eq.${p.id}`, { active: want });
    if (!u) throw new Error('Não foi possível alterar (sem permissão ou produto excluído).');
    Object.assign(p, u); e.target.checked = !!u.active;
    e.target.closest('tr')?.classList.toggle('inactive', !u.active);
    toast(u.active ? 'Produto visível na loja' : 'Produto oculto da loja');
  }) });
  return h('tr', { class: p.active ? '' : 'inactive' },
    h('td', {}, productImage(p, 'table-thumb')),
    h('td', {}, h('strong', {}, p.name, p.featured ? ' ★' : '', p.photos?.length ? h('span', { class: 'muted', title: `${p.photos.length} foto(s) real(is)` }, ` 📷${p.photos.length}`) : null), h('br'), h('small', { class: 'muted' }, productDetail(p))),
    h('td', {}, h('span', { class: `tag inline ${p.type}` }, p.type === 'lacrado' ? 'Lacrado' : 'Avulsa')),
    h('td', {}, p.compare_at_cents > p.price_cents
      ? [h('s', { class: 'muted small' }, brl(p.compare_at_cents)), h('br'), h('b', {}, brl(p.price_cents)), ' ', h('span', { class: 'off-chip' }, `-${Math.round(pctOf(p.price_cents, p.compare_at_cents))}%`)]
      : brl(p.price_cents)),
    h('td', {}, h('div', { class: 'qty sm' }, h('button', { onclick: () => adjust(-1), 'aria-label': 'Diminuir estoque' }, '−'), stockEl, h('button', { onclick: () => adjust(1), 'aria-label': 'Aumentar estoque' }, '+'))),
    h('td', {}, h('label', { class: 'switch' }, toggle, h('span', {}))),
    h('td', {}, h('div', { class: 'row-actions' },
      h('button', { class: 'link', onclick: () => openProductForm(p) }, 'Editar'),
      h('button', { class: 'link danger', onclick: () => handle(async () => {
        if (!confirm(`Excluir "${p.name}" definitivamente? (Para só esconder, desmarque "Visível")`)) return;
        const gone = await db.remove('products', `id=eq.${p.id}`);
        if (!gone.length) throw new Error('O produto não foi excluído (sem permissão ou já tinha sido removido).');
        for (const url of [p.image, ...(p.photos || [])]) await deleteUnused(url, p.id);
        toast('Produto excluído'); loadProducts(); loadStats();
      }) }, 'Excluir'))));
}

const form = $('#productForm');
function syncTypeFields() {
  const lacrado = form.type.value === 'lacrado';
  form.querySelectorAll('[data-only="avulsa"]').forEach((el) => { el.hidden = lacrado; });
}
function preview(url) {
  $('#imagePreview').replaceChildren(url ? h('img', { src: url, alt: 'Pré-visualização' }) : h('span', { class: 'muted small' }, 'Sem imagem'));
}
// Imagens enviadas com o formulário aberto. Se ele for fechado sem salvar (ou a imagem
// for trocada/removida antes de salvar), elas são apagadas do Storage para não acumular lixo.
const pendingUploads = new Set();
async function uploadForForm(file, opts) {
  const url = await uploadImage(file, opts);
  if (!$('#productDialog').open) { await deleteImage(url); throw new Error('Formulário fechado antes do envio terminar.'); }
  pendingUploads.add(url);
  return url;
}
$('#productDialog').addEventListener('close', () => {
  for (const url of pendingUploads) deleteImage(url);
  pendingUploads.clear();
});
/** Apaga a imagem do Storage só se nenhum outro produto (nem a aparência do site) usa o mesmo link. */
async function deleteUnused(url, exceptId) {
  if (!url) return;
  const used = state.products.some((q) => q.id !== exceptId && (q.image === url || (q.photos || []).includes(url)))
    || theme.saved?.logo === url || theme.saved?.heroImage === url;
  if (!used) await deleteImage(url);
}

// ---------- Fotos reais (condição)
let photos = [];
const MAX_PHOTOS = 8;
function renderPhotos() {
  const ok = state.hasPhotos !== false;
  $('#photosNeedSql').hidden = ok;
  $('#photosAddBtn').hidden = !ok || photos.length >= MAX_PHOTOS;
  $('#photosGrid').replaceChildren(...photos.map((url, i) => h('div', { class: 'photo-thumb' },
    h('img', { src: url, alt: `Foto ${i + 1}`, loading: 'lazy' }),
    i === 0 ? h('span', { class: 'photo-first' }, 'capa') : null,
    h('div', { class: 'photo-actions' },
      i > 0 ? h('button', { type: 'button', title: 'Mover para a esquerda', 'aria-label': 'Mover para a esquerda', onclick: () => { [photos[i - 1], photos[i]] = [photos[i], photos[i - 1]]; renderPhotos(); } }, '‹') : null,
      h('button', { type: 'button', class: 'del', title: 'Remover foto', 'aria-label': 'Remover foto', onclick: () => { photos.splice(i, 1); renderPhotos(); } }, '✕')))));
}
$('#photosFile').addEventListener('change', (e) => {
  const files = [...e.target.files].slice(0, MAX_PHOTOS - photos.length);
  e.target.value = '';
  if (!files.length) return;
  handle(async () => {
    $('#saveProduct').disabled = true;
    const btn = $('#photosAddBtn').firstChild;
    try {
      for (const [i, f] of files.entries()) {
        btn.textContent = `Enviando ${i + 1}/${files.length}…`;
        photos.push(await uploadForForm(f, { maxSide: 2000 }));
        renderPhotos();
      }
      toast(files.length > 1 ? `${files.length} fotos enviadas` : 'Foto enviada');
    } finally { btn.textContent = '+ Adicionar fotos'; $('#saveProduct').disabled = false; }
  });
});

// ---------- Promoção (desconto)
const pctOf = (price, original) => (original > price && price >= 0 ? Math.round((1 - price / original) * 1000) / 10 : 0);
const fmtPct = (n) => String(n).replace('.', ',');
function promoUI() {
  const on = $('#promoOn').checked, ok = state.hasDiscount !== false;
  $('#promoOn').disabled = !ok; $('#promoNeedSql').hidden = ok;
  $('#promoGrid').hidden = !on || !ok; $('#promoHint').hidden = !on || !ok;
  const price = parseBRL(form.price.value), orig = parseBRL($('#promoOriginal').value);
  const box = $('#promoPreview');
  if (!on) return box.replaceChildren();
  if (price == null || orig == null) return box.replaceChildren(h('span', { class: 'muted' }, 'Informe o preço original e o desconto.'));
  if (orig <= price) return box.replaceChildren(h('span', { class: 'promo-err' }, 'O preço original precisa ser maior que o preço de venda.'));
  box.replaceChildren('Na loja: ', h('s', {}, brl(orig)), ' por ', h('b', {}, brl(price)), ' ', h('span', { class: 'off-chip' }, `-${Math.round(pctOf(price, orig))}%`));
}
function promoFromPct() {
  const orig = parseBRL($('#promoOriginal').value), pct = Number(String($('#promoPct').value).replace(',', '.'));
  if (orig != null && pct > 0 && pct < 100) form.price.value = centsToInput(Math.round(orig * (1 - pct / 100)));
  promoUI();
}
function promoFromPrice() {
  const orig = parseBRL($('#promoOriginal').value), price = parseBRL(form.price.value);
  if ($('#promoOn').checked && orig != null && price != null) $('#promoPct').value = orig > price ? fmtPct(pctOf(price, orig)) : '';
  promoUI();
}
$('#promoOn').addEventListener('change', () => {
  if ($('#promoOn').checked && !$('#promoOriginal').value) {
    // começa com o preço atual como "original" e 10% de desconto
    $('#promoOriginal').value = form.price.value; $('#promoPct').value = '10'; promoFromPct();
  }
  promoUI();
});
$('#promoPct').addEventListener('input', promoFromPct);
$('#promoOriginal').addEventListener('input', promoFromPct);
form.price.addEventListener('input', promoFromPrice);

function openProductForm(p) {
  state.editing = p;
  form.reset();
  $('#promoOn').checked = !!p?.compare_at_cents;
  $('#promoOriginal').value = p?.compare_at_cents ? centsToInput(p.compare_at_cents) : '';
  $('#promoPct').value = p?.compare_at_cents ? fmtPct(pctOf(p.price_cents, p.compare_at_cents)) : '';
  photos = Array.isArray(p?.photos) ? [...p.photos] : [];
  renderPhotos();
  $('#productFormTitle').textContent = p ? 'Editar produto' : 'Novo produto';
  if (p) {
    for (const k of ['type', 'name', 'set_name', 'card_number', 'rarity', 'condition', 'language', 'description', 'image', 'stock']) form[k].value = p[k] ?? '';
    form.price.value = centsToInput(p.price_cents);
    form.active.checked = !!p.active; form.featured.checked = !!p.featured;
  }
  syncTypeFields(); preview(form.image.value); promoUI();
  $('#productDialog').showModal();
  form.name.focus();
}
form.type.addEventListener('change', syncTypeFields);
form.image.addEventListener('input', () => preview(form.image.value.startsWith('https://') ? form.image.value : ''));
$('#imageFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  handle(async () => {
    $('#saveProduct').disabled = true;
    try {
      const url = await uploadForForm(file);
      form.image.value = url; preview(url); toast('Imagem enviada');
    } finally { $('#saveProduct').disabled = false; e.target.value = ''; }
  });
});
let saving = false;   // impede cadastrar o mesmo produto duas vezes (duplo clique)
form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (saving) return;
  const MAX_PRICE = 100_000_000;   // R$ 1.000.000,00 (mesmo limite do banco)
  const price_cents = parseBRL(form.price.value);
  if (price_cents == null) return toast('Preço inválido (use, por exemplo, 49,90)', 'err');
  if (price_cents > MAX_PRICE) return toast('Preço máximo: R$ 1.000.000,00', 'err');
  const stock = Number(form.stock.value);
  if (!Number.isInteger(stock) || stock < 0 || stock > 100000) return toast('Estoque: número inteiro de 0 a 100.000', 'err');
  const name = form.name.value.trim();
  if (!name) return toast('Informe o nome do produto', 'err');
  const image = form.image.value.trim();
  if (image && (!/^https:\/\/[^\s"'<>]+$/.test(image) || image.length > 400)) return toast('Link da imagem: precisa começar com https:// e não ter espaços', 'err');
  const lacrado = form.type.value === 'lacrado';
  const body = {
    type: form.type.value, name, set_name: form.set_name.value.trim(),
    card_number: lacrado ? '' : form.card_number.value.trim(), rarity: lacrado ? '' : form.rarity.value.trim(),
    condition: lacrado ? '' : form.condition.value, language: form.language.value,
    description: form.description.value.trim(), image,
    price_cents, stock, active: form.active.checked, featured: form.featured.checked,
  };
  if (state.hasPhotos !== false) body.photos = [...photos];
  if (state.hasDiscount !== false) {
    const orig = $('#promoOn').checked ? parseBRL($('#promoOriginal').value) : null;
    if ($('#promoOn').checked && (orig == null || orig <= price_cents)) return toast('Promoção: o preço original precisa ser maior que o preço de venda', 'err');
    if (orig > MAX_PRICE) return toast('Promoção: preço original máximo de R$ 1.000.000,00', 'err');
    body.compare_at_cents = orig;
  }
  saving = true; $('#saveProduct').disabled = true;
  handle(async () => {
    const p = state.editing;
    if (p) {
      const saved = await db.update('products', `id=eq.${p.id}`, body);
      if (!saved) throw new Error('O produto não foi salvo (sem permissão ou ele foi excluído). Recarregue a lista.');
    } else await db.insert('products', body);
    // salvo: imagens novas que ficaram no produto deixam de ser "pendentes";
    // as que foram trocadas/removidas (novas ou antigas) são apagadas
    const keep = new Set([body.image, ...(body.photos || [])]);
    const old = p ? [p.image, ...(p.photos || [])] : [];
    const discard = [...pendingUploads, ...old].filter((url) => url && !keep.has(url));
    pendingUploads.clear();
    $('#productDialog').close();
    toast(p ? 'Produto atualizado' : 'Produto cadastrado');
    for (const url of discard) await deleteUnused(url, p?.id);
    loadProducts(); loadStats();
  }).finally(() => { saving = false; $('#saveProduct').disabled = false; });
});
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

// ---------- Sugestões
const SUGG = { nova: 'Nova', vista: 'Vista', atendida: 'Atendida', arquivada: 'Arquivada' };
async function loadSuggestions() {
  await handle(async () => {
    const list = await db.select('suggestions', 'select=*&order=created_at.desc');
    $('#suggestions').replaceChildren(...(list.length ? list.map((s) => {
      const sel = h('select', { 'aria-label': 'Status', onchange: (e) => handle(async () => {
        await db.update('suggestions', `id=eq.${s.id}`, { status: e.target.value }); toast('Status atualizado'); loadStats();
        card.className = `card suggestion sg-${e.target.value}`;
      }) }, Object.entries(SUGG).map(([v, l]) => h('option', { value: v, selected: v === s.status }, l)));
      const card = h('article', { class: `card suggestion sg-${s.status}` },
        h('div', { class: 'order-top' }, h('strong', {}, s.product), sel),
        s.details ? h('p', {}, s.details) : null,
        h('p', { class: 'muted small' }, `${s.name}${s.contact ? ` · ${s.contact}` : ''} · ${formatDate(s.created_at)}`),
        h('div', { class: 'order-actions' },
          /\d{10,}/.test(s.contact.replace(/\D/g, '')) && !s.contact.includes('@') ? h('a', { class: 'link', href: waLink(s.contact), target: '_blank', rel: 'noopener' }, 'WhatsApp') : null,
          h('span', { class: 'spacer' }),
          h('button', { class: 'link danger', onclick: () => handle(async () => {
            if (!confirm('Excluir esta sugestão?')) return;
            await db.remove('suggestions', `id=eq.${s.id}`); card.remove(); loadStats();
          }) }, 'Excluir')));
      return card;
    }) : [h('p', { class: 'empty' }, 'Nenhuma sugestão recebida ainda.')]));
  });
}

// ---------- Aparência
const COLOR_LABELS = {
  primary: 'Principal (cabeçalho)', secondary: 'Secundária (degradê)', accent: 'Destaque (faixa, carrinho)',
  button: 'Botões', bg: 'Fundo da página', card: 'Cartões', text: 'Texto',
};
const theme = { saved: null, draft: null };
const tf = $('#themeForm');
const clone = (o) => JSON.parse(JSON.stringify(o));
const HEXRE = /^#[0-9a-f]{6}$/i;

// monta as partes fixas do formulário
$('#presets').replaceChildren(...Object.entries(PRESETS).map(([name, colors]) =>
  h('button', { type: 'button', class: 'preset', title: `Aplicar tema ${name}`, onclick: () => { theme.draft.colors = { ...colors }; fillTheme(); changed(); } },
    h('span', { class: 'swatches' }, ['primary', 'secondary', 'accent', 'button', 'bg'].map((k) => {
      const i = h('i'); i.style.background = colors[k]; return i;
    })),
    name)));
$('#colorFields').replaceChildren(...Object.entries(COLOR_LABELS).map(([k, label]) => {
  const picker = h('input', { type: 'color', 'aria-label': label });
  const hex = h('input', { type: 'text', maxlength: 7, spellcheck: false, 'aria-label': `${label} (código)` });
  picker.addEventListener('input', () => { hex.value = picker.value; theme.draft.colors[k] = picker.value; changed(); });
  hex.addEventListener('input', () => {
    const v = hex.value.trim().startsWith('#') ? hex.value.trim() : `#${hex.value.trim()}`;
    if (HEXRE.test(v)) { picker.value = v.toLowerCase(); theme.draft.colors[k] = v.toLowerCase(); changed(); }
  });
  picker.id = `color-${k}`; hex.id = `hex-${k}`;
  return h('label', { class: 'color-field' }, picker, h('span', {}, label), hex);
}));
$('#fontSelect').replaceChildren(...Object.entries(FONTS).map(([k, f]) => {
  const o = h('option', { value: k }, f.label); o.style.fontFamily = f.stack; return o;
}));

function imgPreview(box, url, empty) {
  box.replaceChildren(url ? h('img', { src: url, alt: '' }) : h('span', { class: 'small muted' }, empty));
}
function fillTheme() {
  const d = theme.draft;
  tf.storeName.value = d.storeName; tf.showName.checked = d.showName;
  for (const k of Object.keys(COLOR_LABELS)) { $(`#color-${k}`).value = d.colors[k]; $(`#hex-${k}`).value = d.colors[k]; }
  tf.font.value = d.font; tf.radius.value = d.radius; $('#radiusVal').textContent = `${d.radius}px`;
  for (const k of Object.keys(DEFAULTS.texts)) tf[`t_${k}`].value = d.texts[k];
  for (const k of Object.keys(DEFAULTS.contact)) tf[`c_${k}`].value = d.contact[k];
  imgPreview($('#logoPreview'), d.logo || 'img/logo.webp', 'logo padrão');
  imgPreview($('#heroPreview'), d.heroImage, 'cartas');
  $('#logoRemove').hidden = !d.logo; $('#heroRemove').hidden = !d.heroImage;
}
function readTheme() {
  const d = theme.draft;
  d.storeName = tf.storeName.value; d.showName = tf.showName.checked;
  d.font = tf.font.value; d.radius = Number(tf.radius.value); $('#radiusVal').textContent = `${d.radius}px`;
  for (const k of Object.keys(DEFAULTS.texts)) d.texts[k] = tf[`t_${k}`].value;
  d.contact = {};
  for (const k of Object.keys(DEFAULTS.contact)) d.contact[k] = tf[`c_${k}`].value;
}
const isDirty = () => JSON.stringify(normalize(theme.draft)) !== JSON.stringify(theme.saved);
function changed() {
  sendPreview();
  const btn = $('#themeSave');
  btn.replaceChildren(...(isDirty() ? [h('span', { class: 'dirty-dot' }), 'Salvar aparência'] : ['Salvo ✓']));
  btn.disabled = !isDirty();
}
function sendPreview() {
  const f = $('#previewFrame');
  if (theme.draft && f.contentWindow) f.contentWindow.postMessage({ type: 'theme-preview', settings: theme.draft }, location.origin);
}
window.addEventListener('message', (e) => { if (e.origin === location.origin && e.data?.type === 'preview-ready') sendPreview(); });
tf.addEventListener('input', (e) => { if (e.target.type === 'color' || e.target.closest('.color-field') || e.target.type === 'file') return; readTheme(); changed(); });

async function loadAppearance() {
  $('#appearanceError').replaceChildren();
  try {
    const rows = await db.select('site_settings', 'select=data&id=eq.1');
    if (!rows?.length) throw new Error('missing');
    theme.saved = normalize(rows[0].data);
  } catch (e) {
    if (e.status === 401) { showLogin(); return; }
    $('#appearance').hidden = true;
    $('#appearanceError').replaceChildren(h('div', { class: 'card notice' },
      h('strong', {}, 'Falta um passo no Supabase. '),
      'Abra Supabase → SQL Editor, escolha o papel "postgres", cole TODO o conteúdo do arquivo supabase/setup.sql (está no seu repositório) e clique em Run. Depois volte nesta aba.'));
    return;
  }
  $('#appearance').hidden = false;
  if (!theme.draft || !isDirty()) theme.draft = clone(theme.saved);
  fillTheme(); changed();
  const f = $('#previewFrame');
  if (!f.src) f.src = './?previa=1';
}

async function uploadTo(field, input) {
  const file = input.files[0];
  if (!file) return;
  await handle(async () => {
    try { theme.draft[field] = await uploadImage(file, { maxSide: field === 'logo' ? 600 : 1600 }); fillTheme(); changed(); toast('Imagem enviada — clique em Salvar para publicar'); }
    finally { input.value = ''; }
  });
}
$('#logoFile').addEventListener('change', (e) => uploadTo('logo', e.target));
$('#heroFile').addEventListener('change', (e) => uploadTo('heroImage', e.target));
$('#logoRemove').addEventListener('click', () => { theme.draft.logo = ''; fillTheme(); changed(); });
$('#heroRemove').addEventListener('click', () => { theme.draft.heroImage = ''; fillTheme(); changed(); });
$('#themeDiscard').addEventListener('click', () => { theme.draft = clone(theme.saved); fillTheme(); changed(); });
$('#themeReset').addEventListener('click', () => {
  if (!confirm('Voltar cores, fontes, textos e imagens para o padrão? (só vale depois de salvar)')) return;
  theme.draft = normalize({}); fillTheme(); changed();
});
tf.addEventListener('submit', (e) => {
  e.preventDefault();
  handle(async () => {
    $('#themeSave').disabled = true;
    theme.saved = await saveTheme(theme.draft);
    theme.draft = clone(theme.saved);
    applyTheme(theme.saved);
    changed();
    toast('Aparência publicada na loja!');
  });
});
document.querySelectorAll('[data-device]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('[data-device]').forEach((x) => x.classList.toggle('active', x === b));
  $('#previewFrame').classList.toggle('mobile', b.dataset.device === 'mobile');
}));

loadTheme();
boot();
