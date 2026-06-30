const pool = require("../config/db");

// ─── 1. MEKANISME CACHE LOKAL (MEMORI NODE.JS) ───
// Menyimpan data statistik di RAM server agar tidak menyentuh database terus-menerus
let statsCache = null;
let cacheExpiration = 0;
const CACHE_DURATION = 5 * 60 * 1000; // Cache valid selama 5 menit

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/stats
//  TARGET PERFORMA: < 10ms setelah request pertama
// ─────────────────────────────────────────────────────────────
const getStats = async (req, res) => {
  try {
    const now = Date.now();

    // Jika data di cache masih ada dan belum expired, langsung return instan (< 1ms)
    if (statsCache && now < cacheExpiration) {
      return res.status(200).json(statsCache);
    }

    // [OPTIMASI]: Menggunakan sub-query berbasis indeks rentang waktu untuk FILTER tanggal
    // Ini menghentikan PostgreSQL agar tidak menyisir seluruh 1 juta baris data dari awal
    const result = await pool.query(`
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
        WHERE created_at >= NOW() - INTERVAL '30 days' -- Memicu index scan pada created_at
      )
      SELECT * FROM stats_summary, recent_stats
    `);

    // [OPTIMASI]: Query grafik bulanan memanfaatkan subset data 12 bulan terakhir secara eksplisit
    const monthlyResult = await pool.query(`
      SELECT
        TO_CHAR(month_date, 'Mon YYYY') AS month,
        month_date,
        COUNT(*)                        AS count
      FROM (
        SELECT DATE_TRUNC('month', created_at) AS month_date 
        FROM users 
        WHERE created_at >= NOW() - INTERVAL '12 months' -- Teroptimasi indeks
      ) sub
      GROUP BY month_date
      ORDER BY month_date ASC
    `);

    // Simpan hasil komputasi berat ke dalam memori
    statsCache = {
      stats:   result.rows[0],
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

    if (role && ["admin","editor","user"].includes(role)) {
      params.push(role);
      conditions.push(`role = $${params.length}`);
    }

    if (is_active !== undefined && is_active !== "") {
      params.push(is_active === "true");
      conditions.push(`is_active = $${params.length}`);
    }

    if (search && search.trim() !== "") {
      // [OPTIMASI]: Hindari LOWER(column) LIKE karena merusak fungsionalitas B-Tree index standar.
      // Cukup bersihkan string input di Node.js, dan gunakan ILIKE langsung pada kolom.
      params.push(`%${search.trim().toLowerCase()}%`);
      const pIdx = params.length;
      conditions.push(`(name ILIKE $${pIdx} OR email ILIKE $${pIdx})`);
    }

    const whereClause = conditions.length > 0
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    // ── COUNT OPTIMIZATION ──
    let totalData;
    if (conditions.length === 0) {
      // Menggunakan estimasi metadata internal PostgreSQL untuk 1 juta data (< 1ms)
      const estResult = await pool.query(`
        SELECT reltuples::BIGINT AS count
        FROM pg_class
        WHERE relname = 'users'
      `);
      totalData = parseInt(estResult.rows[0]?.count || 0);
    } else {
      const countResult = await pool.query(
        `SELECT COUNT(*) FROM users ${whereClause}`, params
      );
      totalData = parseInt(countResult.rows[0].count);
    }

    const totalPages = Math.ceil(totalData / limit);

    // ── FETCH DATA WITH ACCELERATED INDEX SCAN ──
    const dataParams = [...params, limit, offset];
    
    // [OPTIMASI FIX]: Memperbaiki urutan indeks parameter array pada LIMIT dan OFFSET ($length - 1 & $length)
    const dataResult = await pool.query(`
      SELECT id, name, email, role, is_active, avatar_url, created_at
      FROM users
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT  $${dataParams.length - 1}
      OFFSET $${dataParams.length}
    `, dataParams);

    res.status(200).json({
      data: dataResult.rows,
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

module.exports = { getStats, getUsers };