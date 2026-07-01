const pool = require("../config/db");

// ─── 1. MEKANISME CACHE LOKAL (MEMORI NODE.JS) ───────────────────────────────
// Menyimpan data statistik di RAM server agar tidak menyentuh database terus-menerus
let statsCache      = null;
let cacheExpiration = 0;
const CACHE_DURATION = 5 * 60 * 1000; // Cache valid selama 5 menit

// Helper: invalidasi cache (dipanggil jika ada operasi tulis di masa depan)
const invalidateStatsCache = () => {
  statsCache      = null;
  cacheExpiration = 0;
};

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/stats
//  TARGET PERFORMA: < 10ms setelah request pertama (cache hit)
// ─────────────────────────────────────────────────────────────
const getStats = async (req, res) => {
  try {
    const now = Date.now();

    // Jika data di cache masih ada dan belum expired, langsung return instan (< 1ms)
    if (statsCache && now < cacheExpiration) {
      return res.status(200).json(statsCache);
    }

    // [OPTIMASI]: Jalankan query stats_summary + monthly SECARA PARALEL dengan Promise.all
    // Sebelumnya: 2 query dijalankan berurutan (menunggu query 1 selesai sebelum query 2 mulai)
    // Sesudah   : 2 query berjalan BERSAMAAN di koneksi berbeda dari pool → total waktu
    //             = max(t_query1, t_query2) bukan t_query1 + t_query2
    const [statsResult, monthlyResult] = await Promise.all([
      pool.query(`
        WITH stats_summary AS (
          SELECT
            COUNT(*)                                         AS total,
            COUNT(*) FILTER (WHERE is_active = TRUE)         AS active,
            COUNT(*) FILTER (WHERE is_active = FALSE)        AS inactive,
            COUNT(*) FILTER (WHERE role = 'admin')           AS admins,
            COUNT(*) FILTER (WHERE role = 'editor')          AS editors,
            COUNT(*) FILTER (WHERE role = 'user')            AS regular_users
          FROM users
        ),
        recent_stats AS (
          SELECT
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')  AS new_this_week,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days') AS new_this_month
          FROM users
          WHERE created_at >= NOW() - INTERVAL '30 days'
        )
        SELECT * FROM stats_summary, recent_stats
      `),

      pool.query(`
        SELECT
          TO_CHAR(month_date, 'Mon YYYY') AS month,
          month_date,
          COUNT(*)                        AS count
        FROM (
          SELECT DATE_TRUNC('month', created_at) AS month_date
          FROM users
          WHERE created_at >= NOW() - INTERVAL '12 months'
        ) sub
        GROUP BY month_date
        ORDER BY month_date ASC
      `),
    ]);

    // Simpan hasil ke cache
    statsCache = {
      stats:   statsResult.rows[0],
      monthly: monthlyResult.rows,
    };
    cacheExpiration = now + CACHE_DURATION;

    res.status(200).json(statsCache);
  } catch (err) {
    console.error("getStats error:", err.message);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/users
//  TARGET PERFORMA: < 200ms untuk 1 juta data
// ─────────────────────────────────────────────────────────────
const getUsers = async (req, res) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    const limit  = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;
    const { search, role, is_active } = req.query;

    const conditions = [];
    const params     = [];

    if (role && ["admin", "editor", "user"].includes(role)) {
      params.push(role);
      conditions.push(`role = $${params.length}`);
    }

    if (is_active !== undefined && is_active !== "") {
      params.push(is_active === "true");
      conditions.push(`is_active = $${params.length}`);
    }

    if (search && search.trim() !== "") {
      // [OPTIMASI]: Hindari LOWER(column) LIKE karena merusak fungsionalitas B-Tree index standar.
      // Gunakan ILIKE langsung pada kolom — PostgreSQL akan memanfaatkan pg_trgm GIN index
      // jika tersedia (lihat migration: CREATE INDEX … USING GIN (name gin_trgm_ops)).
      params.push(`%${search.trim()}%`);
      const pIdx = params.length;
      conditions.push(`(name ILIKE $${pIdx} OR email ILIKE $${pIdx})`);
    }

    const whereClause = conditions.length > 0
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    // [OPTIMASI]: Gabungkan COUNT + SELECT dalam 1 query menggunakan window function
    // untuk kasus yang ada filter (search/role/is_active).
    // Untuk kasus tanpa filter, gunakan estimasi pg_class (< 1ms) → tetap dipertahankan.
    let totalData;
    let data;

    if (conditions.length === 0) {
      // ── TANPA FILTER: 1 query estimasi + 1 query data (paralel) ──
      const [estResult, dataResult] = await Promise.all([
        // Estimasi metadata internal PostgreSQL untuk 1 juta data (< 1ms)
        pool.query(`
          SELECT reltuples::BIGINT AS count
          FROM pg_class
          WHERE relname = 'users'
        `),
        pool.query(
          `SELECT id, name, email, role, is_active, avatar_url, created_at
           FROM users
           ORDER BY created_at DESC
           LIMIT  $1
           OFFSET $2`,
          [limit, offset]
        ),
      ]);

      totalData = parseInt(estResult.rows[0]?.count || 0);
      data      = dataResult.rows;

    } else {
      // ── ADA FILTER: 1 query dengan window function (hemat 1 round-trip DB) ──
      const dataParams = [...params, limit, offset];
      const dataResult = await pool.query(
        `SELECT
           id, name, email, role, is_active, avatar_url, created_at,
           COUNT(*) OVER() AS total_count
         FROM users
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT  $${dataParams.length - 1}
         OFFSET $${dataParams.length}`,
        dataParams,
      );

      totalData = dataResult.rows.length > 0
        ? parseInt(dataResult.rows[0].total_count)
        : 0;

      // Hapus kolom internal total_count sebelum dikirim ke klien
      data = dataResult.rows.map(({ total_count, ...rest }) => rest);
    }

    const totalPages = Math.ceil(totalData / limit);

    res.status(200).json({
      data,
      meta: {
        page,
        limit,
        totalData,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (err) {
    console.error("getUsers error:", err.message);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

module.exports = { getStats, getUsers, invalidateStatsCache };