-- ============================================================
-- CITADEL JOB REQUISITION DASHBOARD — MYSQL SCHEMA
-- Run this file once to set up the database:
--   mysql -u root -p citadel_dashboard < sql/schema.sql
-- ============================================================

CREATE DATABASE IF NOT EXISTS citadel_dashboard
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE citadel_dashboard;

-- ============================================================
-- TABLE 1: job_requisitions
-- One row per unique TrackTik Post ID
-- ============================================================
CREATE TABLE IF NOT EXISTS job_requisitions (
  id                              VARCHAR(36)   NOT NULL DEFAULT (UUID()),
  tracktik_post_id                VARCHAR(100)  NOT NULL,
  ghl_id                          VARCHAR(100)  NULL,

  -- Job details
  advertised_pay_rate             VARCHAR(50)   NULL,
  applicant_radius                VARCHAR(20)   NULL,
  applicant_stack_status          VARCHAR(50)   NULL,
  city_of_site_location           VARCHAR(100)  NULL,
  disqualifying_questions         TEXT          NULL,
  employment_status               VARCHAR(50)   NULL,
  hiring_manager                  VARCHAR(100)  NULL,
  hr_approval_status              VARCHAR(50)   NULL,
  in_person_interview_address     TEXT          NULL,
  industry                        VARCHAR(100)  NULL,
  interview_calendar              VARCHAR(200)  NULL,
  interview_type                  VARCHAR(50)   NULL,
  job_duties                      TEXT          NULL,
  officer_type                    VARCHAR(50)   NULL,
  other_preferences               TEXT          NULL,
  position_specific_requirements  TEXT          NULL,
  position_start_date             VARCHAR(50)   NULL,
  position_status                 VARCHAR(100)  NULL,
  preferred_screening_questions   TEXT          NULL,
  region                          VARCHAR(100)  NULL,
  schedule                        VARCHAR(200)  NULL,
  serviceable_zip_code            VARCHAR(20)   NULL,
  site_name_position_shift        VARCHAR(300)  NULL,
  state_of_site_location          VARCHAR(10)   NULL,
  tier1_zip_codes                 TEXT          NULL,
  tier2_zip_codes                 TEXT          NULL,
  tier3_zip_codes                 TEXT          NULL,
  tracktik_site_id                VARCHAR(50)   NULL,
  zip_code_of_site                VARCHAR(20)   NULL,

  -- Status tracking
  current_status                  VARCHAR(20)   NOT NULL DEFAULT 'created',
  total_cycles                    INT           NOT NULL DEFAULT 0,

  -- Timestamps
  first_seen_at                   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at                      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_tracktik_post_id (tracktik_post_id),
  INDEX idx_current_status   (current_status),
  INDEX idx_region           (region),
  INDEX idx_city             (city_of_site_location),
  INDEX idx_hiring_manager   (hiring_manager),
  INDEX idx_tracktik_site_id (tracktik_site_id),
  INDEX idx_updated_at       (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- TABLE 2: job_cycles
-- One row per open→close pair
-- ============================================================
CREATE TABLE IF NOT EXISTS job_cycles (
  id                VARCHAR(36)    NOT NULL DEFAULT (UUID()),
  tracktik_post_id  VARCHAR(100)   NOT NULL,
  cycle_number      INT            NOT NULL,
  opened_at         DATETIME       NULL,
  closed_at         DATETIME       NULL,
  days_to_hire      DECIMAL(10,2)  NULL,
  pct_time_to_hire  DECIMAL(10,2)  NULL,
  is_open           TINYINT(1)     NOT NULL DEFAULT 1,
  created_at        DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_post_cycle (tracktik_post_id, cycle_number),
  INDEX idx_cycles_tracktik  (tracktik_post_id),
  INDEX idx_cycles_opened    (opened_at),
  INDEX idx_cycles_closed    (closed_at),
  INDEX idx_cycles_is_open   (is_open),

  CONSTRAINT fk_cycles_job
    FOREIGN KEY (tracktik_post_id)
    REFERENCES job_requisitions(tracktik_post_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- TABLE 3: job_status_history
-- Every status change — full audit trail
-- ============================================================
CREATE TABLE IF NOT EXISTS job_status_history (
  id                VARCHAR(36)  NOT NULL DEFAULT (UUID()),
  tracktik_post_id  VARCHAR(100) NOT NULL,
  status            VARCHAR(20)  NOT NULL,
  cycle_number      INT          NULL,
  recorded_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  raw_payload       JSON         NULL,

  PRIMARY KEY (id),
  INDEX idx_history_tracktik  (tracktik_post_id),
  INDEX idx_history_status    (status),
  INDEX idx_history_recorded  (recorded_at),

  CONSTRAINT fk_history_job
    FOREIGN KEY (tracktik_post_id)
    REFERENCES job_requisitions(tracktik_post_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- TABLE 4: import_batches
-- Tracks every CSV import for undo capability
-- ============================================================
CREATE TABLE IF NOT EXISTS import_batches (
  id            VARCHAR(36)  NOT NULL DEFAULT (UUID()),
  filename      VARCHAR(255) NULL,
  imported_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  total_jobs    INT          NULL,
  total_cycles  INT          NULL,
  status        VARCHAR(20)  NOT NULL DEFAULT 'completed',
  snapshot      LONGTEXT     NULL,   -- JSON snapshot for undo

  PRIMARY KEY (id),
  INDEX idx_batches_status (status),
  INDEX idx_batches_date   (imported_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- Verify
-- ============================================================
SELECT 'Schema installed successfully' AS message;
SHOW TABLES;
