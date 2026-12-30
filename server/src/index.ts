import { openDb } from './db.js';
import { createApp } from './app.js';
import { seedDemo } from './seed.js';

const port = Number(process.env.PORT || 4000);
const dbPath = process.env.DATABASE_PATH || 'data/manhaj.db';
const db = openDb(dbPath);
if (process.env.SEED_DEMO !== '0') {
  if (seedDemo(db)) console.log('[manhaj] demo school seeded (demo@manhaj.app)');
}
createApp(db).listen(port, () => console.log(`[manhaj] API listening on http://localhost:${port}`));
