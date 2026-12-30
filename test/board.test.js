import test from 'node:test';
import assert from 'node:assert/strict';
import { column, defaultCourier, prepareBoard, slotsLabel } from '../public/ui.js';

function shift(capacity = 10) {
  return prepareBoard({
    capacity,
    districts: [{ id: 'D-1', name: 'Патриаршие пруды' }],
    couriers: [
      { id: 'K-1', name: 'Вера', districtId: 'D-1' },
      { id: 'K-2', name: 'Ира', districtId: 'D-1' },
    ],
    orders: [
      { id: '50', courierId: 'K-1', slots: 3, description: 'Книги', address: 'Мира, 2' },
      { id: '51', courierId: 'K-1', slots: 2, description: 'Часы', address: 'Мира, 4' },
    ],
  });
}

test('Загрузка зависит от размера заказов, включая курьеров без заказов', () => {
  const [vera, ira] = shift().couriers;
  assert.equal(vera.area, 'Патриаршие пруды');
  assert.equal(vera.used, 5);
  assert.equal(vera.free, 5);
  assert.equal(ira.free, 10);
  assert.deepEqual(ira.orders, []);
});

test('Поиск скрывает карточку, но сохраняет загрузку за всю смену', () => {
  const [vera] = shift().couriers;
  const html = column(vera, vera.orders.slice(0, 1));
  assert.match(html, /Книги/);
  assert.doesNotMatch(html, /Часы/);
  assert.equal(html.match(/class="filled"/g).length, 5);
  assert.equal(html.match(/icons.svg#heart/g).length, 10);
});

test('При большой вместимости вместо ряда сердечек выводится шкала', () => {
  const [vera] = shift(999).couriers;
  const html = column(vera, vera.orders);
  assert.match(html, /<progress max="999" value="5"/);
  assert.doesNotMatch(html, /icons.svg#heart/);
});

test('Подписи размеров заказа учитывают русские числительные', () => {
  assert.deepEqual([1, 3, 11, 21, 112].map(slotsLabel), [
    '1 ячейка', '3 ячейки', '11 ячеек', '21 ячейка', '112 ячеек',
  ]);
});

test('Новый заказ по умолчанию попадает к свободному курьеру выбранного района', () => {
  const { couriers } = shift(5);
  couriers.push({ id: 'K-3', districtId: 'D-2', free: 2 });
  assert.equal(defaultCourier(couriers, 'D-1').id, 'K-2');
  assert.equal(defaultCourier(couriers, 'D-2').id, 'K-3');
  assert.equal(defaultCourier(couriers, 'D-3'), undefined);
  assert.equal(defaultCourier([], ''), undefined);
});
