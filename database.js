import { DatabaseSync } from 'node:sqlite';

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  transaction(db, () => {
    if (db.prepare('PRAGMA user_version').get().user_version) return;
    db.exec(`
      CREATE TABLE settings (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 999)
      ) STRICT;
      INSERT INTO settings VALUES (1, 10);
      CREATE TABLE districts (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT GENERATED ALWAYS AS ('D-' || seq) STORED UNIQUE,
        name TEXT NOT NULL UNIQUE
      ) STRICT;
      CREATE TABLE couriers (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT GENERATED ALWAYS AS ('K-' || (100 + seq)) STORED UNIQUE,
        name TEXT NOT NULL,
        districtId TEXT NOT NULL REFERENCES districts(id)
      ) STRICT;
      CREATE TABLE orders (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT GENERATED ALWAYS AS (CAST(1040 + seq AS TEXT)) STORED UNIQUE,
        description TEXT NOT NULL,
        address TEXT NOT NULL,
        slots INTEGER NOT NULL CHECK(slots > 0),
        districtId TEXT NOT NULL REFERENCES districts(id),
        courierId TEXT NOT NULL REFERENCES couriers(id)
      ) STRICT;
      CREATE INDEX by_courier ON orders(courierId);
      PRAGMA user_version = 1;
    `);
    seed(db);
  });
  return db;
}

function seed(db) {
  const district = db.prepare('INSERT INTO districts(name) VALUES (?)');
  for (const name of ['Патриаршие пруды', 'Хамовники', 'Замоскворечье', 'Арбат', 'Чистые пруды']) {
    district.run(name);
  }

  const courier = db.prepare('INSERT INTO couriers(name,districtId) VALUES (?,?)');
  courier.run('Фагот Коровьев', 'D-1');
  courier.run('Ипполит Георгиевич', 'D-2');
  courier.run('Фима Собак', 'D-1');
  courier.run('Полиграф Шарикович', 'D-3');

  const order = db.prepare(`INSERT INTO orders(courierId, description, address, slots, districtId)
    SELECT id, ?, ?, ?, districtId FROM couriers WHERE seq = ?`);
  order.run('Абрикосовая вода', 'Ермолаевский пер., 7', 2, 1);
  order.run('Заливная рыба', 'ул. Остоженка, 16', 2, 2);
  order.run('Селёдка под шубой', 'Богословский пер., 8', 2, 3);
  order.run('Ёлочные шары', 'ул. Малая Ордынка, 9', 3, 4);
  order.run('Гирлянда «Звёздная ночь»', 'Б. Козихинский пер., 12', 2, 1);
  order.run('12 хлопушек', 'Малый Палашёвский пер., 6', 4, 3);
  order.run('Краковская колбаса', 'ул. Пятницкая, 17', 2, 4);
  order.run('Шампанское', 'Фрунзенская наб., 24', 1, 2);
  order.run('Тазик оливье', 'ул. Спиридоновка, 17', 3, 3);
  order.run('Ящик мандаринов', 'ул. Малая Бронная, 10', 3, 1);
}
