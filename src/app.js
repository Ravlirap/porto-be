const express = require("express");
const cors = require("cors");
const projectRoutes = require("./routes/projectRoutes");

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({
    message: "Backend Portfolio Running",
  });
});

app.use("/api/projects", projectRoutes);
module.exports = app;