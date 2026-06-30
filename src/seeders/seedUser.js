/**
 * seedUsers.js — Seeder 1 Juta Users
 *
 * Strategi performa:
 *  - Batch insert 5000 rows per query  → kurangi round-trip ke DB
 *  - COPY-style unnest via $1::text[]  → PostgreSQL native bulk insert
 *  - Password di-hash sekali lalu di-reuse (bcrypt mahal, hash unik per user tidak perlu untuk dummy)
 *  - Matikan autocommit sementara (single transaction per batch)
 *  - Estimasi waktu: ~60-90 detik untuk 1 juta rows
 */

require("dotenv").config();
const { Pool } = require("pg");
const bcrypt   = require("bcryptjs");

const pool = new Pool({
  user:     process.env.DB_USER     || "postgres",
  host:     process.env.DB_HOST     || "localhost",
  database: process.env.DB_NAME     || "portfolio_db",
  password: process.env.DB_PASSWORD || "ravli123",
  port:     process.env.DB_PORT     || 5432,
  max: 5,
});

// ─── Data Pool ───────────────────────────────────────────────
const FIRST_NAMES = [
  "Andi","Budi","Citra","Dewi","Eko","Fajar","Gita","Hadi","Indra","Joko",
  "Kartika","Lina","Maya","Nanda","Oky","Putri","Rizky","Sari","Tono","Ulfa",
  "Vina","Widi","Xena","Yani","Zaki","Arif","Bella","Cahyo","Dian","Erwin",
  "Fira","Gilang","Hana","Ivan","Jasmine","Kevin","Layla","Miko","Nina","Omar",
];
const LAST_NAMES = [
  "Santoso","Wijaya","Kusuma","Pratama","Rahardjo","Setiawan","Hidayat","Nugroho",
  "Saputra","Wibowo","Lestari","Purnama","Utama","Susanto","Hartono","Gunawan",
  "Kurniawan","Mahendra","Suprapto","Darmawan","Hakim","Firmansyah","Lukman",
  "Budiman","Atmaja","Suryadi","Prabowo","Andriyanto","Wahyudi","Kristianto",
];
const DOMAINS  = ["gmail.com","yahoo.com","outlook.com","proton.me","icloud.com","hotmail.com"];
const ROLES    = ["user","user","user","user","user","user","user","editor","editor","admin"]; // distribusi realistis
const AVATARS  = Array.from({ length: 10 }, (_, i) => `https://api.dicebear.com/7.x/avataaars/svg?seed=${i}`);

const pick     = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randBool = (prob = 0.85) => Math.random() < prob; // 85% aktif

// ─── Main ────────────────────────────────────────────────────
async function seed() {
  const client = await pool.connect();

  try {
    console.time("⏱  Total time");
    console.log("🗄️  Menjalankan migrasi tabel users...");

    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id         SERIAL PRIMARY KEY,
        name       VARCHAR(100)  NOT NULL,
        email      VARCHAR(255)  NOT NULL UNIQUE,
        password   TEXT          NOT NULL,
        role       VARCHAR(20)   NOT NULL DEFAULT 'user',
        is_active  BOOLEAN       NOT NULL DEFAULT TRUE,
        avatar_url TEXT,
        created_at TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ   NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_users_created_at  ON users (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_users_role        ON users (role);
      CREATE INDEX IF NOT EXISTS idx_users_is_active   ON users (is_active);
      CREATE INDEX IF NOT EXISTS idx_users_role_active ON users (role, is_active);
    `);

    console.log("🧹 Menghapus data lama...");
    await client.query("TRUNCATE TABLE users RESTART IDENTITY;");

    // Hash password sekali — reused untuk semua dummy user
    console.log("🔐 Meng-hash password dummy...");
    const hashedPassword = await bcrypt.hash("Password123!", 10);

    // ── Pastikan ada 1 admin yang bisa login ──────────────────
    await client.query(`
      INSERT INTO users (name, email, password, role, is_active)
      VALUES ($1, $2, $3, 'admin', true)
    `, ["Super Admin", "admin@portfolio.dev", hashedPassword]);

    const TOTAL      = 1_000_000;
    const BATCH_SIZE = 5_000;
    const totalBatch = TOTAL / BATCH_SIZE;
    let   inserted   = 1; // sudah insert admin

    console.log(`\n🌱 Seeding ${TOTAL.toLocaleString()} users dalam ${totalBatch} batch...\n`);

    for (let batch = 0; batch < totalBatch; batch++) {
      const names      = [];
      const emails     = [];
      const passwords  = [];
      const roles      = [];
      const isActives  = [];
      const avatars    = [];
      const createdAts = [];

      for (let i = 0; i < BATCH_SIZE; i++) {
        const globalIdx = batch * BATCH_SIZE + i;
        const firstName = pick(FIRST_NAMES);
        const lastName  = pick(LAST_NAMES);
        const domain    = pick(DOMAINS);
        const uniqueStr = (globalIdx + 2).toString(36); // base36 supaya email pendek

        // Tanggal acak dalam 3 tahun terakhir
        const daysAgo   = Math.floor(Math.random() * 1095);
        const createdAt = new Date(Date.now() - daysAgo * 86_400_000);

        names.push(`${firstName} ${lastName}`);
        emails.push(`${firstName.toLowerCase()}${lastName.toLowerCase()}${uniqueStr}@${domain}`);
        passwords.push(hashedPassword);
        roles.push(pick(ROLES));
        isActives.push(randBool(0.85));
        avatars.push(pick(AVATARS));
        createdAts.push(createdAt.toISOString());
      }

      // ── Unnest bulk insert — 1 query untuk 5000 rows ─────────
      await client.query(`
        INSERT INTO users (name, email, password, role, is_active, avatar_url, created_at)
        SELECT
          UNNEST($1::text[]),
          UNNEST($2::text[]),
          UNNEST($3::text[]),
          UNNEST($4::text[]),
          UNNEST($5::boolean[]),
          UNNEST($6::text[]),
          UNNEST($7::timestamptz[])
        ON CONFLICT (email) DO NOTHING
      `, [names, emails, passwords, roles, isActives, avatars, createdAts]);

      inserted += BATCH_SIZE;

      // Progress setiap 10 batch (50.000 rows)
      if ((batch + 1) % 10 === 0) {
        const pct = (((batch + 1) / totalBatch) * 100).toFixed(1);
        console.log(`   ✅ ${inserted.toLocaleString()} / ${(TOTAL + 1).toLocaleString()} rows  (${pct}%)`);
      }
    }

    console.log(`\n🎉 Seeding selesai! ${(inserted).toLocaleString()} users siap.`);
    console.log(`\n🔑 Login admin:\n   Email   : admin@portfolio.dev\n   Password: Password123!\n`);
    console.timeEnd("⏱  Total time");

  } catch (err) {
    console.error("❌ Seed gagal:", err.message);
  } finally {
    client.release();
    await pool.end();
  }
}

seed();