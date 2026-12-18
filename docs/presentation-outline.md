# VSLA-MS API: presentation and demo

**Target length:** 7-10 minutes

**Swagger UI:** `http://localhost/VSLA_MS_API/public/swagger.html`

**Demo setup:** Start Apache and MySQL, confirm `/api/health` is ready, and use fictional data in a local demo database. Have an administrator account ready. Never put a bearer token or password on a slide.

## Slide 1: VSLA-MS API

Introduce the system as a REST API for managing group membership and routine VSLA records. State that the demonstration uses the local XAMPP deployment.

## Slide 2: Problem and objectives

Explain that records kept across paper books or spreadsheets take time to find and make it harder to trace who changed a record. The API centralizes access to group, member, savings, loan, repayment, and fine records. Its objectives are reliable record access, role-based actions, group-level privacy, and an audit trail.

## Slide 3: Users and functions

Describe the administrator, chairperson, treasurer, secretary, auditor, and member roles. Give one example for each: account management, approvals, recording savings or repayments, member administration, read-only review, and personal record access.

## Slide 4: Data design

Show `docs/ERD.md`. Explain that `users` and `vsla_groups` connect to savings, loans, repayments, repayment requests, fines, and audit records through primary and foreign keys. The database uses MySQL InnoDB constraints. The normalized membership and ledger extension is staged and is not presented as an active API feature.

## Slide 5: API design

Explain JSON resources and HTTP methods. GET reads, POST creates, PUT updates or records a decision, and DELETE removes eligible pending records. Mention validation responses such as 400 for malformed JSON, 401 for missing authentication, 403 for insufficient role access, 404 for missing records, 409 for conflicts, and 422 for invalid field values.

## Slide 6: Security

Describe `password_hash()` and `password_verify()`, expiring HMAC-signed bearer tokens, role checks, group scoping, PDO prepared statements, and `.env` configuration. Explain that password hashes are not included in API responses.

## Slide 7: Live Swagger demonstration

1. Open the local Swagger URL and run `GET /api/health`.
2. Log in with the prepared member account using `POST /api/login`; authorize Swagger with the returned bearer token without displaying or saving it in the presentation.
3. Show `GET /api/savings` and `GET /api/fines` to demonstrate that the member token returns only that member's records.
4. Show the member loan application and repayment request operations. If using a disposable demo database, demonstrate one approved write workflow; do not create test transactions in a database that contains real records.
5. If time allows, log in with the prepared administrator account and show group summaries and `GET /api/admin/audit-logs`.

The local health check returned 200 during verification. The full local smoke-check results are in `docs/assessment-verification.md`.

## Slide 8: Scope and questions

State the deployment boundary accurately: this workspace is running on local XAMPP and has no public HTTPS host configured. Explain that the normalized ledger/membership migration remains staged. Invite questions about route design, foreign keys, authentication, authorization, or HTTP status codes.

## Sample technical questions

**What does REST mean here?** The API exposes resources through URLs and uses HTTP methods to read or change them.

**Why use a relational database?** The records have defined relationships, and foreign keys help enforce those relationships.

**What is the difference between authentication and authorization?** Authentication confirms the caller's identity; authorization checks which actions that caller may perform.

**How does the API reduce SQL injection risk?** It uses PDO prepared statements with bound values.

**Why hash passwords?** The database stores password hashes rather than the original passwords.

**What does 401 mean?** The request has no valid authentication token.

**What does 403 mean?** The caller is authenticated but lacks permission for the action or group.

**Is the project deployed publicly?** No. It runs locally on XAMPP. Public HTTPS deployment requires a configured hosting target and production database.
