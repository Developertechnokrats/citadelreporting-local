// src/routes/importCsv.js
const express = require("express");
const router  = express.Router();
const multer  = require("multer");
const { parse } = require("csv-parse/sync");
const db      = require("../db");

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// ── Helpers ───────────────────────────────────────────────────

// Strip trailing alphanumeric suffix: "P00187-FTAON01" → "P00187-FTAO"
// Handles: 01, N01, A02, B03 etc.
function baseId(jobId) {
  const m = jobId.trim().match(/^(.*?)[A-Z]?\d{2}$/i);
  return m ? m[1] : jobId.trim();
}

function parseDate(str) {
  if (!str || !str.trim()) return null;
  const m = str.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})\s+(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return null;
  let [, mm, dd, yy, hh, min, ampm] = m;
  mm=parseInt(mm,10); dd=parseInt(dd,10); yy=2000+parseInt(yy,10);
  hh=parseInt(hh,10); min=parseInt(min,10);
  if (ampm.toUpperCase()==="PM" && hh!==12) hh+=12;
  if (ampm.toUpperCase()==="AM" && hh===12) hh=0;
  return new Date(Date.UTC(yy, mm-1, dd, hh, min));
}

// "4 Day(s)" → 4
function parseTimeToFill(str) {
  if (!str || !str.trim()) return null;
  const m = str.trim().match(/^(\d+\.?\d*)\s*Day/i);
  return m ? parseFloat(m[1]) : null;
}

function round2(n) { return Math.round(n * 100) / 100; }

function normalizeRegion(r) {
  if (!r) return null;
  const map = {
    "Western Slopes Region": "western_slopes_region",
    "Front Range Region":    "front_range_region",
    "Missouri Region":       "missouri_region",
    "Iowa Region":           "iowa_region",
    "Kentucky Region":       "kentucky_region",
    "Special Events":        "special_events",
    "Admin":                 "admin",
  };
  return map[r.trim()] || r.trim().toLowerCase().replace(/\s+/g, "_");
}

function normalizeOfficerType(v) {
  if (!v) return null;
  const map = { "Armed Officer": "armed", "Unarmed Officer": "unarmed" };
  return map[v.trim()] || v.trim().toLowerCase().replace(/\s+/g, "_");
}

// ── Cycle detection ───────────────────────────────────────────
// Days to Hire = "Time to Fill" value on the Position Filled row (ATS source of truth).
// Falls back to (lastRepostCreated → Modified) if TTF is blank.
function computeCycles(rowsForId) {
  const sorted = [...rowsForId].sort((a,b) => parseDate(a["Job Date Created"]) - parseDate(b["Job Date Created"]));
  const cycles = [];
  let cycleOpen = null;
  let lastRepostOpen = null;
  const n = sorted.length;

  sorted.forEach((r, i) => {
    if (cycleOpen === null) cycleOpen = parseDate(r["Job Date Created"]);
    lastRepostOpen = parseDate(r["Job Date Created"]);

    const stage  = r["Job Stage Name"];
    const isLast = i === n - 1;

    if (stage === "Position Filled") {
      const close = parseDate(r["Job Last Modified"]);
      let days    = parseTimeToFill(r["Time to Fill"]);
      if (days === null && lastRepostOpen && close) {
        days = round2((close - lastRepostOpen) / (1000 * 60 * 60 * 24));
      }
      cycles.push({ opened_at: cycleOpen, closed_at: close, days_to_hire: days, reason: "filled" });
      cycleOpen = null; lastRepostOpen = null;

    } else if (stage === "Withdrawn" && isLast) {
      cycles.push({ opened_at: cycleOpen, closed_at: parseDate(r["Job Last Modified"]), days_to_hire: null, reason: "withdrawn" });
      cycleOpen = null;
    }
    // "Indeed Refresh" / "Posted" / mid-stream "Withdrawn" → ignored
  });

  if (cycleOpen !== null) {
    cycles.push({ opened_at: cycleOpen, closed_at: null, days_to_hire: null, reason: "still_open" });
  }

  return cycles;
}

// ── POST /api/import-csv ──────────────────────────────────────
router.post("/import-csv", upload.single("csv"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No CSV file uploaded" });

  const filename  = req.file.originalname;
  const csvText   = req.file.buffer.toString("utf-8");

  let rows;
  try {
    rows = parse(csvText, { columns: true, skip_empty_lines: true });
  } catch (e) {
    return res.status(400).json({ error: "Could not parse CSV: " + e.message });
  }

  if (!rows.length) return res.status(400).json({ error: "CSV file is empty" });

  const required = ["Job ID", "Job Date Created", "Job Last Modified", "Job Stage Name"];
  const missing  = required.filter(c => !(c in rows[0]));
  if (missing.length) return res.status(400).json({ error: `Missing columns: ${missing.join(", ")}` });

  // Group rows by base TrackTik Post ID
  const groups = new Map();
  for (const r of rows) {
    if (!r["Job ID"] || !r["Job ID"].trim()) continue;
    const id = baseId(r["Job ID"]);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }

  const postIds = [...groups.keys()];
  const conn    = await db.getConnection();

  try {
    await conn.beginTransaction();

    // ── Snapshot existing data for undo ───────────────────
    const [existingJobs]    = postIds.length ? await conn.query("SELECT * FROM job_requisitions WHERE tracktik_post_id IN (?)", [postIds]) : [[]];
    const [existingCycles]  = postIds.length ? await conn.query("SELECT * FROM job_cycles WHERE tracktik_post_id IN (?)",        [postIds]) : [[]];
    const [existingHistory] = postIds.length ? await conn.query("SELECT * FROM job_status_history WHERE tracktik_post_id IN (?)",[postIds]) : [[]];

    const existingSet  = new Set(existingJobs.map(j => j.tracktik_post_id));
    const newPostIds   = postIds.filter(id => !existingSet.has(id));

    const snapshot = JSON.stringify({ post_ids: postIds, new_post_ids: newPostIds, jobs: existingJobs, cycles: existingCycles, history: existingHistory });

    // ── Delete existing cycles/history for these jobs ─────
    if (postIds.length) {
      await conn.query("DELETE FROM job_cycles WHERE tracktik_post_id IN (?)", [postIds]);
      await conn.query("DELETE FROM job_status_history WHERE tracktik_post_id IN (?)", [postIds]);
    }

    let totalCycles = 0;
    let filledCount = 0;
    let withdrawnCount = 0;
    let openCount = 0;

    for (const [trackTikPostId, groupRows] of groups.entries()) {
      const sortedByDate = [...groupRows].sort((a,b) => parseDate(a["Job Date Created"]) - parseDate(b["Job Date Created"]));
      const earliest = sortedByDate[0];
      const latest   = sortedByDate[sortedByDate.length - 1];
      const cycles   = computeCycles(groupRows);

      const lastCycle    = cycles[cycles.length - 1];
      const currentStatus = lastCycle?.reason === "still_open" ? "open" : "closed";

      // Upsert job_requisitions
      const jobRecord = {
        tracktik_post_id:         trackTikPostId,
        tracktik_site_id:         latest["TrackTik Site ID"]                  || null,
        site_name_position_shift: latest["Site Name - Position Type - Shift"] || null,
        region:                   normalizeRegion(latest["Region"]),
        hiring_manager:           latest["Hiring Manager"]                     || null,
        officer_type:             normalizeOfficerType(latest["Officer Type"]),
        position_start_date:      latest["Position Start Date"]                || null,
        advertised_pay_rate:      latest["Salary Range"]                       || null,
        current_status:           currentStatus,
        total_cycles:             cycles.length,
        first_seen_at:            parseDate(earliest["Job Date Created"]),
        created_at:               parseDate(earliest["Job Date Created"]),
        updated_at:               new Date(),
      };

      await conn.query(
        `INSERT INTO job_requisitions SET ?
         ON DUPLICATE KEY UPDATE
           tracktik_site_id = VALUES(tracktik_site_id),
           site_name_position_shift = VALUES(site_name_position_shift),
           region = VALUES(region),
           hiring_manager = VALUES(hiring_manager),
           officer_type = VALUES(officer_type),
           position_start_date = VALUES(position_start_date),
           advertised_pay_rate = VALUES(advertised_pay_rate),
           current_status = VALUES(current_status),
           total_cycles = VALUES(total_cycles),
           updated_at = VALUES(updated_at)`,
        [jobRecord]
      );

      // Calculate pct_time_to_hire
      const totalFilledDays = cycles.filter(c => c.reason === "filled" && c.days_to_hire !== null)
                                     .reduce((s,c) => s + c.days_to_hire, 0);

      for (let i = 0; i < cycles.length; i++) {
        const c = cycles[i];
        const cycleNum = i + 1;
        const pct = (c.reason === "filled" && c.days_to_hire !== null && totalFilledDays > 0)
          ? round2((c.days_to_hire / totalFilledDays) * 100)
          : null;

        await conn.query(
          `INSERT INTO job_cycles (tracktik_post_id, cycle_number, opened_at, closed_at, days_to_hire, pct_time_to_hire, is_open)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [trackTikPostId, cycleNum, c.opened_at, c.closed_at || null, c.days_to_hire, pct, c.closed_at === null ? 1 : 0]
        );

        // History: open event
        await conn.query(
          "INSERT INTO job_status_history (tracktik_post_id, status, cycle_number, recorded_at, raw_payload) VALUES (?, ?, ?, ?, ?)",
          [trackTikPostId, "open", cycleNum, c.opened_at, JSON.stringify({ source: "csv_import", filename })]
        );

        // History: close event
        if (c.closed_at) {
          await conn.query(
            "INSERT INTO job_status_history (tracktik_post_id, status, cycle_number, recorded_at, raw_payload) VALUES (?, ?, ?, ?, ?)",
            [trackTikPostId, "closed", cycleNum, c.closed_at, JSON.stringify({ source: "csv_import", filename, reason: c.reason })]
          );
        }

        totalCycles++;
        if (c.reason === "filled") filledCount++;
        else if (c.reason === "withdrawn") withdrawnCount++;
        else openCount++;
      }
    }

    // Record batch for undo
    await conn.query(
      "INSERT INTO import_batches (filename, total_jobs, total_cycles, status, snapshot) VALUES (?, ?, ?, 'completed', ?)",
      [filename, groups.size, totalCycles, snapshot]
    );

    await conn.commit();

    res.json({
      success: true,
      filename,
      csv_rows:        rows.length,
      jobs_processed:  groups.size,
      new_jobs:        newPostIds.length,
      updated_jobs:    groups.size - newPostIds.length,
      total_cycles:    totalCycles,
      filled_cycles:   filledCount,
      withdrawn_cycles:withdrawnCount,
      still_open_cycles:openCount,
    });

  } catch (err) {
    await conn.rollback();
    console.error("[Import Error]", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
