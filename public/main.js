import {
  $,
  icon,
  button,
  updateSummary,
  column,
  prepareBoard,
  defaultCourier,
  courierRow,
  districtRow,
  escape,
} from './ui.js';
import { openForm } from './forms.js';

const content = $('#content');
const filter = $('#district');
const query = $('#query');
const menu = $('#menu');
const notice = $('#notice');
const sections = { orders: 'Новогодняя смена', couriers: 'Курьеры', districts: 'Районы' };
let data;
let page;
let mode = 'board';
let timer;
let dragId;

document.querySelectorAll('[data-icon]').forEach((i) => (i.outerHTML = icon(i.dataset.icon)));

function notify(text, error = false) {
  clearTimeout(timer);
  notice.innerHTML = icon(error ? 'triangle-alert' : 'circle-check') + '<span>' + escape(text) + '</span>';
  notice.classList.toggle('error', error);
  notice.hidden = false;
  timer = setTimeout(() => (notice.hidden = true), error ? 6200 : 2800);
}

async function request(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch('/api/' + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Нет связи с сервером. Проверьте подключение и повторите попытку.');
  }
  if (response.status === 204) return;
  const json = await response.json();
  if (!response.ok) throw new Error(json.error);
  return json;
}

function renderToolbar() {
  if (!data) return;
  const board = page === 'orders';
  const districts = page === 'districts';
  const actions = $('#actions');
  if (districts) {
    actions.innerHTML = button('newDistrict', 'plus', 'Добавить район', 'primary');
  } else {
    const recipient = board && defaultCourier(data.couriers, filter.value);
    const style = recipient ? 'secondary' : 'primary';
    let html = button('newCourier', 'user-plus', 'Добавить курьера', style, filter.value);
    if (recipient) html += button('newOrder', 'plus', 'Новый заказ', 'primary', recipient.id);
    actions.innerHTML = html;
  }
  $('#metrics').hidden = !board;
  if (board) updateSummary(data);
  $('.toggle').hidden = !board;
  $('.region').hidden = districts;
  document
    .querySelectorAll('.toggle button')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.do === mode));
}

function searchText(value) {
  return value.toLowerCase().replaceAll('ё', 'е');
}

function renderResults() {
  if (!data) return;
  const board = page === 'orders';
  const districts = page === 'districts';
  const term = searchText(query.value.trim());
  const matches = (...values) => values.some((s) => searchText(s).includes(term));
  content.className = board ? mode : 'directory';
  if (districts) {
    content.innerHTML = data.districts
      .filter((d) => matches(d.name))
      .map((d) => districtRow(d, data.couriers))
      .join('');
  } else {
    content.innerHTML = data.couriers
      .map((c) => {
        if (filter.value && filter.value !== c.districtId) return '';
        const personMatch = matches(c.name, c.id, c.area);
        if (!board) return personMatch ? courierRow(c) : '';
        const orders = c.orders.filter((o) => personMatch || matches('#' + o.id, o.address, o.description));
        return orders.length || personMatch ? column(c, orders) : '';
      })
      .join('');
  }
  if (!content.childElementCount) {
    content.className = 'empty';
    content.innerHTML =
      term || filter.value
        ? '<h2>Ничего не найдено</h2>' + button('reset', 'rotate-ccw', 'Сбросить фильтры', 'link')
        : '<h2>На смене пока нет курьеров</h2>' +
          button('newCourier', 'user-plus', 'Добавить курьера', 'link');
  }
}

function render() {
  renderToolbar();
  renderResults();
}

function navigate() {
  const hash = location.hash.slice(1);
  page = Object.hasOwn(sections, hash) ? hash : 'orders';
  $('h1').textContent = sections[page];
  document.title = 'Поток · ' + sections[page];
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('active', a.hash === '#' + page));
  query.placeholder = {
    orders: 'Поиск по заказам и курьерам',
    couriers: 'Поиск по курьерам',
    districts: 'Поиск по районам',
  }[page];
  filter.value = query.value = '';
  render();
}

async function refresh() {
  try {
    data = prepareBoard(await request('board'));
    const selected = filter.value;
    filter.innerHTML =
      '<option value="">Все районы</option>' +
      data.districts.map((d) => `<option value="${d.id}">${escape(d.name)}</option>`).join('');
    filter.value = selected;
    render();
    return true;
  } catch {
    content.className = 'empty';
    content.innerHTML =
      '<h2>Не удалось загрузить данные</h2>' + button('retry', 'refresh-cw', 'Повторить', 'link');
    return false;
  }
}

async function update(path, method, fields, message) {
  await request(path, method, fields);
  if (method !== 'DELETE') {
    query.value = '';
    if (fields.districtId && filter.value !== fields.districtId) filter.value = '';
  }
  if (await refresh()) notify(message);
}

function showMenu(trigger, kind, id) {
  const courier = kind === 'courierMenu';
  menu.innerHTML =
    button(courier ? 'editCourier' : 'editOrder', 'pencil', 'Изменить', '', id) +
    (!courier ? button('transfer', 'arrow-right-left', 'Перенести', '', id) : '') +
    button(courier ? 'deleteCourier' : 'deleteOrder', 'trash-2', 'Удалить', 'remove', id);
  menu.hidden = false;
  const rect = trigger.getBoundingClientRect();
  menu.style.left = Math.max(8, rect.right - menu.offsetWidth) + 'px';
  menu.style.top =
    (rect.bottom + menu.offsetHeight + 10 > innerHeight
      ? rect.top - menu.offsetHeight - 4
      : rect.bottom + 4) + 'px';
  menu.querySelector('button').focus({ preventScroll: true });
}

document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-do]');
  menu.hidden = true;
  if (!trigger) return;
  const { do: action, id } = trigger.dataset;
  if (action === 'retry') return refresh();
  if (!data) return;
  if (action === 'close') return $('dialog').close();
  if (action === 'reset') return navigate();
  if (['board', 'list'].includes(action)) {
    mode = action;
    return render();
  }
  if (action.endsWith('Menu')) return showMenu(trigger, action, id);
  try {
    openForm(action, id, data, update);
  } catch (error) {
    notify(error.message, true);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') menu.hidden = true;
});
window.addEventListener('scroll', () => (menu.hidden = true), true);
window.addEventListener('resize', () => (menu.hidden = true));
query.oninput = renderResults;
filter.onchange = render;
window.onhashchange = navigate;

function clearDrop() {
  document.querySelectorAll('.target,.dragging').forEach((el) => el.classList.remove('target', 'dragging'));
  dragId = undefined;
}
content.ondragstart = (event) => {
  const order = event.target.closest('[data-order]');
  if (!order) return;
  dragId = order.dataset.order;
  event.dataTransfer.setData('text/plain', dragId);
  event.dataTransfer.effectAllowed = 'move';
  order.classList.add('dragging');
};
content.ondragover = (event) => {
  if (!dragId) return;
  event.preventDefault();
  const column = event.target.closest('[data-courier]');
  content.querySelector('.target')?.classList.remove('target');
  column?.classList.add('target');
};
content.ondragend = clearDrop;
content.ondrop = async (event) => {
  event.preventDefault();
  const courierId = event.target.closest('[data-courier]')?.dataset.courier;
  const order = data.orders.find((o) => o.id === dragId);
  clearDrop();
  if (!order || !courierId || order.courierId === courierId) return;
  try {
    await update('orders/' + order.id + '/transfer', 'PATCH', { courierId }, 'Заказ перенесён');
  } catch (error) {
    notify(error.message, true);
  }
};

navigate();
refresh();
