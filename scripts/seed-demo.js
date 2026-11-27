import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDemoDb } from './demo-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const storage = path.join(root, 'storage');
const dbFile = path.join(storage, 'db.json');
const force = process.argv.includes('--force');

await fsp.mkdir(storage, { recursive: true });
let existing = null;
try { existing = JSON.parse(await fsp.readFile(dbFile, 'utf8')); } catch { /* 新文件 */ }
if (existing && (existing.users?.length || existing.checkins?.length) && !force) {
  console.log('数据文件里已经有内容。若要重建演示数据，请运行：npm run reset:data 后再执行 npm run seed:demo');
  process.exit(0);
}

const db = await buildDemoDb();
await fsp.writeFile(dbFile, JSON.stringify(db, null, 2), 'utf8');
console.log(`演示数据已写入：${db.users.length} 位成员，${db.checkins.length} 条打卡，${db.comments.length} 条评论`);
console.log('演示账号密码统一为：demo123456');