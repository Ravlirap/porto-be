const express  = require("express");
const router   = express.Router();
const { getStats, getUsers } = require("../controllers/adminController");
const { authenticate, adminOnly } = require("../middleware/authMiddleware");

// Semua route admin butuh: login + role admin
router.use(authenticate, adminOnly);

// GET /api/admin/stats
router.get("/stats", getStats);

// GET /api/admin/users?page=1&limit=20&search=andi&role=user&is_active=true
router.get("/users", getUsers);

module.exports = router;