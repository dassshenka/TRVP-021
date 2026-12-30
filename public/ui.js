export const $ = (selector) => document.querySelector(selector);
export const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const icon = (name) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24"><use href="/icons.svg#${name}"/></svg>`;
export const button = (action, symbol, label, cls = '', id = '') =>
  `<button class="${cls}" data-do="${action}" data-id="${id}">${icon(symbol)}${label}</button>`;
export const iconButton = (action, symbol, label, id = '') =>
  `<button class="icon" data-do="${action}" data-id="${id}" title="${label}" aria-label="${label}">${icon(symbol)}</button>`;
const plural = new Intl.PluralRules('ru');
const endings = { one: 'ячейка', few: 'ячейки', many: 'ячеек' };
export const slotsLabel = (n) => n + ' ' + endings[plural.select(n)];

export function prepareBoard(data) {
  const districts = new Map(data.districts.map((d) => [d.id, d.name]));
  const orders = new Map();
  for (const order of data.orders) {
    if (!orders.has(order.courierId)) orders.set(order.courierId, []);
    orders.get(order.courierId).push(order);
  }
  const colors = ['rose', 'peach', 'lilac', 'berry'];

  for (const courier of data.couriers) {
    courier.area = districts.get(courier.districtId);
    courier.orders = orders.get(courier.id) ?? [];
    courier.used = courier.orders.reduce((sum, order) => sum + order.slots, 0);
    courier.free = data.capacity - courier.used;
    const number = Number(courier.id.slice(2));
    courier.color = colors[(number - 1) % colors.length];
  }
  return data;
}

export function defaultCourier(couriers, districtId) {
  const available = districtId ? couriers.filter((c) => c.districtId === districtId) : couriers;
  return available.find((c) => c.free > 0) ?? available[0];
}

export function updateSummary({ couriers, orders, capacity }) {
  const total = couriers.length * capacity;
  const used = couriers.reduce((sum, c) => sum + c.used, 0);
  $('#courierCount').textContent = couriers.length;
  $('#orderCount').textContent = orders.length;
  $('#available').textContent = total - used;
  $('#load').textContent = (total ? Math.round((100 * used) / total) : 0) + '%';
}

function avatar(c) {
  const initials = c.name
    .split(' ')
    .slice(0, 2)
    .map((p) => Array.from(p)[0])
    .join('')
    .toUpperCase();
  return `<span class="avatar ${c.color}">${escape(initials)}</span>`;
}

function loadBar({ used, free }) {
  const total = used + free;
  let cells = '';
  if (total <= 12) {
    for (let i = 0; i < total; i++) {
      cells += '<i class="' + (i < used ? 'filled' : '') + '">' + icon('heart') + '</i>';
    }
  } else {
    cells = '<progress max="' + total + '" value="' + used + '" aria-label="Занято ячеек"></progress>';
  }

  return `<div class="capacity">
    <div>Занято ячеек <b>${used} <span>/ ${total}</span></b></div>
    <div class="meter" aria-hidden="true">${cells}</div>
  </div>`;
}

function card(order) {
  return `<article class="order" draggable="true" data-order="${order.id}">
    <div class="order-top">${icon('grip-vertical')}<button data-do="editOrder" data-id="${order.id}">#${order.id}</button>
    ${iconButton('orderMenu', 'ellipsis', 'Действия с заказом ' + order.id, order.id)}</div>
    <h3>${escape(order.description)}</h3>
    <div class="address">${icon('map-pin')}${escape(order.address)}</div>
    <div class="order-bottom"><span class="badge">${icon('box')}${slotsLabel(order.slots)}</span>
    ${button('transfer', 'arrow-right-left', 'Перенести', 'link', order.id)}</div>
  </article>`;
}

export function column(c, orders) {
  return `<section class="column" data-courier="${c.id}">
    <div class="courier"><div class="person">${avatar(c)}
    <div><h2 title="${escape(c.name)}">${escape(c.name)}</h2><small>${icon('map-pin')}${escape(c.area)}</small></div>
    ${iconButton('courierMenu', 'ellipsis', 'Действия с курьером ' + c.id, c.id)}</div>
    ${loadBar(c)}</div>
    <div class="cards">${orders.map(card).join('') || `<div class="placeholder">Пока нет заказов</div>`}
    ${button('newOrder', 'plus', 'Добавить заказ', 'add', c.id)}</div>
  </section>`;
}

export function courierRow(c) {
  return `<div class="row"><div class="person">${avatar(c)}<div><h2>${escape(c.name)}</h2><small>${c.id}</small></div></div>
    <div class="address">${icon('map-pin')}${escape(c.area)}</div>
    <div>Заказов: ${c.orders.length}</div>${loadBar(c)}
    <div class="row-actions">${iconButton('editCourier', 'pencil', 'Изменить курьера', c.id)}${iconButton('deleteCourier', 'trash-2', 'Удалить курьера', c.id)}</div></div>`;
}

export function districtRow(d, couriers) {
  const people = couriers.filter((c) => c.districtId === d.id);
  return `<div class="row district-row"><div class="person"><span class="avatar rose">${icon('map-pin')}</span>
    <h2>${escape(d.name)}</h2></div><div>Курьеров: ${people.length}</div>
    <div>Заказов: ${people.reduce((sum, c) => sum + c.orders.length, 0)}</div>
    ${button('newCourier', 'user-plus', 'Добавить курьера', 'link', d.id)}</div>`;
}
