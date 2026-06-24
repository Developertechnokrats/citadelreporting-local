// src/server.js
require("dotenv").config();
const express = require("express");
const path    = require("path");
const db      = require("./db");   // initialises connection pool

const app = express();

app.use(express.json({ limit: "50mb" }));
app.use(express.static(path.join(__dirname, "../public")));

// ── API routes ────────────────────────────────────────────────
app.use("/webhook",  require("./routes/webhook"));
app.use("/api",      require("./routes/dashboard"));
app.use("/api",      require("./routes/jobDetail"));
app.use("/api",      require("./routes/regionReport"));
app.use("/api",      require("./routes/importCsv"));
app.use("/api",      require("./routes/undoImport"));

// ── Catch-all: serve the SPA ──────────────────────────────────
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "../public/index.html"));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✓ Citadel Dashboard running on http://localhost:${PORT}`);
});
