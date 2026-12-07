import "server-only";
import pg from "pg";

// 서버만 DB에 접속한다 (A 방식). DATABASE_URL은 Supabase 트랜잭션 풀러(6543) 주소.
export type Db = Pick<pg.PoolClient, "query">;

const globalForPool = globalThis as unknown as { qzPool?: pg.Pool };

export function getPool(): pg.Pool {
  if (!globalForPool.qzPool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    globalForPool.qzPool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 10_000,
    });
  }
  return globalForPool.qzPool;
}

/** 한 트랜잭션 안에서 fn을 실행한다. fn이 던지면 ROLLBACK. */
export async function withTx<T>(fn: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** 읽기 전용 질의 (트랜잭션 없이) */
export async function withDb<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}
