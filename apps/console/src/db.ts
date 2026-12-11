/** The little of D1 the Console uses, so tests can run on SQLite in Node. */
export interface Db {
  run(sql: string, ...params: unknown[]): Promise<void>;
  all<T>(sql: string, ...params: unknown[]): Promise<T[]>;
  first<T>(sql: string, ...params: unknown[]): Promise<T | null>;
}

export function d1(db: D1Database): Db {
  return {
    async run(sql, ...params) {
      await db.prepare(sql).bind(...params).run();
    },
    async all<T>(sql: string, ...params: unknown[]) {
      return (await db.prepare(sql).bind(...params).all<T>()).results;
    },
    async first<T>(sql: string, ...params: unknown[]) {
      return (await db.prepare(sql).bind(...params).first<T>()) ?? null;
    },
  };
}
