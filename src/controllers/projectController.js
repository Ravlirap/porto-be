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

    // [OPTIMASI]: Gabungkan COUNT + SELECT dalam SATU query menggunakan window function.
    // Sebelumnya: 2 round-trip DB → planner scan tabel 2x
    // Sesudah   : 1 round-trip DB → planner scan tabel 1x, total_count dibawa serta
    //             via COUNT(*) OVER() tanpa GROUP BY (window function tidak mengubah baris)
    //
    // Catatan: Window function COUNT(*) OVER() berjalan SETELAH filter WHERE,
    // sehingga hasilnya akurat sama persis dengan COUNT query terpisah.
    const dataParams = [...params, limit, offset];
    const dataResult = await pool.query(
      `SELECT
         id, title, tag, description, tech_stack,
         github_url, status, stars, created_at,
         COUNT(*) OVER() AS total_count
       FROM projects
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT  $${dataParams.length - 1}
       OFFSET $${dataParams.length}`,
      dataParams,
    );

    // Jika tidak ada data, total = 0
    const totalData  = dataResult.rows.length > 0
      ? parseInt(dataResult.rows[0].total_count)
      : 0;
    const totalPages = Math.ceil(totalData / limit);

    // Hapus kolom total_count dari setiap baris sebelum dikirim ke klien
    const data = dataResult.rows.map(({ total_count, ...rest }) => rest);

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