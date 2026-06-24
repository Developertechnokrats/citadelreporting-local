// src/routes/jobDetail.js
const express = require("express");
const router  = express.Router();
const db      = require("../db");

router.get("/job-detail", async (req, res) => {
  const { tracktik_post_id } = req.query;
  if (!tracktik_post_id) return res.status(400).json({ error: "tracktik_post_id required" });

  try {
    const [[job]] = await db.query(
      "SELECT * FROM job_requisitions WHERE tracktik_post_id = ?",
      [tracktik_post_id]
    );
    if (!job) return res.status(404).json({ error: "Job not found" });

    const [cycles] = await db.query(
      "SELECT * FROM job_cycles WHERE tracktik_post_id = ? ORDER BY cycle_number ASC",
      [tracktik_post_id]
    );

    const [history] = await db.query(
      "SELECT id, status, cycle_number, recorded_at FROM job_status_history WHERE tracktik_post_id = ? ORDER BY recorded_at ASC",
      [tracktik_post_id]
    );

    res.json({ job, cycles: cycles.map(c=>({...c, is_open:!!c.is_open})), history });
  } catch (err) {
    console.error("[Job Detail Error]", err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
