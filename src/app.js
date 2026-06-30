require("dotenv").config();
const express      = require("express");
const cors         = require("cors");

const projectRoutes = require("./routes/projectRoutes");
const authRoutes    = require("./routes/authRoutes");
const adminRoutes   = require("./routes/adminRoutes");

const app = express();

// ── KONFIGURASI CORS ──────────────────────────────────────────
app.use(cors({
  origin: function (origin, callback) {
    // Izinkan request tanpa origin (misal dari Postman, curl, atau mobile app)
    if (!origin) {
      return callback(null, true);
    }

    // Izinkan localhost (development)
    if (/^http:\/\/localhost(:\d+)?$/.test(origin)) {
      return callback(null, true);
    }

    // Izinkan semua subdomain dari trycloudflare.com (tunnel publik)
    if (/\.trycloudflare\.com$/.test(origin)) {
      return callback(null, true);
    }

    // Jika tidak ada yang cocok, tolak
    callback(new Error("CORS: origin tidak diizinkan"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));

app.use(express.json());

// ── Health check ─────────────────────────────────────────────
app.get("/", (req, res) => {
  res.json({ message: "Portfolio Backend Running ✅", version: "2.0.0" });
});

// ── Routes ───────────────────────────────────────────────────
app.use("/api/projects", projectRoutes);
app.use("/api/auth",     authRoutes);
app.use("/api/admin",    adminRoutes);

// ── 404 handler ──────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.method} ${req.path} tidak ditemukan.` });
});

module.exports = app;