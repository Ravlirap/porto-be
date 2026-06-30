require("dotenv").config();
const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET || "portfolio_secret_dev_change_in_prod";

// ── Verifikasi JWT token ─────────────────────────────────────
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer "))
    return res.status(401).json({ message: "Token tidak ada. Silakan login." });

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded; // { id, email, role, iat, exp }
    next();
  } catch (err) {
    if (err.name === "TokenExpiredError")
      return res.status(401).json({ message: "Token expired. Silakan login ulang." });
    return res.status(401).json({ message: "Token tidak valid." });
  }
};

// ── Guard: hanya role 'admin' yang bisa akses ────────────────
const adminOnly = (req, res, next) => {
  if (req.user?.role !== "admin")
    return res.status(403).json({ message: "Akses ditolak. Hanya admin yang diizinkan." });
  next();
};

module.exports = { authenticate, adminOnly };