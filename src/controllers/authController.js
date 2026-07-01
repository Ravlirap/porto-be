require("dotenv").config();
const bcrypt = require("bcryptjs");
const jwt    = require("jsonwebtoken");
const pool   = require("../config/db");

const JWT_SECRET  = process.env.JWT_SECRET  || "portfolio_secret_dev_change_in_prod";
const JWT_EXPIRES = process.env.JWT_EXPIRES || "7d";

// ── Helper: buat JWT token ───────────────────────────────────
const signToken = (user) =>
  jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES }
  );

// ── Helper: format user response (hapus password) ────────────
const safeUser = (u) => ({
  id:         u.id,
  name:       u.name,
  email:      u.email,
  role:       u.role,
  is_active:  u.is_active,
  avatar_url: u.avatar_url,
  created_at: u.created_at,
});

// ─────────────────────────────────────────────────────────────
//  POST /api/auth/register
// ─────────────────────────────────────────────────────────────
const register = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    // Validasi input
    if (!name || !email || !password)
      return res.status(400).json({ message: "Semua field wajib diisi." });

    if (password.length < 6)
      return res.status(400).json({ message: "Password minimal 6 karakter." });

    // [OPTIMASI]: Hash password + cek duplikat email dilakukan paralel dengan Promise.all
    // bcrypt.hash berjalan di thread pool libuv (non-blocking), jadi aman dijalankan
    // bersamaan dengan query DB tanpa saling menunggu.
    const [hashed, existing] = await Promise.all([
      bcrypt.hash(password, 10),
      pool.query(
        // Hanya ambil 1 kolom (id) — paling murah untuk cek eksistensi
        "SELECT id FROM users WHERE email = $1 LIMIT 1",
        [email.toLowerCase().trim()]
      ),
    ]);

    if (existing.rows.length > 0)
      return res.status(409).json({ message: "Email sudah terdaftar." });

    // Insert + langsung RETURNING data yang dibutuhkan (hindari query SELECT tambahan)
    const result = await pool.query(
      `INSERT INTO users (name, email, password, role)
       VALUES ($1, $2, $3, 'user')
       RETURNING id, name, email, role, is_active, avatar_url, created_at`,
      [name.trim(), email.toLowerCase().trim(), hashed]
    );

    const user  = result.rows[0];
    const token = signToken(user);

    res.status(201).json({ token, user: safeUser(user) });
  } catch (err) {
    console.error("register error:", err.message);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

// ─────────────────────────────────────────────────────────────
//  POST /api/auth/login
// ─────────────────────────────────────────────────────────────
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password)
      return res.status(400).json({ message: "Email dan password wajib diisi." });

    // [OPTIMASI]: Hanya ambil kolom yang benar-benar dibutuhkan.
    // SELECT * mengambil semua kolom termasuk avatar_url (TEXT panjang) dan kolom
    // lain yang tidak diperlukan untuk proses login → lebih banyak data dikirim
    // dari DB ke Node, lebih lambat parsing.
    const result = await pool.query(
      `SELECT id, name, email, role, is_active, avatar_url, created_at, password
       FROM users
       WHERE email = $1
       LIMIT 1`,
      [email.toLowerCase().trim()]
    );
    const user = result.rows[0];

    if (!user)
      return res.status(401).json({ message: "Email atau password salah." });

    if (!user.is_active)
      return res.status(403).json({ message: "Akun ini telah dinonaktifkan." });

    // Verifikasi password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch)
      return res.status(401).json({ message: "Email atau password salah." });

    const token = signToken(user);
    res.status(200).json({ token, user: safeUser(user) });
  } catch (err) {
    console.error("login error:", err.message);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

// ─────────────────────────────────────────────────────────────
//  GET /api/auth/me  (butuh token)
// ─────────────────────────────────────────────────────────────
const me = async (req, res) => {
  try {
    // [OPTIMASI]: Lookup by id (primary key — sudah B-Tree index otomatis di PG)
    // LIMIT 1 memberi sinyal ke planner untuk stop setelah menemukan 1 baris.
    const result = await pool.query(
      `SELECT id, name, email, role, is_active, avatar_url, created_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [req.user.id]
    );
    if (!result.rows[0])
      return res.status(404).json({ message: "User tidak ditemukan." });

    res.status(200).json({ user: result.rows[0] });
  } catch (err) {
    console.error("me error:", err.message);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

module.exports = { register, login, me };