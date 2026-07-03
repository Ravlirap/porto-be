-- ════════════════════════════════════════════════════════════════════════════
--  MIGRATION: Drop Unused Email Search Indexes
--  Tujuan: Menghapus index GIN untuk email yang sudah tidak dipakai lagi,
--          karena fitur pencarian admin sekarang hanya mencari berdasarkan `name`.
--
--  Jalankan sekali di PostgreSQL:
--    psql -U postgres -d portfolio_db -f src/migrations/drop_email_search_indexes.sql
-- ════════════════════════════════════════════════════════════════════════════

-- Index untuk ILIKE pada kolom email saja — sudah tidak dipakai
DROP INDEX CONCURRENTLY IF EXISTS idx_users_email_trgm;

-- Index gabungan (name || ' ' || email) — sudah tidak dipakai
-- karena query sekarang hanya menggunakan `name ILIKE $1`
DROP INDEX CONCURRENTLY IF EXISTS idx_users_name_email_trgm;

-- ════════════════════════════════════════════════════════════════════════════
--  VERIFIKASI: Pastikan kedua index di atas sudah tidak ada,
--  dan idx_users_name_trgm masih ada (karena masih dipakai untuk search by name)
-- ════════════════════════════════════════════════════════════════════════════
SELECT
  indexname,
  indexdef
FROM pg_indexes
WHERE tablename = 'users'
  AND schemaname = 'public'
ORDER BY indexname;