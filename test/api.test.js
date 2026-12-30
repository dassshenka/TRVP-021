import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../app.js';
import { openDatabase } from '../database.js';

async function fixture(t) {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    db.close();
  });
  return async (url, method = 'GET', body, status = 200) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${url}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (status === 'statusOnly') return response.status;
    assert.equal(response.status, status, method + ' ' + url + ' ' + text);
    if (text) return JSON.parse(text);
  };
}

const order = {
  courierId: 'K-101',
  description: 'Тестовый заказ',
  districtId: 'D-1',
  address: 'Примерная, 11',
  slots: 3,
};

test('Справочник пополняется, дубликаты с разным регистром запрещены', async (t) => {
  const api = await fixture(t);
  const district = await api('districts', 'POST', { name: '  Речной ' }, 201);
  assert.equal(district.name, 'Речной');
  assert.deepEqual(await api('districts/' + district.id), district);
  await api('districts', 'POST', { name: 'речной' }, 409);
});

test('Добавление, редактирование и удаление свободного курьера', async (t) => {
  const api = await fixture(t);
  const c = await api('couriers', 'POST', { name: 'Котов Алексей', districtId: 'D-2' }, 201);
  assert.equal(typeof c.id, 'string');
  const edited = await api('couriers/' + c.id, 'PUT', { name: 'Котов Алексей Игоревич', districtId: 'D-5' });
  assert.equal(edited.id, c.id);
  assert.equal(edited.districtId, 'D-5');
  await api('couriers/' + c.id, 'DELETE', undefined, 204);
  await api('couriers/' + c.id, 'GET', undefined, 404);
});

test('Занятый курьер может сменить ФИО, но не район. Его нельзя удалить', async (t) => {
  const api = await fixture(t);
  const url = 'couriers/K-101';
  const fields = { name: 'Фагот Коровьев', districtId: 'D-1' };
  await api(url, 'PUT', fields);
  await api(url, 'PUT', { ...fields, districtId: 'D-2' }, 409);
  await api(url, 'DELETE', undefined, 409);
  assert.equal((await api(url)).districtId, 'D-1');
});

test('ID нельзя подменить. Пустые строки и недопустимые размеры отклоняются', async (t) => {
  const api = await fixture(t);
  await api('couriers/K-101', 'PUT', { name: 'А', districtId: 'D-1', id: 'K-222' }, 400);
  await api('orders/1050', 'PUT', { ...order, id: '9999' }, 400);
  for (const slots of [0, -1, 1.3, '2', null]) await api('orders', 'POST', { ...order, slots }, 400);
  await api('orders', 'POST', { ...order, address: '   ' }, 400);
  await api('orders', 'POST', { ...order, courierId: 'no' }, 404);
});

test('Разрешена точная загрузка, удаление освобождает ячейки', async (t) => {
  const api = await fixture(t);
  const result = await api('orders', 'POST', order, 201);
  assert.equal(typeof result.id, 'string');
  const error = await api('orders', 'POST', { ...order, slots: 1 }, 409);
  assert.match(error.error, /Свободно 0/);
  await api('orders/' + result.id, 'DELETE', undefined, 204);
  await api('orders', 'POST', order, 201);
});

test('Редактирование учитывает предыдущий размер. Две причины отказа отображаются вместе', async (t) => {
  const api = await fixture(t);
  const url = 'orders/1050';
  const saved = await api(url, 'PUT', { ...order, slots: 6 });
  assert.equal(saved.slots, 6);
  const error = await api(url, 'PUT', { ...order, slots: 7, districtId: 'D-2' }, 409);
  assert.match(error.error, /Недостаточно/);
  assert.match(error.error, /Район/);
  assert.deepEqual(await api(url), saved);
  await api('orders', 'POST', { ...order, districtId: 'D-2' }, 409);
});

test('Перенос не меняет ни один список при неверном районе и перегрузке', async (t) => {
  const api = await fixture(t);
  const before = await api('board');
  for (const courierId of ['K-102', 'K-103']) {
    await api('orders/1050/transfer', 'PATCH', { courierId }, 409);
    assert.deepEqual(await api('board'), before);
  }
});

test('Перенос до лимита сохраняет ID и освобождает место у отправителя', async (t) => {
  const api = await fixture(t);
  const original = await api('orders/1049');
  const moved = await api('orders/1049/transfer', 'PATCH', { courierId: 'K-101' });
  assert.deepEqual(moved, { ...original, courierId: 'K-101' });
  await api('orders', 'POST', { ...order, courierId: 'K-103', slots: 4 }, 201);
  assert.equal((await api('orders')).filter((o) => o.id === original.id).length, 1);
});

test('Два одновременных запроса не могут занять одни и те же ячейки', async (t) => {
  const api = await fixture(t);
  const place = () => api('orders', 'POST', order, 'statusOnly');
  const outcomes = await Promise.all([place(), place()]);
  assert.deepEqual(outcomes.sort(), [201, 409]);
});

test('Общий лимит нельзя снизить ниже текущей загрузки', async (t) => {
  const api = await fixture(t);
  const error = await api('settings', 'PUT', { capacity: 6 }, 409);
  assert.match(error.error, /Фима Собак уже занимает 9/);
  await api('settings', 'PUT', { capacity: 8 }, 409);
  assert.equal((await api('settings')).capacity, 10);
  await api('settings', 'PUT', { capacity: 9 });
  await api('orders', 'POST', order, 409);
});

test('Повторное открытие файла сохраняет изменения и не создаёт дубликатов', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'potok-test-'));
  const file = join(dir, 'test.sqlite');
  t.after(() => {
    next.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const db = openDatabase(file);
  db.exec('DELETE FROM orders');
  db.close();
  const next = openDatabase(file);
  assert.equal(next.prepare('SELECT count(*) AS n FROM orders').get().n, 0);
  assert.equal(next.prepare('SELECT count(*) AS n FROM couriers').get().n, 4);
});

test('В описании заказа остаются только одиночные пробелы', async (t) => {
  const api = await fixture(t);
  const description = '  Ящик\t  сладких\u00a0\u2003мандаринов   ';
  const saved = await api('orders', 'POST', { ...order, description }, 201);
  assert.equal(saved.description, 'Ящик сладких мандаринов');
});
