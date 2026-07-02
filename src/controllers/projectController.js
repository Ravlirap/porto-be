const pool = require("../config/db");

// ─── GET /api/projects ────────────────────────────────────────────────────────
//
// Query params:
//   page    : halaman sekarang (default 1)
//   limit   : jumlah data per halaman (default 9, max 50)
//   status  : filter by status ("active" | "archived" | "in_progress")
//   search  : filter by title (ILIKE)
//
// Response:
//   { data, meta: { page, limit, totalData, totalPages, hasNextPage, hasPrevPage } }

const getProjects = async (req, res) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    const limit  = Math.min(50, Math.max(1, parseInt(req.query.limit) || 9));
    const offset = (page - 1) * limit;

    const { status, search } = req.query;

    // ── Build WHERE clause dinamis ──
    const conditions = [];
    const params     = [];

    if (status && ["active", "archived", "in_progress"].includes(status)) {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }

    if (search && search.trim() !== "") {
      params.push(`%${search.trim()}%`);
      conditions.push(`title ILIKE $${params.length}`);
    }

    const whereClause = conditions.length > 0
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    // [OPTIMASI v2]: Early-exit jika tidak ada data yang cocok.
    // 1. Jalankan count terlebih dahulu (sangat cepat dengan index).
    // 2. Jika count = 0, skip data query sepenuhnya → respons instan ~5ms.
    // 3. Jika ada hasil, baru ambil data secara terpisah.
    const countResult = await pool.query(
      `SELECT COUNT(*)::BIGINT AS count
       FROM projects
       ${whereClause}`,
      params
    );
    const totalData = parseInt(countResult.rows[0]?.count || 0);

    let data = [];
    if (totalData > 0) {
      const dataParams = [...params, limit, offset];
      const dataResult = await pool.query(
        `SELECT
           id, title, tag, description, tech_stack,
           github_url, status, stars, created_at
         FROM projects
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT  $${dataParams.length - 1}
         OFFSET $${dataParams.length}`,
        dataParams
      );
      data = dataResult.rows;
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
  } catch (error) {
    console.error("getProjects error:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

module.exports = { getProjects };