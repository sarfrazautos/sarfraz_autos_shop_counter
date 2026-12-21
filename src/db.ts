import 'dotenv/config';
import { drizzle } from 'drizzle-orm/neon-http';
import { drizzle as drizzleServerless } from 'drizzle-orm/neon-serverless';
import { neon, Pool } from '@neondatabase/serverless';
import * as schema from './schema';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not defined');
}

const sql = neon(process.env.DATABASE_URL);
export const db = drizzle(sql, { schema });

let poolInstance: Pool | null = null;

/**
 * Returns a Drizzle client backed by a Neon WebSocket Pool that supports
 * interactive ACID transactions (`txDb.transaction(async (tx) => ...)`).
 */
export function getTxDb() {
  if (!poolInstance) {
    poolInstance = new Pool({ connectionString: process.env.DATABASE_URL });
    poolInstance.on('error', (err: unknown) => {
      console.error('Neon WebSocket Pool error:', err);
    });
  }
  return drizzleServerless(poolInstance, { schema });
}
