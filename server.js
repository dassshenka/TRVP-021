import { mkdirSync } from 'node:fs';
import { createApp } from './app.js';
import { openDatabase } from './database.js';

mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
const database = openDatabase(process.env.DB_FILE || new URL('./data/potok.sqlite', import.meta.url));
const port = Number(process.env.PORT || 3000);
createApp(database).listen(port, '127.0.0.1', () => {
  console.log(`Поток · http://127.0.0.1:${port}`);
});
