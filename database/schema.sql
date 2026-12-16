CREATE DATABASE IF NOT EXISTS vsla_ms_api CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE vsla_ms_api;

CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(30) NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','chairperson','treasurer','secretary','auditor','member') NOT NULL DEFAULT 'member',
  group_id BIGINT UNSIGNED NULL,
  status ENUM('active','pending','suspended') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE vsla_groups (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  location VARCHAR(180) NOT NULL,
  meeting_day VARCHAR(20) NULL,
  share_value DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_group_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

ALTER TABLE users ADD CONSTRAINT fk_user_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE SET NULL;

CREATE TABLE savings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  transaction_date DATE NOT NULL,
  recorded_by BIGINT UNSIGNED NOT NULL,
  note VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_saving_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id),
  CONSTRAINT fk_saving_member FOREIGN KEY (member_id) REFERENCES users(id),
  CONSTRAINT fk_saving_recorder FOREIGN KEY (recorded_by) REFERENCES users(id),
  CONSTRAINT chk_saving_amount CHECK (amount > 0)
) ENGINE=InnoDB;

CREATE TABLE loans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  principal DECIMAL(12,2) NOT NULL,
  interest_rate DECIMAL(5,2) NOT NULL DEFAULT 0,
  purpose VARCHAR(255) NOT NULL,
  status ENUM('pending','approved','rejected','completed') NOT NULL DEFAULT 'pending',
  requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  decision_by BIGINT UNSIGNED NULL,
  decision_at DATETIME NULL,
  CONSTRAINT fk_loan_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id),
  CONSTRAINT fk_loan_member FOREIGN KEY (member_id) REFERENCES users(id),
  CONSTRAINT fk_loan_decider FOREIGN KEY (decision_by) REFERENCES users(id),
  CONSTRAINT chk_loan_principal CHECK (principal > 0)
) ENGINE=InnoDB;

CREATE TABLE repayments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  loan_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  paid_on DATE NOT NULL,
  received_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_repayment_loan FOREIGN KEY (loan_id) REFERENCES loans(id),
  CONSTRAINT fk_repayment_member FOREIGN KEY (member_id) REFERENCES users(id),
  CONSTRAINT fk_repayment_receiver FOREIGN KEY (received_by) REFERENCES users(id),
  CONSTRAINT chk_repayment_amount CHECK (amount > 0)
) ENGINE=InnoDB;

CREATE TABLE repayment_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  loan_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  status ENUM('pending','approved','rejected','recorded') NOT NULL DEFAULT 'pending',
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decision_by BIGINT UNSIGNED NULL,
  decision_at DATETIME NULL,
  decision_note VARCHAR(255) NULL,
  recorded_by BIGINT UNSIGNED NULL,
  recorded_at DATETIME NULL,
  repayment_id BIGINT UNSIGNED NULL,
  UNIQUE KEY uq_repayment_request_repayment (repayment_id),
  KEY idx_repayment_request_group_status (group_id,status,requested_at),
  KEY idx_repayment_request_loan_status (loan_id,status),
  CONSTRAINT fk_repayment_request_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_repayment_request_loan FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE RESTRICT,
  CONSTRAINT fk_repayment_request_member FOREIGN KEY (member_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_repayment_requester FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_repayment_request_decider FOREIGN KEY (decision_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_repayment_request_recorder FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_repayment_request_repayment FOREIGN KEY (repayment_id) REFERENCES repayments(id) ON DELETE RESTRICT,
  CONSTRAINT chk_repayment_request_amount CHECK (amount > 0)
) ENGINE=InnoDB;

CREATE TABLE fines (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(255) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  status ENUM('unpaid','paid','waived') NOT NULL DEFAULT 'unpaid',
  assigned_by BIGINT UNSIGNED NOT NULL,
  assigned_on DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_fine_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id),
  CONSTRAINT fk_fine_member FOREIGN KEY (member_id) REFERENCES users(id),
  CONSTRAINT fk_fine_assigner FOREIGN KEY (assigned_by) REFERENCES users(id),
  CONSTRAINT chk_fine_amount CHECK (amount > 0)
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(100) NOT NULL,
  entity VARCHAR(60) NOT NULL,
  entity_id BIGINT UNSIGNED NULL,
  details JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE INDEX idx_savings_member_date ON savings(member_id, transaction_date);
CREATE INDEX idx_loans_group_status ON loans(group_id, status);
CREATE INDEX idx_fines_member_status ON fines(member_id, status);
