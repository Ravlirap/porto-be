const { Pool } = require("pg");

const pool = new Pool({
  user: "postgres",
  host: "localhost",
  database: "portfolio_db",
  password: "ravli123",
  port: 5432,
});

module.exports = pool;