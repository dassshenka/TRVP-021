import { $, escape, icon, slotsLabel } from './ui.js';

const modal = $('dialog');
const input = (label, key, value = '', max = 120, placeholder = '') =>
  `<label>${label}<input required maxlength="${max}" name="${key}" value="${escape(value)}" placeholder="${placeholder}"></label>`;
const count = (value, label = 'Количество ячеек') =>
  `<label>${label}<input required type="number" min="1" max="999" step="1" name="slots" value="${value}"></label>`;
const select = (label, key, items, selected, title = (item) => item.name) =>
  `<label>${label}<select name="${key}" required>${items
    .map(
      (item) =>
        `<option value="${item.id}" ${item.id === selected ? 'selected' : ''}>${escape(title(item))}</option>`,
    )
    .join('')}</select></label>`;

function showAvailability(items, syncDistrict = false) {
  const field = modal.querySelector('[name=courierId]');
  const hint = document.createElement('small');
  hint.className = 'availability';
  field.parentElement.after(hint);
  const refresh = () => {
    const c = items.find((item) => item.id === field.value);
    hint.textContent = `${c.area} · Свободно ячеек: ${c.free} из ${c.free + c.used}`;
    if (syncDistrict) modal.querySelector('[name=districtId]').value = c.districtId;
  };
  field.onchange = refresh;
  refresh();
}

function show(title, html, submit, action, danger = false) {
  modal.innerHTML = `<form>
    <div class="modal-top"><h2 id="modal-heading">${title}</h2><button class="icon" aria-label="Закрыть" type="button" data-do="close">${icon('x')}</button></div>
    ${html}
    <div class="warning" role="alert" hidden></div>
    <footer><button type="button" class="secondary" data-do="close">Отмена</button>
    <button class="${danger ? 'danger' : 'primary'}" type="submit">${submit}</button></footer>
  </form>`;
  modal.showModal();
  modal.querySelector('input,select')?.focus();
  const form = modal.querySelector('form');
  const save = form.querySelector('[type=submit]');
  const alert = form.querySelector('.warning');
  form.oninput = () => (alert.hidden = true);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    save.disabled = true;
    try {
      await action(Object.fromEntries(new FormData(form)));
      if (form.isConnected) modal.close();
    } catch (error) {
      alert.textContent = error.message;
      alert.hidden = false;
    } finally {
      save.disabled = false;
    }
  };
}

export function openForm(action, id, data, update) {
  const { districts, couriers, orders, capacity } = data;
  const courier = couriers.find((c) => c.id === id);
  const order = orders.find((o) => o.id === id);
  const district = (value, label = 'Район работы') => select(label, 'districtId', districts, value);
  const courierTitle = (c) => `${c.name} · ${c.id} · ${c.free} яч.`;
  if (action === 'settings') {
    show(
      'Настройки смены',
      count(capacity, 'Ячеек у каждого курьера') +
        '<p>Лимит одинаковый для всех. Перед уменьшением проверьте, сколько ячеек уже занято.</p>',
      'Сохранить',
      (fields) => update('settings', 'PUT', { capacity: Number(fields.slots) }, 'Вместимость изменена'),
    );
  } else if (action === 'newDistrict') {
    show(
      'Новый район',
      input('Название района', 'name', '', 60, 'Например, Якиманка'),
      'Добавить район',
      (fields) => update('districts', 'POST', fields, 'Район добавлен'),
    );
  } else if (action === 'newCourier' || action === 'editCourier') {
    show(
      courier ? 'Изменить курьера' : 'Новый курьер',
      (courier ? `<p>ID · ${id}</p>` : '') +
        input('ФИО', 'name', courier?.name, 100, 'Вавилен Татарский') +
        district(courier?.districtId || id),
      courier ? 'Сохранить' : 'Добавить курьера',
      (fields) =>
        courier
          ? update('couriers/' + id, 'PUT', fields, 'Данные курьера изменены')
          : update('couriers', 'POST', fields, 'Курьер добавлен'),
    );
  } else if (action === 'newOrder' || action === 'editOrder') {
    const current = courier || couriers.find((c) => c.id === order?.courierId) || couriers[0];
    if (!current) return openForm('newCourier', '', data, update);
    const options = couriers.map((c) => {
      const released = c.id === order?.courierId ? order.slots : 0;
      return { ...c, free: c.free + released, used: c.used - released };
    });
    show(
      order ? 'Изменить заказ #' + id : 'Новый заказ',
      input('Описание заказа', 'description', order?.description, 120, 'Например, коробка пряников') +
        select('Курьер', 'courierId', options, current.id, courierTitle) +
        '<div class="pair">' +
        district(current.districtId, 'Район доставки') +
        count(order?.slots || 1) +
        '</div>' +
        input('Адрес доставки', 'address', order?.address, 200, 'Например, Спиридоньевский пер., 9'),
      order ? 'Сохранить' : 'Создать заказ',
      (fields) => {
        fields.slots = Number(fields.slots);
        return order
          ? update('orders/' + id, 'PUT', fields, 'Заказ изменён')
          : update('orders', 'POST', fields, 'Заказ создан');
      },
    );
    showAvailability(options, !order);
  } else if (action === 'transfer') {
    const source = couriers.find((c) => c.id === order.courierId);
    const others = couriers.filter((c) => c !== source);
    if (!others.length) throw new Error('На смене один курьер. Добавьте ещё одного, чтобы перенести заказ.');
    const match = others.find((c) => c.districtId === order.districtId && c.free >= order.slots);
    show(
      'Перенести заказ #' + id,
      `<div class="summary"><b>${escape(order.description)}</b><p>${escape(source.area)} · ${slotsLabel(order.slots)}</p>
      <p>Курьер: ${escape(source.name)}</p></div>` +
        select('Новый курьер', 'courierId', others, match?.id, courierTitle),
      'Перенести',
      (fields) => update('orders/' + id + '/transfer', 'PATCH', fields, 'Заказ перенесён'),
    );
    showAvailability(others);
  } else if (action === 'deleteOrder' || action === 'deleteCourier') {
    const isOrder = action === 'deleteOrder';
    show(
      isOrder ? 'Удалить заказ #' + id + '?' : 'Удалить курьера?',
      `<p>${escape(isOrder ? order.description : courier.name)}</p>` +
        (courier?.orders.length
          ? '<p>Сначала перенесите или удалите все заказы этого курьера.</p>'
          : '<p>Восстановить запись после удаления не получится.</p>'),
      'Удалить',
      () =>
        update(
          (isOrder ? 'orders/' : 'couriers/') + id,
          'DELETE',
          undefined,
          isOrder ? 'Заказ удалён' : 'Курьер удалён',
        ),
      true,
    );
  }
}
