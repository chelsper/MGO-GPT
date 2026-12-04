import { neon } from '@neondatabase/serverless';
import { createPgSql } from './pgSql';

const NullishQueryFunction = () => {
  throw new Error(
    'No database connection string was provided to `neon()`. Perhaps process.env.DATABASE_URL has not been set'
  );
};
NullishQueryFunction.transaction = () => {
  throw new Error(
    'No database connection string was provided to `neon()`. Perhaps process.env.DATABASE_URL has not been set'
  );
};
// DATABASE_DRIVER=pg selects a standard PostgreSQL connection (self-hosted
// Postgres). Anything else keeps the Neon HTTP driver used in production.
function createSql(connectionString) {
  if (!connectionString) return NullishQueryFunction;
  if (process.env.DATABASE_DRIVER === 'pg') return createPgSql(connectionString);
  return neon(connectionString);
}

const sql = createSql(process.env.DATABASE_URL);

export default sql;
