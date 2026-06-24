// src/routes/undoImport.js
const express = require("express");
const router  = express.Router();
const db      = require("../db");

// GET — info about latest undoable batch
router.get("/undo-import", async (req, res) => {
  try {
    const [[batch]] = await db.query(
      "SELECT id, filename, imported_at, total_jobs, total_cycles, status FROM import_batches WHERE status = 'completed' ORDER BY imported_at DESC LIMIT 1"
    );
    res.json({ batch: batch || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST — revert latest batch
router.post("/undo-import", async (req, res) => {
  const conn = await db.getConnection();
  try {
    const [[batch]] = await conn.query(
      "SELECT * FROM import_batches WHERE status = 'completed' ORDER BY imported_at DESC LIMIT 1"
    );
    if (!batch) return res.status(404).json({ error: "No batch to undo" });

    const snapshot = JSON.parse(batch.snapshot);
    const { post_ids, new_post_ids, jobs, cycles, history } = snapshot;

    await conn.beginTransaction();

    // Delete brand-new jobs (cascades to cycles + history)
    if (new_post_ids.length) {
      await conn.query("DELETE FROM job_requisitions WHERE tracktik_post_id IN (?)", [new_post_ids]);
    }

    // For previously-existing jobs: wipe current cycles/history then restore
    const existingPostIds = post_ids.filter(id => !new_post_ids.includes(id));
    if (existingPostIds.length) {
      await conn.query("DELETE FROM job_cycles WHERE tracktik_post_id IN (?)",         [existingPostIds]);
      await conn.query("DELETE FROM job_status_history WHERE tracktik_post_id IN (?)", [existingPostIds]);

      // Restore jobs
      for (const j of jobs.filter(j => existingPostIds.includes(j.tracktik_post_id))) {
        await conn.query(
          `INSERT INTO job_requisitions SET ?
           ON DUPLICATE KEY UPDATE
             current_status = VALUES(current_status),
             total_cycles = VALUES(total_cycles),
             updated_at = VALUES(updated_at)`,
          [{ ...j }]
        );
      }
      // Restore cycles
      for (const c of cycles) {
        const { id: _id, ...rest } = c;
        await conn.query("INSERT INTO job_cycles SET ?", [rest]);
      }
      // Restore history
      for (const h of history) {
        const { id: _id, ...rest } = h;
        await conn.query("INSERT INTO job_status_history SET ?", [rest]);
      }
    }

    await conn.query("UPDATE import_batches SET status = 'reverted' WHERE id = ?", [batch.id]);
    await conn.commit();

    res.json({
      success: true,
      reverted_batch_id: batch.id,
      filename: batch.filename,
      deleted_new_jobs: new_post_ids.length,
      restored_jobs: existingPostIds.length,
    });

  } catch (err) {
    await conn.rollback();
    console.error("[Undo Error]", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
