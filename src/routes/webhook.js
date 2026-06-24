// src/routes/webhook.js
const express = require("express");
const router  = express.Router();
const db      = require("../db");

function mapPayload(payload) {
  return {
    tracktik_post_id:              payload["TrackTik Post ID"]           || null,
    ghl_id:                        payload["ID"]                         || null,
    advertised_pay_rate:           payload["Advertised Pay Rate"]        || null,
    applicant_radius:              payload["Applicant Radius"]           || null,
    applicant_stack_status:        payload["Applicant Stack Status"]     || null,
    city_of_site_location:         payload["City of the Site Location"]  || null,
    disqualifying_questions:       payload["Disqualifying Questions"]    || null,
    employment_status:             payload["Employment Status"]          || null,
    hiring_manager:                payload["Hiring Manager"]             || null,
    hr_approval_status:            payload["HR Approval Status"]         || null,
    in_person_interview_address:   payload["In-Person Interview Physical Address"] || null,
    industry:                      payload["Industry"]                   || null,
    interview_calendar:            payload["Interview Calendar for Position"] || null,
    interview_type:                payload["Interview Type"]             || null,
    job_duties:                    payload["Job Duties And Other Information Specific To This Position"] || null,
    officer_type:                  payload["Officer Type"]               || null,
    other_preferences:             payload["Other Preferences (MUST be relevant to the position)"] || null,
    position_specific_requirements:payload["Position Specific Requirements"] || null,
    position_start_date:           payload["Position Start Date/Fill By Date"] || null,
    position_status:               payload["Position Status"]            || null,
    preferred_screening_questions: payload["Preferred Screening Questions"] || null,
    region:                        payload["Region"]                     || null,
    schedule:                      payload["Schedule"]                   || null,
    serviceable_zip_code:          payload["Serviceable Zip Code"]       || null,
    site_name_position_shift:      payload["Site Name - Position Type - Shift"] || null,
    state_of_site_location:        payload["State of the Site Location"] || null,
    tier1_zip_codes:               payload["Tier 1 Zip Codes"]           || null,
    tier2_zip_codes:               payload["Tier 2 Zip Codes"]           || null,
    tier3_zip_codes:               payload["Tier 3 Zip Codes"]           || null,
    tracktik_site_id:              payload["TrackTik Site ID"]           || null,
    zip_code_of_site:              String(payload["Zip Code of Site Location"] || ""),
    current_status:                (payload["Operational Job Status"] || "created").toLowerCase(),
  };
}

router.post("/job-requisition", async (req, res) => {
  // Validate webhook secret
  const secret = process.env.WEBHOOK_SECRET;
  if (secret) {
    const incoming = req.headers["x-webhook-secret"];
    if (incoming !== secret) {
      return res.status(401).json({ error: "Unauthorized" });
    }
  }

  const payload = req.body;
  const tracktikPostId = payload["TrackTik Post ID"];
  if (!tracktikPostId) {
    return res.status(400).json({ error: "Missing TrackTik Post ID" });
  }

  const incomingStatus = (payload["Operational Job Status"] || "").toLowerCase();
  const now = new Date();
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    // ── 1. Check if job exists ───────────────────────────────
    const [[existing]] = await conn.query(
      "SELECT tracktik_post_id, current_status, total_cycles FROM job_requisitions WHERE tracktik_post_id = ?",
      [tracktikPostId]
    );

    const record = mapPayload(payload);
    let cycleNumber = null;

    if (!existing) {
      // Insert new job
      await conn.query(
        `INSERT INTO job_requisitions SET ?, first_seen_at = ?, created_at = ?, updated_at = ?`,
        [record, now, now, now]
      );
    } else {
      // Update existing job
      await conn.query(
        `UPDATE job_requisitions SET ?, updated_at = ? WHERE tracktik_post_id = ?`,
        [record, now, tracktikPostId]
      );
    }

    // ── 2. Handle cycle logic ───────────────────────────────
    if (incomingStatus === "open") {
      // Check for already-open cycle
      const [[openCycle]] = await conn.query(
        "SELECT cycle_number FROM job_cycles WHERE tracktik_post_id = ? AND is_open = 1 LIMIT 1",
        [tracktikPostId]
      );

      if (openCycle) {
        cycleNumber = openCycle.cycle_number;
      } else {
        const newCycleNum = (existing?.total_cycles || 0) + 1;
        cycleNumber = newCycleNum;
        await conn.query(
          "INSERT INTO job_cycles (tracktik_post_id, cycle_number, opened_at, is_open) VALUES (?, ?, ?, 1)",
          [tracktikPostId, cycleNumber, now]
        );
        await conn.query(
          "UPDATE job_requisitions SET total_cycles = ? WHERE tracktik_post_id = ?",
          [newCycleNum, tracktikPostId]
        );
      }

    } else if (incomingStatus === "closed") {
      const [[openCycle]] = await conn.query(
        "SELECT * FROM job_cycles WHERE tracktik_post_id = ? AND is_open = 1 ORDER BY cycle_number DESC LIMIT 1",
        [tracktikPostId]
      );

      if (openCycle) {
        cycleNumber = openCycle.cycle_number;
        const diffMs = now - new Date(openCycle.opened_at);
        const daysToHire = parseFloat((diffMs / (1000 * 60 * 60 * 24)).toFixed(2));

        await conn.query(
          "UPDATE job_cycles SET closed_at = ?, days_to_hire = ?, is_open = 0, updated_at = ? WHERE tracktik_post_id = ? AND cycle_number = ?",
          [now, daysToHire, now, tracktikPostId, cycleNumber]
        );

        // Recalculate pct_time_to_hire
        const [allCycles] = await conn.query(
          "SELECT cycle_number, days_to_hire FROM job_cycles WHERE tracktik_post_id = ? AND days_to_hire IS NOT NULL",
          [tracktikPostId]
        );
        const totalDays = allCycles.reduce((s, c) => s + parseFloat(c.days_to_hire), 0);
        if (totalDays > 0) {
          for (const c of allCycles) {
            const pct = parseFloat(((c.days_to_hire / totalDays) * 100).toFixed(2));
            await conn.query(
              "UPDATE job_cycles SET pct_time_to_hire = ? WHERE tracktik_post_id = ? AND cycle_number = ?",
              [pct, tracktikPostId, c.cycle_number]
            );
          }
        }
      }
    }

    // ── 3. Log status history ───────────────────────────────
    const histStatus = !existing && !incomingStatus ? "created" : (incomingStatus || "created");
    await conn.query(
      "INSERT INTO job_status_history (tracktik_post_id, status, cycle_number, recorded_at, raw_payload) VALUES (?, ?, ?, ?, ?)",
      [tracktikPostId, histStatus, cycleNumber, now, JSON.stringify(payload)]
    );

    await conn.commit();
    res.json({ success: true, tracktik_post_id: tracktikPostId, status: incomingStatus, cycle_number: cycleNumber });

  } catch (err) {
    await conn.rollback();
    console.error("[Webhook Error]", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
