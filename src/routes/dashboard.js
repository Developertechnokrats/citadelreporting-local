// src/routes/dashboard.js
const express = require("express");
const router  = express.Router();
const db      = require("../db");

router.get("/dashboard-data", async (req, res) => {
  const {
    tracktik_post_id, tracktik_site_id, status,
    region, city, hiring_manager, officer_type,
    date_from, date_to,
    page = "1", per_page = "50",
  } = req.query;

  const pageNum = Math.max(1, parseInt(page));
  const limit   = Math.min(100, Math.max(1, parseInt(per_page)));
  const offset  = (pageNum - 1) * limit;

  try {
    // ── Build WHERE clause ──────────────────────────────────
    const where  = ["1=1"];
    const params = [];

    if (tracktik_post_id) { where.push("c.tracktik_post_id LIKE ?"); params.push(`%${tracktik_post_id.trim()}%`); }
    if (tracktik_site_id) { where.push("j.tracktik_site_id LIKE ?"); params.push(`%${tracktik_site_id.trim()}%`); }
    if (status)           { where.push("j.current_status = ?");       params.push(status.toLowerCase()); }
    if (region)           { where.push("j.region LIKE ?");            params.push(`%${region}%`); }
    if (city)             { where.push("j.city_of_site_location LIKE ?"); params.push(`%${city}%`); }
    if (hiring_manager)   { where.push("j.hiring_manager LIKE ?");    params.push(`%${hiring_manager}%`); }
    if (officer_type)     { where.push("j.officer_type LIKE ?");       params.push(`%${officer_type}%`); }
    if (date_from)        { where.push("c.opened_at >= ?");            params.push(new Date(date_from)); }
    if (date_to)          { const d = new Date(date_to); d.setHours(23,59,59,999); where.push("c.opened_at <= ?"); params.push(d); }

    const whereSQL = where.join(" AND ");

    // ── Paginated cycles ────────────────────────────────────
    const [cycles] = await db.query(
      `SELECT c.*,
              j.tracktik_post_id   AS j_tracktik_post_id,
              j.ghl_id,
              j.site_name_position_shift,
              j.region,
              j.city_of_site_location,
              j.state_of_site_location,
              j.hiring_manager,
              j.officer_type,
              j.employment_status,
              j.schedule,
              j.position_start_date,
              j.current_status,
              j.total_cycles,
              j.advertised_pay_rate,
              j.industry,
              j.hr_approval_status,
              j.tracktik_site_id,
              j.zip_code_of_site,
              j.interview_calendar,
              j.interview_type,
              j.applicant_radius,
              j.applicant_stack_status,
              j.disqualifying_questions,
              j.position_specific_requirements,
              j.preferred_screening_questions,
              j.serviceable_zip_code,
              j.tier1_zip_codes,
              j.tier2_zip_codes,
              j.tier3_zip_codes,
              j.in_person_interview_address,
              j.job_duties,
              j.other_preferences,
              j.first_seen_at
       FROM job_cycles c
       INNER JOIN job_requisitions j ON j.tracktik_post_id = c.tracktik_post_id
       WHERE ${whereSQL}
       ORDER BY c.opened_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    // ── Total count ─────────────────────────────────────────
    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total
       FROM job_cycles c
       INNER JOIN job_requisitions j ON j.tracktik_post_id = c.tracktik_post_id
       WHERE ${whereSQL}`,
      params
    );

    // ── Summary stats (same filters) ────────────────────────
    const [statsRows] = await db.query(
      `SELECT c.days_to_hire, j.tracktik_post_id, j.current_status
       FROM job_cycles c
       INNER JOIN job_requisitions j ON j.tracktik_post_id = c.tracktik_post_id
       WHERE ${whereSQL}`,
      params
    );

    const jobMap = new Map();
    for (const r of statsRows) {
      if (!jobMap.has(r.tracktik_post_id)) jobMap.set(r.tracktik_post_id, r.current_status);
    }
    const filledDays = statsRows.filter(r => r.days_to_hire !== null).map(r => parseFloat(r.days_to_hire));
    const avgDays = filledDays.length ? parseFloat((filledDays.reduce((a,b)=>a+b,0)/filledDays.length).toFixed(1)) : 0;

    // ── Filter options (always global) ─────────────────────
    const [filterRows] = await db.query(
      "SELECT region, city_of_site_location, hiring_manager, officer_type, current_status, tracktik_site_id FROM job_requisitions"
    );
    const unique = (key) => [...new Set(filterRows.map(r=>r[key]).filter(Boolean))].sort();

    // ── Shape cycle rows for frontend ───────────────────────
    const shapedCycles = cycles.map(c => ({
      id:               c.id,
      tracktik_post_id: c.tracktik_post_id,
      cycle_number:     c.cycle_number,
      opened_at:        c.opened_at,
      closed_at:        c.closed_at,
      days_to_hire:     c.days_to_hire,
      pct_time_to_hire: c.pct_time_to_hire,
      is_open:          !!c.is_open,
      job_requisitions: {
        tracktik_post_id:              c.j_tracktik_post_id,
        ghl_id:                        c.ghl_id,
        site_name_position_shift:      c.site_name_position_shift,
        region:                        c.region,
        city_of_site_location:         c.city_of_site_location,
        state_of_site_location:        c.state_of_site_location,
        hiring_manager:                c.hiring_manager,
        officer_type:                  c.officer_type,
        employment_status:             c.employment_status,
        schedule:                      c.schedule,
        position_start_date:           c.position_start_date,
        current_status:                c.current_status,
        total_cycles:                  c.total_cycles,
        advertised_pay_rate:           c.advertised_pay_rate,
        industry:                      c.industry,
        hr_approval_status:            c.hr_approval_status,
        tracktik_site_id:              c.tracktik_site_id,
        zip_code_of_site:              c.zip_code_of_site,
        interview_calendar:            c.interview_calendar,
        interview_type:                c.interview_type,
        applicant_radius:              c.applicant_radius,
        applicant_stack_status:        c.applicant_stack_status,
        disqualifying_questions:       c.disqualifying_questions,
        position_specific_requirements:c.position_specific_requirements,
        preferred_screening_questions: c.preferred_screening_questions,
        serviceable_zip_code:          c.serviceable_zip_code,
        tier1_zip_codes:               c.tier1_zip_codes,
        tier2_zip_codes:               c.tier2_zip_codes,
        tier3_zip_codes:               c.tier3_zip_codes,
        in_person_interview_address:   c.in_person_interview_address,
        job_duties:                    c.job_duties,
        other_preferences:             c.other_preferences,
        first_seen_at:                 c.first_seen_at,
      },
    }));

    res.json({
      cycles: shapedCycles,
      pagination: {
        page: pageNum,
        per_page: limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
      summary: {
        total_jobs:        jobMap.size,
        open_jobs:         [...jobMap.values()].filter(s => s === "open").length,
        total_cycles:      statsRows.length,
        avg_days_to_hire:  avgDays,
      },
      filter_options: {
        regions:           unique("region"),
        cities:            unique("city_of_site_location"),
        hiring_managers:   unique("hiring_manager"),
        officer_types:     unique("officer_type"),
        tracktik_site_ids: unique("tracktik_site_id"),
      },
    });

  } catch (err) {
    console.error("[Dashboard Error]", err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
