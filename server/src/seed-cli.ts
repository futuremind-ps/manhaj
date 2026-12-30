import { openDb } from './db.js';
import { seedDemo } from './seed.js';

const db = openDb(process.env.DATABASE_PATH || 'data/manhaj.db');
console.log(seedDemo(db) ? '[manhaj] demo school seeded' : '[manhaj] database not empty — nothing seeded');
