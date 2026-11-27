import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const storage = path.resolve(root, 'storage');
const uploads = path.resolve(storage, 'uploads');
const dbFile = path.resolve(storage, 'db.json');

if (!storage.startsWith(root + path.sep)) {
  console.error('拒绝执行：目标目录不在项目内');
  process.exit(1);
}
await fsp.rm(dbFile, { force: true });
await fsp.rm(uploads, { recursive: true, force: true });
await fsp.mkdir(uploads, { recursive: true });
console.log('本地数据已清空，重新启动服务后会生成新的数据文件。');
