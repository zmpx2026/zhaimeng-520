import pg from 'pg';

const url = (process.env.DATABASE_URL || '').trim();
if (!url) {
  console.error('请先设置 DATABASE_URL 环境变量，例如：');
  console.error('  $env:DATABASE_URL="postgresql://..."; node scripts/restore-prev.js');
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false } });

try {
  const { rows } = await pool.query('select data, updated_at from app_state_prev where id = 1');
  if (!rows[0]) {
    console.log('还没有可恢复的快照（至少需要发生过一次写入）。');
    process.exit(0);
  }
  const prev = rows[0].data;
  console.log(`快照时间：${rows[0].updated_at.toISOString()}`);
  console.log(`内容：${prev.users?.length ?? 0} 位成员，${prev.checkins?.length ?? 0} 条动态，${prev.comments?.length ?? 0} 条评论`);
  await pool.query(
    'insert into app_state (id, data, updated_at) values (1, $1::jsonb, now()) on conflict (id) do update set data = excluded.data, updated_at = now()',
    [JSON.stringify(prev)],
  );
  console.log('已恢复到上一版本，刷新网站即可看到。');
} catch (error) {
  console.error('恢复失败：', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}