# VSLA-MS Requirements Analysis

## Problem, objectives, and intended users

### Problem statement

Village Savings and Loan Associations need to keep member, savings, loan, repayment, and fine records accurate and available to the people responsible for each task. When groups keep these records in separate paper books or spreadsheets, finding the current record and tracing who recorded a change can take time. The VSLA-MS project provides a central API for those records with access restricted by role and group.

### Objectives

- Let members and authorized officers retrieve the VSLA records they are allowed to see.
- Let officers submit and manage member, savings, loan, repayment, and fine records through consistent JSON endpoints.
- Protect accounts with password hashing and expiring signed tokens.
- Enforce group boundaries and role permissions on the server.
- Keep an application audit trail for important account and financial-record actions.

### Intended users

| User | Main responsibilities in the current API |
|---|---|
| Administrator | Manage groups and user accounts, inspect audit logs, and access group reports. |
| Chairperson | Approve members, decide loan and repayment requests, and assign fines. |
| Treasurer | Record savings and approved repayments, and update fine status. |
| Secretary | Create and maintain member records and assign fines. |
| Auditor | Read group financial and repayment information. |
| Member | Register, view their own profile and financial records, apply for a loan, and request a repayment. |

### Functional requirements in the implemented scope

1. Allow public member registration into a pending state and authenticate active users.
2. Allow administrators to manage groups and user accounts; allow authorized group officers to manage group members.
3. Record and list savings contributions, loan applications and decisions, repayment requests and approved repayments, and fines.
4. Return group summaries and administrator audit logs.
5. Validate request fields and dates, return structured JSON errors, and use appropriate HTTP status codes.
6. Enforce authentication, role permissions, and group boundaries for protected operations.

## Assessment baseline

The current workspace is a PHP 8/PDO JSON API with a MySQL schema, JWT bearer authentication, group-scoped API handlers, administrator user management, application audit logging, an OpenAPI file, and Swagger UI. The local XAMPP deployment is reachable at `http://localhost/VSLA_MS_API/public/swagger.html`.

The current schema contains `users`, `vsla_groups`, `savings`, `loans`, `repayment_requests`, `repayments`, `fines`, and `audit_logs`. A user account currently combines identity, role, and one group assignment. The normalized extension is staged and is not yet used by the API write paths.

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
