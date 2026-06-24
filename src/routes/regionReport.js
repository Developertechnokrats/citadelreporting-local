// src/routes/regionReport.js
const express = require("express");
const router  = express.Router();
const db      = require("../db");

router.get("/region-report", async (req, res) => {
  const { region, date_from, date_to } = req.query;

  if (!region || !date_from || !date_to) {
    return res.status(400).json({ error: "region, date_from and date_to are required" });
  }

  try {
    const from = new Date(date_from + "T00:00:00Z");
    const to   = new Date(date_to   + "T23:59:59Z");

    const [cycles] = await db.query(
      `SELECT c.tracktik_post_id, c.cycle_number, c.opened_at, c.closed_at,
              c.days_to_hire, c.pct_time_to_hire,
              j.site_name_position_shift, j.hiring_manager,
              j.officer_type, j.current_status
       FROM job_cycles c
       INNER JOIN job_requisitions j ON j.tracktik_post_id = c.tracktik_post_id
       WHERE j.region LIKE ?
         AND c.days_to_hire IS NOT NULL
         AND c.opened_at >= ?
         AND c.closed_at <= ?
       ORDER BY c.opened_at ASC`,
      [`%${region}%`, from, to]
    );

    const totalDays = cycles.reduce((s,c) => s + parseFloat(c.days_to_hire||0), 0);
    const avgDays   = cycles.length ? parseFloat((totalDays/cycles.length).toFixed(2)) : 0;
    const totalPct  = cycles.reduce((s,c) => s + parseFloat(c.pct_time_to_hire||0), 0);
    const avgPct    = cycles.length ? parseFloat((totalPct/cycles.length).toFixed(2)) : 0;

    res.json({
      region, date_from, date_to,
      summary: {
        total_cycles:         cycles.length,
        accumulated_days:     parseFloat(totalDays.toFixed(2)),
        avg_days_to_hire:     avgDays,
        avg_pct_time_to_hire: avgPct,
      },
      cycles,
    });
  } catch (err) {
    console.error("[Region Report Error]", err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
