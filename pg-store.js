import pg from 'pg';

const { Pool } = pg;

const isLocal = (url) => /@(localhost|127\.0\.0\.1)[:/]/.test(url);

/**
 * Postgres 存储：整份站点数据存在 app_state 一行里，上传的图片存在 uploads 表。
 * 这样重新部署时数据不会跟着临时磁盘一起消失。
 */
export function createPgStore(rawConnectionString) {
  // 去掉 node-postgres 不一定支持的参数，避免连接串直接解析失败
  const connectionString = rawConnectionString
    .replace(/([?&])channel_binding=[^&]*/g, '$1')
    .replace(/[?&]$/, '');
  const pool = new Pool({
    connectionString,
    max: 4,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    ssl: isLocal(connectionString) ? undefined : { rejectUnauthorized: false },
  });

  pool.on('error', (error) => {
    console.error('[pg] 空闲连接异常：', error.message);
  });

  async function init() {
    await pool.query('create table if not exists app_state (id smallint primary key, data jsonb not null, updated_at timestamptz not null default now())');
    await pool.query('create table if not exists app_state_prev (id smallint primary key, data jsonb not null, updated_at timestamptz not null default now())');
    await pool.query('create table if not exists app_secrets (key text primary key, value text not null)');
    await pool.query('create table if not exists uploads (name text primary key, mime text not null, data bytea not null, created_at timestamptz not null default now())');
    // 探针：确认这张表真的能写能删，避免连上了却用不了
    await pool.query('insert into app_state (id, data) values (-1, $1::jsonb) on conflict (id) do update set data = excluded.data', [JSON.stringify({ probe: true })]);
    await pool.query('delete from app_state where id = -1');
    await pool.query('insert into uploads (name, mime, data) values ($1, $2, $3)', ['__probe__.bin', 'application/octet-stream', Buffer.from([0])]).catch(() => {});
    await pool.query('delete from uploads where name = $1', ['__probe__.bin']);
  }

  return {
    init,

    async readState() {
      const { rows } = await pool.query('select data from app_state where id = 1');
      return rows[0]?.data ?? null;
    },

    async writeState(data) {
      const json = typeof data === 'string' ? data : JSON.stringify(data);
      await pool.query(
        'insert into app_state_prev (id, data, updated_at) select id, data, updated_at from app_state where id = 1 on conflict (id) do update set data = excluded.data, updated_at = excluded.updated_at',
      ).catch(() => {});
      await pool.query(
        'insert into app_state (id, data, updated_at) values (1, $1::jsonb, now()) on conflict (id) do update set data = excluded.data, updated_at = now()',
        [json],
      );
    },

    async readSecret(key) {
      const { rows } = await pool.query('select value from app_secrets where key = $1', [key]);
      return rows[0]?.value ?? null;
    },

    async writeSecret(key, value) {
      await pool.query(
        'insert into app_secrets (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value',
        [key, value],
      );
    },

    async putImage(name, mime, buffer) {
      await pool.query(
        'insert into uploads (name, mime, data) values ($1, $2, $3) on conflict (name) do update set mime = excluded.mime, data = excluded.data',
        [name, mime, buffer],
      );
    },

    async getImage(name) {
      const { rows } = await pool.query('select mime, data from uploads where name = $1', [name]);
      if (!rows[0]) return null;
      return { mime: rows[0].mime, buffer: rows[0].data };
    },

    async deleteImage(name) {
      await pool.query('delete from uploads where name = $1', [name]);
    },

    async close() {
      await pool.end();
    },
  };
}