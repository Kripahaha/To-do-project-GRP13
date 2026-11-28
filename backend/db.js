import knex from 'knex';
import pg from 'pg';
import 'dotenv/config';

// Return DATE columns as plain YYYY-MM-DD strings
pg.types.setTypeParser(1082, (value) => value);

// Support both cloud and local PostgreSQL
const connection = process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: true },
    }
  : {
      host: process.env.DB_HOST,
      port: process.env.DB_PORT,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
    };

const db = knex({
  client: 'pg',
  connection,
});

export default db;