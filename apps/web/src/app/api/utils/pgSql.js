import pg from 'pg';

// Standard-PostgreSQL stand-in for the Neon HTTP `neon()` query function, used
// when DATABASE_DRIVER=pg (self-hosted Postgres, e.g. the Docker/Lightsail
// setup in deploy/lightsail). It supports the parts of that interface this app
// uses: sql`...`, sql(text, params), and sql.transaction([...], options).

const QUERY = Symbol('pgSqlQuery');

const ISOLATION_LEVELS = {
  ReadUncommitted: 'READ UNCOMMITTED',
  ReadCommitted: 'READ COMMITTED',
  RepeatableRead: 'REPEATABLE READ',
  Serializable: 'SERIALIZABLE',
};

function buildQuery(first, rest) {
  if (typeof first === 'string') {
    return { text: first, values: rest[0] ?? [] };
  }
  let text = first[0];
  const values = [];
  for (let index = 0; index < rest.length; index += 1) {
    values.push(rest[index]);
    text += `$${index + 1}${first[index + 1]}`;
  }
  return { text, values };
}

export function createPgSql(connectionString, { Pool = pg.Pool } = {}) {
  const pool = new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX) || 10,
  });
  // An idle connection dropping must not crash the server process.
  pool.on?.('error', (error) => console.error('Postgres pool error', error));

  // Like Neon's query promise, nothing runs until the result is awaited, so the
  // same object can be handed to sql.transaction() instead.
  function sql(first, ...rest) {
    const query = buildQuery(first, rest);
    let promise;
    const run = () => {
      promise ??= pool.query(query.text, query.values).then((result) => result.rows);
      return promise;
    };
    return {
      [QUERY]: query,
      then: (onFulfilled, onRejected) => run().then(onFulfilled, onRejected),
      catch: (onRejected) => run().catch(onRejected),
      finally: (onFinally) => run().finally(onFinally),
    };
  }

  sql.transaction = async (queries, options = {}) => {
    const list = typeof queries === 'function' ? queries(sql) : queries;
    if (!Array.isArray(list) || list.some((item) => !item?.[QUERY])) {
      throw new Error('sql.transaction() expects an array of un-awaited sql queries.');
    }
    let begin = 'BEGIN';
    if (options.isolationLevel) {
      const level = ISOLATION_LEVELS[options.isolationLevel];
      if (!level) throw new Error(`Unsupported isolation level: ${options.isolationLevel}`);
      begin += ` ISOLATION LEVEL ${level}`;
    }
    if (options.readOnly) begin += ' READ ONLY';

    const client = await pool.connect();
    try {
      await client.query(begin);
      const results = [];
      for (const item of list) {
        const { text, values } = item[QUERY];
        results.push((await client.query(text, values)).rows);
      }
      await client.query('COMMIT');
      return results;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // The original failure is the one worth reporting.
      }
      throw error;
    } finally {
      client.release();
    }
  };

  sql.pool = pool;
  return sql;
}
