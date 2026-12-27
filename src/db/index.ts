import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const connectionString = process.env['DATABASE_URL']?.trim();
    const host = process.env['SQL_HOST']?.trim();
    const isInternalOrLocalUrl = Boolean(
      connectionString &&
        (connectionString.includes('.railway.internal') ||
          connectionString.includes('localhost') ||
          connectionString.includes('127.0.0.1')),
    );
    const useSsl =
      process.env['SQL_SSL'] === 'true' ||
      (Boolean(host) && host !== 'localhost' && host !== '127.0.0.1' && process.env['SQL_SSL'] !== 'false');

    global._postgresPool = new Pool(
      connectionString
        ? {
            connectionString,
            ssl:
              process.env['SQL_SSL'] === 'false' || (isInternalOrLocalUrl && process.env['SQL_SSL'] !== 'true')
                ? false
                : { rejectUnauthorized: false },
            max: 10,
            connectionTimeoutMillis: 15000,
          }
        : {
            host,
            user: process.env['SQL_USER'],
            password: process.env['SQL_PASSWORD'],
            database: process.env['SQL_DB_NAME'],
            ssl: useSsl ? { rejectUnauthorized: false } : false,
            max: 10,
            connectionTimeoutMillis: 15000,
          },
    );

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
