CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(100) PRIMARY KEY,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS roles (
  id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  role_key VARCHAR(32) NOT NULL UNIQUE,
  scope ENUM('global','group') NOT NULL,
  description VARCHAR(180) NOT NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO roles(role_key,scope,description) VALUES
  ('admin','global','System-wide administrator'),
  ('chairperson','group','Group chairperson'),
  ('treasurer','group','Group treasurer'),
  ('secretary','group','Group secretary'),
  ('auditor','group','Group auditor'),
  ('member','group','Group member');

CREATE TABLE IF NOT EXISTS group_memberships (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  group_id BIGINT UNSIGNED NOT NULL,
  status ENUM('pending','active','suspended','left') NOT NULL DEFAULT 'pending',
  joined_on DATE NULL,
  left_on DATE NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_membership_user_group (user_id,group_id),
  KEY idx_membership_group_status (group_id,status),
  KEY idx_membership_user_status (user_id,status),
  CONSTRAINT fk_membership_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_membership_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE RESTRICT,
  CONSTRAINT chk_membership_dates CHECK (left_on IS NULL OR joined_on IS NULL OR left_on >= joined_on)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS membership_roles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  membership_id BIGINT UNSIGNED NOT NULL,
  role_id SMALLINT UNSIGNED NOT NULL,
  assigned_by BIGINT UNSIGNED NULL,
  assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TIMESTAMP NULL,
  KEY idx_membership_role_active (membership_id,revoked_at),
  CONSTRAINT fk_membership_role_membership FOREIGN KEY (membership_id) REFERENCES group_memberships(id) ON DELETE RESTRICT,
  CONSTRAINT fk_membership_role_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_membership_role_assigner FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS user_global_roles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  role_id SMALLINT UNSIGNED NOT NULL,
  assigned_by BIGINT UNSIGNED NULL,
  assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TIMESTAMP NULL,
  UNIQUE KEY uq_global_user_role (user_id,role_id),
  CONSTRAINT fk_global_role_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_global_role_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_global_role_assigner FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS group_financial_policies (
  group_id BIGINT UNSIGNED PRIMARY KEY,
  configuration_status ENUM('incomplete','active') NOT NULL DEFAULT 'incomplete',
  interest_method ENUM('flat','reducing_balance') NULL,
  interest_rate_period ENUM('monthly') NOT NULL DEFAULT 'monthly',
  partial_period_rule ENUM('full_month','actual_days') NULL,
  compounding_rule ENUM('simple','monthly') NULL,
  repayment_allocation ENUM('penalties_interest_principal','interest_principal','principal_interest') NULL,
  shareout_method ENUM('proportional_savings') NOT NULL DEFAULT 'proportional_savings',
  shareout_pool ENUM('interest_income','net_surplus','explicit_amount') NULL,
  currency_code CHAR(3) NOT NULL DEFAULT 'RWF',
  currency_scale TINYINT UNSIGNED NOT NULL DEFAULT 0,
  rounding_rule ENUM('nearest_whole_franc') NOT NULL DEFAULT 'nearest_whole_franc',
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_financial_policy_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_financial_policy_editor FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_financial_policy_scale CHECK (currency_scale = 0),
  CONSTRAINT chk_financial_policy_complete CHECK (
    configuration_status <> 'active'
    OR (interest_method IS NOT NULL AND partial_period_rule IS NOT NULL
        AND compounding_rule IS NOT NULL AND repayment_allocation IS NOT NULL
        AND shareout_pool IS NOT NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fine_schedules (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  description VARCHAR(180) NOT NULL,
  amount_rwf DECIMAL(14,0) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fine_schedule_group_code (group_id,code),
  CONSTRAINT fk_fine_schedule_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_fine_schedule_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_fine_schedule_amount CHECK (amount_rwf > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS savings_cycles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status ENUM('draft','open','closed','shared_out') NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_savings_cycle_name (group_id,name),
  KEY idx_savings_cycle_dates (group_id,starts_on,ends_on),
  CONSTRAINT fk_savings_cycle_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_savings_cycle_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_savings_cycle_dates CHECK (ends_on >= starts_on)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS meetings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(120) NOT NULL,
  starts_at DATETIME NOT NULL,
  location VARCHAR(180) NULL,
  status ENUM('scheduled','completed','cancelled') NOT NULL DEFAULT 'scheduled',
  minutes MEDIUMTEXT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_meeting_group_time (group_id,starts_at),
  CONSTRAINT fk_meeting_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_meeting_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS meeting_attendance (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  meeting_id BIGINT UNSIGNED NOT NULL,
  membership_id BIGINT UNSIGNED NOT NULL,
  attendance_status ENUM('present','absent','excused') NOT NULL,
  recorded_by BIGINT UNSIGNED NOT NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_meeting_attendance (meeting_id,membership_id),
  KEY idx_attendance_membership (membership_id),
  CONSTRAINT fk_attendance_meeting FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_membership FOREIGN KEY (membership_id) REFERENCES group_memberships(id) ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_recorder FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS financial_accounts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  account_code VARCHAR(32) NOT NULL,
  name VARCHAR(100) NOT NULL,
  account_type ENUM('asset','liability','equity','income','expense') NOT NULL,
  normal_balance ENUM('debit','credit') NOT NULL,
  is_system_account TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_financial_account_code (group_id,account_code),
  UNIQUE KEY uq_financial_account_group_id (group_id,id),
  CONSTRAINT fk_financial_account_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS financial_transactions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  transaction_type ENUM('cash_in','cash_out','savings_contribution','loan_disbursement','loan_repayment','fine_assessment','fine_payment','share_out','reversal','opening_balance') NOT NULL,
  transaction_date DATE NOT NULL,
  reference VARCHAR(80) NULL,
  idempotency_key VARCHAR(128) NULL,
  status ENUM('posted','reversed') NOT NULL DEFAULT 'posted',
  reversal_of_id BIGINT UNSIGNED NULL,
  description VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_financial_idempotency (group_id,idempotency_key),
  UNIQUE KEY uq_financial_reversal (reversal_of_id),
  UNIQUE KEY uq_financial_transaction_group_id (group_id,id),
  KEY idx_financial_transaction_date (group_id,transaction_date,id),
  CONSTRAINT fk_financial_transaction_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_financial_transaction_reversal FOREIGN KEY (reversal_of_id) REFERENCES financial_transactions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_financial_transaction_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS financial_transaction_lines (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  transaction_id BIGINT UNSIGNED NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  membership_id BIGINT UNSIGNED NULL,
  debit_rwf DECIMAL(14,0) NOT NULL DEFAULT 0,
  credit_rwf DECIMAL(14,0) NOT NULL DEFAULT 0,
  line_description VARCHAR(180) NULL,
  KEY idx_financial_line_transaction (group_id,transaction_id),
  KEY idx_financial_line_account (group_id,account_id),
  KEY idx_financial_line_membership (membership_id),
  CONSTRAINT fk_financial_line_transaction FOREIGN KEY (group_id,transaction_id) REFERENCES financial_transactions(group_id,id) ON DELETE RESTRICT,
  CONSTRAINT fk_financial_line_account FOREIGN KEY (group_id,account_id) REFERENCES financial_accounts(group_id,id) ON DELETE RESTRICT,
  CONSTRAINT fk_financial_line_membership FOREIGN KEY (membership_id) REFERENCES group_memberships(id) ON DELETE RESTRICT,
  CONSTRAINT chk_financial_line_balanced_side CHECK (
    debit_rwf >= 0 AND credit_rwf >= 0
    AND ((debit_rwf > 0 AND credit_rwf = 0) OR (credit_rwf > 0 AND debit_rwf = 0))
  )
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS loan_disbursements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  loan_id BIGINT UNSIGNED NOT NULL,
  transaction_id BIGINT UNSIGNED NOT NULL,
  amount_rwf DECIMAL(14,0) NOT NULL,
  disbursed_by BIGINT UNSIGNED NOT NULL,
  disbursed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_loan_disbursement_transaction (transaction_id),
  KEY idx_loan_disbursement_loan (loan_id,disbursed_at),
  CONSTRAINT fk_loan_disbursement_loan FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE RESTRICT,
  CONSTRAINT fk_loan_disbursement_transaction FOREIGN KEY (transaction_id) REFERENCES financial_transactions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_loan_disbursement_user FOREIGN KEY (disbursed_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_loan_disbursement_amount CHECK (amount_rwf > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  language_code ENUM('en','rw','fr') NOT NULL DEFAULT 'en',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_user_preference_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  group_id BIGINT UNSIGNED NULL,
  notification_key VARCHAR(80) NOT NULL,
  parameters JSON NULL,
  read_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notification_user_unread (user_id,read_at,created_at),
  KEY idx_notification_group (group_id,created_at),
  CONSTRAINT fk_notification_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_notification_group FOREIGN KEY (group_id) REFERENCES vsla_groups(id) ON DELETE SET NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO group_memberships(user_id,group_id,status,joined_on)
SELECT id,group_id,status,DATE(created_at)
FROM users
WHERE group_id IS NOT NULL;

INSERT IGNORE INTO membership_roles(membership_id,role_id,assigned_by,assigned_at)
SELECT gm.id,r.id,NULL,u.created_at
FROM users u
JOIN group_memberships gm ON gm.user_id=u.id AND gm.group_id=u.group_id
JOIN roles r ON r.role_key=u.role AND r.scope='group'
WHERE u.group_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM membership_roles existing_role
    WHERE existing_role.membership_id=gm.id
      AND existing_role.role_id=r.id
      AND existing_role.revoked_at IS NULL
  );

INSERT IGNORE INTO user_global_roles(user_id,role_id,assigned_by,assigned_at)
SELECT u.id,r.id,NULL,u.created_at
FROM users u
JOIN roles r ON r.role_key=u.role AND r.scope='global'
WHERE u.role='admin';

INSERT IGNORE INTO user_preferences(user_id,language_code)
SELECT id,'en' FROM users;

INSERT IGNORE INTO group_financial_policies
  (group_id,configuration_status,interest_method,interest_rate_period,partial_period_rule,compounding_rule,repayment_allocation,shareout_method,shareout_pool,currency_code,currency_scale,rounding_rule)
SELECT id,'incomplete',NULL,'monthly',NULL,NULL,NULL,'proportional_savings',NULL,'RWF',0,'nearest_whole_franc'
FROM vsla_groups;

INSERT IGNORE INTO schema_migrations(version) VALUES ('001_normalized_modules');
