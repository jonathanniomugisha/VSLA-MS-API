# VSLA-MS Data Dictionary

## Conventions

- Primary keys are unsigned auto-increment IDs unless otherwise stated.
- Monetary values in the new ledger and fine schedule are `DECIMAL(14,0)` whole RWF francs.
- Timestamps are server-generated; business dates use `DATE` and meeting times use `DATETIME`.
- Foreign keys use InnoDB. Posted financial history must be reversed, not erased.

## Identity, roles, and memberships

| Table | Purpose and key columns |
|---|---|
| `users` | Login identity and profile: `id`, `full_name`, unique `email`, `phone`, `password_hash`, legacy `role`/`group_id`, `status`, `created_at`. Never return `password_hash` from APIs. |
| `roles` | Role catalog: unique `role_key`; `scope` is `global` or `group`. `admin` is global; operational roles are group-scoped. |
| `group_memberships` | A user's membership in a group: `user_id`, `group_id`, `status`, `joined_on`, optional `left_on`. One row per user/group is retained for membership history. |
| `membership_roles` | Role assignment history for a membership: `membership_id`, `role_id`, `assigned_by`, `assigned_at`, optional `revoked_at`. |
| `user_global_roles` | System-wide role assignment history; intended for global administrator privileges. |
| `user_preferences` | Per-user interface preference; `language_code` is `en`, `rw`, or `fr`. |

## Group policies and operations

| Table | Purpose and key columns |
|---|---|
| `group_financial_policies` | One policy per group. Stores monthly rate period, selected interest method, partial-period and compounding rules, repayment allocation, share-out method/pool, RWF scale, and rounding. Rows are seeded `incomplete`; activation requires all calculation rules. |
| `fine_schedules` | Group-defined fine codes, descriptions, whole-RWF amount, active flag, and creating user. Ad-hoc fines remain separately recorded in `fines`. |
| `savings_cycles` | Group cycle name, start/end dates, lifecycle status, and creator. Cycle overlap and close/share-out checks belong in the service layer. |
| `meetings` | Group meeting title, time, location, status, minutes, and creator. |
| `meeting_attendance` | One attendance record per meeting and membership, with `present`, `absent`, or `excused` status and recorder. |
| `notifications` | Per-user in-app notification with optional group, translation key, JSON parameters, read timestamp, and creation time. Localized text belongs in translation resources, not duplicated in rows. |

## Financial ledger

| Table | Purpose and key columns |
|---|---|
| `financial_accounts` | Group chart of accounts: unique group/account code, account type, normal balance, and system/active flags. |
| `financial_transactions` | Append-only business/cashbook event with group, type, date, optional reference/idempotency key, posted/reversed state, optional reversal link, description, and actor. A unique group/idempotency key prevents duplicate retries. |
| `financial_transaction_lines` | Journal lines linking one transaction to one same-group account and optionally a membership. Each line is exactly one positive debit or credit; service logic must balance all lines before commit. |
| `loan_disbursements` | Separate authorized disbursement events for an approved loan, linked to a financial transaction and recorded with amount, actor, and timestamp. Multiple disbursement events are represented; policy/service validation must prevent disbursing above the approved principal. |
| `repayment_requests` | Proposed loan repayments with group, loan, borrower, amount, requester, and `pending`/`approved`/`rejected`/`recorded` status. Chairperson decisions and treasurer recording metadata are retained; each request can link to at most one posted repayment. |
| `savings`, `loans`, `repayments`, `fines` | Existing operational tables retained during migration. The API migration must link new writes to memberships and ledger transactions and prevent destructive deletion of posted records. |
| `audit_logs` | Existing application activity trail: actor, action, entity, entity ID, JSON details, and timestamp. It is not a host/network intrusion-detection log. |

## Migration compatibility

`database/migrations/001_normalized_modules.sql` adds the normalized tables and copies current `users.group_id`/`users.role` values into memberships and role assignments. The legacy columns remain during the API transition; do not remove them until all application reads/writes use the normalized model and migration checks pass.

The migration seeds existing groups with incomplete policies rather than inventing financial choices. Configure and activate each group's policy before enabling calculations or share-outs.
