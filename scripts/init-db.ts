import { openDatabase, initializeSchema } from '../src/db.js';

const db = openDatabase();
initializeSchema(db);
db.close();
console.log('数据库结构已就绪。');
