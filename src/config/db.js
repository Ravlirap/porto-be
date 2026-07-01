require("dotenv").config();
const { Pool } = require("pg");

// ─── KONEKSI POOL TEROPTIMASI ─────────────────────────────────────────────────
// max           : batas koneksi aktif sekaligus (default pg = 10, terlalu kecil)
// idleTimeout   : tutup koneksi idle setelah 30 detik agar tidak boros resource
// connectionTimeout : lempar error jika gagal dapat koneksi dalam 3 detik
// statement_timeout : bunuh query yang berjalan lebih dari 8 detik (anti-runaway)
const pool = new Pool({
  user:                   process.env.DB_USER     || "postgres",
  host:                   process.env.DB_HOST     || "localhost",
  database:               process.env.DB_NAME     || "portfolio_db",
  password:               process.env.DB_PASSWORD || "ravli123",
  port:                   parseInt(process.env.DB_PORT) || 5432,

  // Pool sizing
  max:                    parseInt(process.env.DB_POOL_MAX)  || 20,   // maks 20 koneksi simultan
  min:                    parseInt(process.env.DB_POOL_MIN)  || 2,    // selalu sedia 2 koneksi hangat
  idleTimeoutMillis:      30_000,   // tutup koneksi idle setelah 30 detik
  connectionTimeoutMillis: 3_000,   // gagal cepat jika pool penuh
  allowExitOnIdle:        true,     // izinkan Node.js exit jika pool kosong

  // Batas waktu query di level driver (mencegah query lambat memblokir pool)
  statement_timeout:      8_000,    // 8 detik max per query
  query_timeout:          8_000,
});

// ── Event listener error ─────────────────────────────────────
pool.on("error", (err) => {
  console.error("Unexpected DB pool error:", err.message);
});

// ── Warm-up: buka koneksi awal agar request pertama tidak lambat ──
pool.connect()
  .then((client) => {
    client.release();
    console.log("✅ DB Pool connected & warmed up");
  })
  .catch((err) => console.error("❌ DB warm-up failed:", err.message));

module.exports = pool;