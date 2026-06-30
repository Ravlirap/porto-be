const express    = require("express");
const router     = express.Router();
const { getProjects } = require("../controllers/projectController");

// GET /api/projects?page=1&limit=9&status=active&search=devdeploy
router.get("/", getProjects);

module.exports = router;