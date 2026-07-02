-- ════════════════════════════════════════════════════════════════════════════
--  MIGRATION: Database Index Optimization
--  Tujuan: Mempercepat query pencarian (ILIKE), filter, dan sorting
--
--  Jalankan sekali di PostgreSQL:
--    psql -U postgres -d portfolio_db -f src/migrations/add_indexes.sql
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Aktifkan ekstensi pg_trgm (sekali seumur hidup DB) ────────────────────
--  pg_trgm memungkinkan PostgreSQL membuat GIN/GIST index untuk pencarian
--  ILIKE / LIKE tanpa tanda % di awal, jauh lebih cepat daripada sequential scan.
--  Ekstensi ini sudah tersedia bawaan di PostgreSQL 9.1+ tanpa instalasi tambahan.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ════════════════════════════════════════════════════════════════════════════
--  TABLE: users
-- ════════════════════════════════════════════════════════════════════════════

-- Index untuk ORDER BY created_at DESC (digunakan di getUsers & getStats)
-- B-Tree DESC sangat efisien untuk LIMIT/OFFSET pagination
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_created_at_desc
  ON users (created_at DESC);

-- Index untuk filter WHERE role = $1 (digunakan di getUsers & getStats CTE)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_role
  ON users (role);

-- Index untuk filter WHERE is_active = $1 (digunakan di getUsers & getStats CTE)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_is_active
  ON users (is_active);

-- Index komposit untuk filter kombinasi role + is_active (query paling umum di admin panel)
-- PostgreSQL memilih index ini jika kedua kolom ada di WHERE clause
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_role_is_active
  ON users (role, is_active);

-- GIN index untuk pencarian ILIKE pada kolom name
-- Dengan pg_trgm, ini mengubah ILIKE '%search%' dari sequential scan (O(n))
-- menjadi index scan (O(log n)) — perbedaan dramatis untuk jutaan baris
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_name_trgm
  ON users USING GIN (name gin_trgm_ops);

-- GIN index untuk pencarian ILIKE pada kolom email
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_email_trgm
  ON users USING GIN (email gin_trgm_ops);

-- ⭐ GIN index GABUNGAN name + email untuk pencarian cepat di kedua kolom sekaligus.
-- Menggantikan pola (name ILIKE $1 OR email ILIKE $1) yang membutuhkan dua index scan
-- terpisah + BitmapOr — lambat untuk dataset besar.
-- Dengan index ini, pencarian menjadi ekspresi tunggal: (name || ' ' || email) ILIKE $1
-- dan PostgreSQL hanya memerlukan satu GIN scan, jauh lebih efisien.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_name_email_trgm
  ON users USING GIN (((name || ' ' || email)) gin_trgm_ops);

-- Index partial untuk query recent_stats (WHERE created_at >= NOW() - INTERVAL '30 days')
-- Catatan: Partial index tidak bisa memakai kondisi dinamis, tapi B-Tree pada
-- created_at sudah cukup untuk range scan — PostgreSQL otomatis memilihnya.
-- (idx_users_created_at_desc di atas sudah mencakup kebutuhan ini)

-- ════════════════════════════════════════════════════════════════════════════
--  TABLE: projects
-- ════════════════════════════════════════════════════════════════════════════

-- Index untuk ORDER BY created_at DESC (digunakan di getProjects)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_projects_created_at_desc
  ON projects (created_at DESC);

-- Index untuk filter WHERE status = $1
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_projects_status
  ON projects (status);

-- GIN index untuk pencarian ILIKE pada kolom title
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_projects_title_trgm
  ON projects USING GIN (title gin_trgm_ops);

-- Index komposit: status + created_at — berguna saat filter status DAN sort by date
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_projects_status_created_at
  ON projects (status, created_at DESC);

-- ════════════════════════════════════════════════════════════════════════════
--  VERIFIKASI: Cek semua index sudah terbuat
-- ════════════════════════════════════════════════════════════════════════════
SELECT
  schemaname,
  tablename,
  indexname,
  indexdef
FROM pg_indexes
WHERE tablename IN ('users', 'projects')
  AND schemaname = 'public'
ORDER BY tablename, indexname;
