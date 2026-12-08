-- College ERP - fee accounting schema (MySQL 8.0.16+, InnoDB; CHECK constraints are enforced from 8.0.16)
-- Money columns are DECIMAL(12,2): exact, never FLOAT.

CREATE TABLE IF NOT EXISTS courses (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name            VARCHAR(150) NOT NULL,
  duration_months SMALLINT UNSIGNED NOT NULL,
  is_active       TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_courses_name (name),
  CONSTRAINT ck_courses_duration CHECK (duration_months > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS students (
  id                 INT UNSIGNED NOT NULL AUTO_INCREMENT,
  registration_no    VARCHAR(30) NOT NULL,
  first_name         VARCHAR(80) NOT NULL,
  last_name          VARCHAR(80) NOT NULL,
  date_of_birth      DATE NOT NULL,
  gender             ENUM('male','female','other') NOT NULL,
  phone_enc          VARCHAR(255) NOT NULL,   -- AES-256-GCM encrypted
  email              VARCHAR(150) NULL,
  address_enc        VARCHAR(1000) NOT NULL,  -- AES-256-GCM encrypted
  guardian_name      VARCHAR(150) NOT NULL,
  guardian_phone_enc VARCHAR(255) NOT NULL,   -- AES-256-GCM encrypted
  course_id          INT UNSIGNED NOT NULL,
  enrollment_date    DATE NOT NULL,
  is_active          TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_students_regno (registration_no),
  KEY idx_students_course (course_id),
  KEY idx_students_name (last_name, first_name),
  CONSTRAINT fk_students_course FOREIGN KEY (course_id) REFERENCES courses (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(50) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  full_name     VARCHAR(150) NOT NULL,
  role          ENUM('admin','accountant','student') NOT NULL,
  student_id    INT UNSIGNED NULL,
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_student (student_id),  -- at most one login per student
  CONSTRAINT fk_users_student FOREIGN KEY (student_id) REFERENCES students (id),
  CONSTRAINT ck_users_role_student CHECK (
    (role = 'student' AND student_id IS NOT NULL) OR (role <> 'student' AND student_id IS NULL))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS course_fee_structures (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id     INT UNSIGNED NOT NULL,
  academic_year VARCHAR(9) NOT NULL,  -- e.g. 2025/2026
  total_fee     DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_structure_course_year (course_id, academic_year),
  CONSTRAINT fk_structure_course FOREIGN KEY (course_id) REFERENCES courses (id),
  CONSTRAINT ck_structure_fee CHECK (total_fee > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fee_assignments (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id    INT UNSIGNED NOT NULL,
  structure_id  INT UNSIGNED NOT NULL,
  total_fee     DECIMAL(12,2) NOT NULL,  -- snapshot: later structure changes don't alter it
  first_due_date DATE NOT NULL,
  created_by    INT UNSIGNED NOT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_assignment_student_structure (student_id, structure_id),
  KEY idx_assignment_structure (structure_id),
  CONSTRAINT fk_assignment_student FOREIGN KEY (student_id) REFERENCES students (id),
  CONSTRAINT fk_assignment_structure FOREIGN KEY (structure_id) REFERENCES course_fee_structures (id),
  CONSTRAINT fk_assignment_user FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT ck_assignment_fee CHECK (total_fee > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS installments (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  fee_assignment_id INT UNSIGNED NOT NULL,
  installment_no    TINYINT UNSIGNED NOT NULL,
  due_date          DATE NOT NULL,
  amount_due        DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_installment_no (fee_assignment_id, installment_no),
  KEY idx_installment_due (due_date),
  CONSTRAINT fk_installment_assignment FOREIGN KEY (fee_assignment_id) REFERENCES fee_assignments (id),
  CONSTRAINT ck_installment_no CHECK (installment_no BETWEEN 1 AND 12),
  CONSTRAINT ck_installment_amount CHECK (amount_due > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id   INT UNSIGNED NOT NULL,
  amount       DECIMAL(12,2) NOT NULL,
  payment_date DATE NOT NULL,
  method       ENUM('cash','bank_transfer') NOT NULL,
  reference_no VARCHAR(80) NULL,
  receipt_no   VARCHAR(40) NOT NULL,
  recorded_by  INT UNSIGNED NOT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_receipt (receipt_no),
  KEY idx_payments_student (student_id),
  KEY idx_payments_date (payment_date),
  CONSTRAINT fk_payments_student FOREIGN KEY (student_id) REFERENCES students (id),
  CONSTRAINT fk_payments_user FOREIGN KEY (recorded_by) REFERENCES users (id),
  CONSTRAINT ck_payments_amount CHECK (amount > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payment_allocations (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_id     INT UNSIGNED NOT NULL,
  installment_id INT UNSIGNED NOT NULL,
  amount         DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pa_pair (payment_id, installment_id),
  KEY idx_pa_installment (installment_id),
  CONSTRAINT fk_pa_payment FOREIGN KEY (payment_id) REFERENCES payments (id),
  CONSTRAINT fk_pa_installment FOREIGN KEY (installment_id) REFERENCES installments (id),
  CONSTRAINT ck_pa_amount CHECK (amount > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fee_adjustments (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  fee_assignment_id INT UNSIGNED NOT NULL,
  type              ENUM('scholarship','deduction') NOT NULL,
  amount            DECIMAL(12,2) NOT NULL,  -- current (possibly corrected) amount
  reason            VARCHAR(500) NOT NULL,
  approved_by       INT UNSIGNED NOT NULL,
  approved_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_adj_assignment (fee_assignment_id),
  CONSTRAINT fk_adj_assignment FOREIGN KEY (fee_assignment_id) REFERENCES fee_assignments (id),
  CONSTRAINT fk_adj_user FOREIGN KEY (approved_by) REFERENCES users (id),
  CONSTRAINT ck_adj_amount CHECK (amount > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS adjustment_allocations (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  adjustment_id  INT UNSIGNED NOT NULL,
  installment_id INT UNSIGNED NOT NULL,
  amount         DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_aa_pair (adjustment_id, installment_id),
  KEY idx_aa_installment (installment_id),
  CONSTRAINT fk_aa_adjustment FOREIGN KEY (adjustment_id) REFERENCES fee_adjustments (id),
  CONSTRAINT fk_aa_installment FOREIGN KEY (installment_id) REFERENCES installments (id),
  CONSTRAINT ck_aa_amount CHECK (amount > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payment_reversals (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_id  INT UNSIGNED NOT NULL,
  reason      VARCHAR(500) NOT NULL,
  reversed_by INT UNSIGNED NOT NULL,
  reversed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reversal_payment (payment_id),  -- only one full reversal per payment
  CONSTRAINT fk_reversal_payment FOREIGN KEY (payment_id) REFERENCES payments (id),
  CONSTRAINT fk_reversal_user FOREIGN KEY (reversed_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NULL,
  action      VARCHAR(60) NOT NULL,
  entity_type VARCHAR(40) NOT NULL,
  entity_id   INT UNSIGNED NULL,
  details     JSON NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_created (created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;
