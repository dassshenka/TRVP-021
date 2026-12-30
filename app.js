import express from 'express';
import { fileURLToPath } from 'node:url';
import { transaction } from './database.js';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function readText(value, label, max = 120) {
  const text = typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
  if (!text || text.length > max) {
    throw new ApiError(`Поле «${label}» должно содержать от 1 до ${max} символов.`);
  }
  return text;
}

function slotCount(value) {
  if (!Number.isInteger(value) || value < 1 || value > 999) {
    throw new ApiError('Укажите целое число ячеек от 1 до 999.');
  }
  return value;
}

const fields = {
  districts: 'id, name',
  couriers: 'id, name, districtId',
  orders: 'id, description, address, slots, districtId, courierId',
};

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '24kb' }));
  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
      if (!req.body || Array.isArray(req.body)) return next(new ApiError('Ожидается объект JSON.'));
      if ('id' in req.body) return next(new ApiError('ID задаётся сервером и не редактируется.'));
    }
    next();
  });

  // Имена таблиц и столбцов берём только из констант приложения.
  function list(table) {
    const direction = table === 'orders' ? 'DESC' : 'ASC';
    return db.prepare(`SELECT ${fields[table]} FROM ${table} ORDER BY seq ${direction}`).all();
  }

  function find(table, id) {
    const row =
      typeof id === 'string' && db.prepare(`SELECT ${fields[table]} FROM ${table} WHERE id = ?`).get(id);
    if (!row) throw new ApiError('Запись не найдена. Обновите данные.', 404);
    return row;
  }

  const capacity = () => db.prepare('SELECT capacity FROM settings').get().capacity;
  const used = (courierId, except = '') =>
    db
      .prepare('SELECT coalesce(sum(slots), 0) AS total FROM orders WHERE courierId = ? AND id <> ?')
      .get(courierId, except).total;

  // Проверка и запись выполняются под одной блокировкой SQLite.
  function write(action, status = 200) {
    return (req, res) => {
      const result = transaction(db, () => action(req.body, req.params.id));
      res.status(status).json(result);
    };
  }

  api.get('/board', (req, res) =>
    res.json({
      capacity: capacity(),
      districts: list('districts'),
      couriers: list('couriers'),
      orders: list('orders'),
    }),
  );
  for (const table of Object.keys(fields)) {
    api.get('/' + table, (req, res) => res.json(list(table)));
    api.get('/' + table + '/:id', (req, res) => res.json(find(table, req.params.id)));
  }
  api.get('/settings', (req, res) => res.json({ capacity: capacity() }));
  api.put(
    '/settings',
    write((body) => {
      const limit = slotCount(body.capacity);
      const busy = db.prepare(`
        SELECT c.name, SUM(o.slots) AS total
        FROM couriers c
        JOIN orders o ON o.courierId = c.id
        GROUP BY c.id
        ORDER BY total DESC
        LIMIT 1
      `).get();
      if (busy && busy.total > limit) {
        throw new ApiError(
          `${busy.name} уже занимает ${busy.total} яч. Освободите место перед уменьшением лимита.`,
          409,
        );
      }
      db.prepare('UPDATE settings SET capacity = ?').run(limit);
      return { capacity: limit };
    }),
  );

  api.post(
    '/districts',
    write((body) => {
      const name = readText(body.name, 'Район', 60);
      if (list('districts').some((d) => d.name.toLowerCase() === name.toLowerCase()))
        throw new ApiError('Такой район уже есть в списке.', 409);
      return db.prepare('INSERT INTO districts(name) VALUES (?) RETURNING id, name').get(name);
    }, 201),
  );

  function saveCourier(body, id) {
    const name = readText(body.name, 'ФИО', 100);
    const district = find('districts', body.districtId);
    if (!id)
      return db
        .prepare(`INSERT INTO couriers(name,districtId) VALUES (?,?) RETURNING ${fields.couriers}`)
        .get(name, district.id);
    const current = find('couriers', id);
    if (current.districtId !== district.id && used(id))
      throw new ApiError('Чтобы сменить район, сначала перенесите или удалите заказы курьера.', 409);
    db.prepare('UPDATE couriers SET name = ?, districtId = ? WHERE id = ?').run(name, district.id, id);
    return find('couriers', id);
  }
  api.post('/couriers', write(saveCourier, 201));
  api.put('/couriers/:id', write(saveCourier));
  api.delete(
    '/couriers/:id',
    write((_, id) => {
      find('couriers', id);
      if (used(id)) throw new ApiError('Сначала перенесите или удалите все заказы курьера.', 409);
      db.prepare('DELETE FROM couriers WHERE id = ?').run(id);
    }, 204),
  );

  function saveOrder(body, id) {
    if (id) find('orders', id);
    const courier = find('couriers', body.courierId);
    const district = find('districts', body.districtId);
    const description = readText(body.description, 'Описание заказа');
    const address = readText(body.address, 'Адрес доставки', 200);
    const slots = slotCount(body.slots);
    const free = capacity() - used(courier.id, id);
    const reasons = [];
    if (courier.districtId !== district.id)
      reasons.push(
        `Район доставки «${district.name}» не совпадает с районом курьера «${find('districts', courier.districtId).name}».`,
      );
    if (slots > free) reasons.push(`Недостаточно места. Свободно ${free} яч., требуется ${slots}.`);
    if (reasons.length) throw new ApiError('Нельзя назначить заказ. ' + reasons.join(' '), 409);

    const data = [description, address, slots, district.id, courier.id];
    if (!id)
      return db
        .prepare(
          `INSERT INTO orders(description,address,slots,districtId,courierId)
      VALUES (?,?,?,?,?) RETURNING ${fields.orders}`,
        )
        .get(...data);
    db.prepare(
      `UPDATE orders SET description=?, address=?, slots=?, districtId=?, courierId=?
      WHERE id=?`,
    ).run(...data, id);
    return find('orders', id);
  }
  api.post('/orders', write(saveOrder, 201));
  api.put('/orders/:id', write(saveOrder));
  api.patch(
    '/orders/:id/transfer',
    write((body, id) => {
      const order = find('orders', id);
      if (order.courierId === body.courierId) throw new ApiError('Выберите другого курьера.');
      return saveOrder({ ...order, courierId: body.courierId }, id);
    }),
  );
  api.delete(
    '/orders/:id',
    write((_, id) => {
      find('orders', id);
      db.prepare('DELETE FROM orders WHERE id = ?').run(id);
    }, 204),
  );

  api.use((req, res) => res.status(404).json({ error: 'Маршрут не найден.' }));
  app.get('/icons.svg', (req, res) => res.sendFile(path('./node_modules/lucide-static/sprite.svg')));
  app.use('/fonts', express.static(path('./node_modules/@fontsource-variable/inter/files')));
  app.use(express.static(path('./public')));
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    let message = 'Не удалось обработать запрос.';
    if (err instanceof ApiError) message = err.message;
    else if (status === 400) message = 'Некорректный JSON.';
    else if (status === 413) message = 'Слишком большой запрос.';
    res.status(status).json({ error: message });
  });
  return app;
}
