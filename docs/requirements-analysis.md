# VSLA-MS Requirements Analysis

## Assessment baseline

The current workspace is a PHP 8/PDO JSON API with a MySQL schema, JWT bearer authentication, group-scoped API handlers, admin user management, application audit logging, an OpenAPI file, and a Swagger UI page. The API can be explored at `http://localhost/VSLA_MS_API/public/swagger.html`.

This is a backend starter, not yet the complete VSLA-MS requested in the project brief. The current schema contains `users`, `vsla_groups`, `savings`, `loans`, `repayments`, `fines`, and `audit_logs`. A user account currently combines identity, role, and group membership.

## Implemented foundation

- Login, public pending registration, and JWT authentication.
- Roles for administrator, chairperson, treasurer, secretary, auditor, and member.
- Group, member, savings, loan, repayment, fine, and group-summary API handlers.
- Admin routes for listing/creating users, changing role/status/group, and reading application audit events.
- PDO prepared statements, password hashing, basic validation, and OpenAPI/Swagger documentation.

## Confirmed gaps

| Area | Current gap |
|---|---|
| Database | No separate membership/role-assignment model, meetings, attendance, cashbook/financial ledger, savings cycles, notifications, or sample-data/migration workflow. |
| Financial lifecycle | No loan disbursement record, transaction idempotency, immutable reversal ledger, or complete statements. Some posted records have delete routes. |
| Financial rules | Interest method, rate period, repayment allocation, rounding, share-out formula, and fine policy are not specified and must not be assumed. |
| API | Many operations lack filtering/pagination and complete OpenAPI request/response schemas. |
| Frontend | No member/admin application UI; Swagger is the only browser interface. |
| Languages | No saved language preference or English, Kinyarwanda, and French translations. |
| Testing | No automated test suite or documented execution results for full role, group-isolation, or financial scenarios. |
| Operations | No production host/base URL, production secrets, HTTPS configuration, or verified restore/deployment runbook. |

## Requirements to confirm before financial schema/API work

Store applicable financial rules per group if groups may choose different policies. Do not treat demo values as production defaults.

The project owner has confirmed:

- A user may join multiple groups; group roles are scoped to each membership.
- Each group may select flat or reducing-balance interest. The quoted rate is monthly.
- Repayment allocation is configurable per group.
- Loan approval and disbursement are separate events.
- Share-out weights are proportional to savings.
- Fines support both a group schedule and authorized ad-hoc fines.
- Monetary amounts use whole RWF francs.

The application still needs group configuration for the chosen interest formula, repayment allocation, and share-out pool. Until those required settings are present, financial operations depending on them must fail clearly rather than use an assumed rule. Monthly accrual timing, partial-month treatment, interest compounding, and the distributable share-out pool must be explicit configuration or confirmed policies before those calculations are enabled.

## Acceptance criteria for the requested final system

- Every protected operation enforces role permissions and group boundaries on the server.
- Financial writes are atomic, idempotent where clients may retry, auditable, and reversible without erasing posted history.
- A group can configure its approved financial policy; calculations use that policy consistently in write paths, statements, and reports.
- User-facing API data does not expose password hashes or secrets.
- English, Kinyarwanda, and French UI text is available, and language preference persists for each user.
- Tests cover authentication, role boundaries, cross-group access, validation, duplicate/retried writes, financial arithmetic, and reversals.
- Deployment is called complete only after a real HTTPS base URL and database backup/restore have been verified.

## Deployment boundary

Local XAMPP operation is not production deployment. A public deployment requires an authorized hosting target, production database credentials, domain/DNS or an accessible host URL, and TLS configuration. None should be fabricated or committed to source control.
