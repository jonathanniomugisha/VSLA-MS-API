# VSLA-MS API — ITLAD701 Practical Project

## Project overview
A RESTful backend for Village Savings and Loan Associations. It manages groups, members, savings, loan applications, approvals, repayments, fines and group summaries.

## Technology
PHP 8+, MySQL, PDO, Composer, JWT (HS256), Postman and OpenAPI 3.0.

## Requirements
- XAMPP with PHP 8+ and MySQL
- Composer
- Postman

## Installation on XAMPP
1. Copy this folder to `C:\\xampp\\htdocs\\vsla-ms-api`.
2. Start Apache and MySQL.
3. Open phpMyAdmin and import `database/schema.sql`.
4. Open a terminal in the project folder and run `composer install`.
5. Copy `.env.example` to `.env`.
6. Set database credentials and replace `JWT_SECRET` with a long random secret.
   If a browser frontend runs on another origin, add its exact origin (for example `http://localhost:5173`) to `CORS_ALLOWED_ORIGINS` in a comma-separated list.
7. Enable Apache `mod_rewrite` and allow `.htaccess` overrides.
8. Open `http://localhost/VSLA_MS_API/public/swagger.html` to explore the API in Swagger UI. Check `http://localhost/VSLA_MS_API/public/api/health` first; it should return `{"success":true,"data":{"status":"ok","database":"connected","schema":"ready"}}`. The `/api/groups` endpoint requires a Bearer token, so a 401 response before login is expected.

The normalized extension in `database/migrations/001_normalized_modules.sql` is staged for the database/API migration. Do not apply it to the working database until API write paths have been migrated to keep the new membership and ledger tables synchronized; the current API still uses the legacy `users.role` and `users.group_id` compatibility fields.

The current `database/schema.sql` already creates `repayment_requests`. The additive `database/migrations/002_repayment_requests.sql` is only needed for an older database created from a schema version that did not include that table. It uses `CREATE TABLE IF NOT EXISTS`, so it is safe to apply when upgrading such a database.

## Create the first administrator
Do not expose a public admin registration endpoint. Generate a password hash locally:
```bash
php -r "echo password_hash('ChangeThisPassword!', PASSWORD_DEFAULT), PHP_EOL;"
```
Then insert the admin using phpMyAdmin, replacing the hash:
```sql
INSERT INTO users(full_name,email,password_hash,role,status)
VALUES('System Administrator','admin@example.com','PASTE_HASH_HERE','admin','active');
```
Log in using `POST /api/login`.

## Seed local demo data
With the current legacy schema and an active admin already present, run:
```powershell
php database/seed_demo.php
```
The script requires `APP_ENV=local`, creates two fictional groups and 12 role/status demo accounts, and prints each unique temporary password once. Only password hashes are stored. One member in each group is pending and must be activated before login. The script refuses to run if these demo groups or accounts already exist. Run it before the normalized API/database migration is applied.

## Base URL
`http://localhost/VSLA_MS_API/public`

Interactive API documentation: `http://localhost/VSLA_MS_API/public/swagger.html`

Assessment materials: `docs/requirements-analysis.md`, `docs/ERD.md`, `docs/data-dictionary.md`, `docs/assessment-verification.md`, and `docs/presentation-outline.md`.

## Authentication
Send:
`Authorization: Bearer YOUR_JWT_TOKEN`

In Swagger, call `POST /api/login`, copy the returned `data.token`, then select **Authorize** and enter the token. Swagger does not retain authorization after a page reload, which prevents stale tokens from being reused. If a protected request returns `401`, log in again and authorize with the new token.

Members can log in after their account is active and assigned to a group. Public registration creates a pending account; an admin or chairperson must approve it, and an administrator must assign a group if registration omitted `group_id`. In Swagger, call `POST /api/login` with the member's email and password, copy `data.token`, then select **Authorize** and paste the token. The member can then submit their own loan application with `POST /api/loans`, request repayment for their own approved loan with `POST /api/repayment-requests`, and view only their own data with `GET /api/savings`, `GET /api/fines`, `GET /api/loans`, and `GET /api/repayment-requests`. They may omit `group_id` on these list requests; the API scopes results to the authenticated member and rejects attempts to select another group.

## API endpoints

| Method | Endpoint | Access |
|---|---|---|
| POST | /api/register | Public; creates pending member |
| POST | /api/login | Public |
| GET | /api/me | Authenticated |
| GET | /api/health | Public; confirms API and database connectivity |
| GET, POST | /api/groups | Admin only; GET lists all groups |
| GET, PUT, DELETE | /api/groups/{id} | Scoped / admin delete |
| GET, POST | /api/members | Authenticated / admin, chairperson, secretary create |
| GET, PUT, DELETE | /api/members/{id} | Admin can manage any user; chairperson/secretary access is group-scoped |
| PUT | /api/members/{id}/approval | Admin or chairperson approves/suspends |
| PUT | /api/members/{id}/password | Admin resets any user's password |
| PUT | /api/members/{id}/password | Admin resets password for any user/member |
| GET | /api/savings | Members see own records; officers/admin see group records |
| GET | /api/savings/members | Treasurer lists active members in their group for selection |
| POST | /api/savings | Treasurer only records a member's contribution |
| GET, POST | /api/loans | Members see/apply for own loans; officers see group loans |
| GET, PUT | /api/loans/{id}/decision | Chairperson/admin decision |
| DELETE | /api/loans/{id} | Chairperson/admin, pending only |
| GET, POST | /api/repayments | Members see own repayments; treasurer records an approved request |
| GET | /api/repayment-requests | Members see own requests; officers/admin/auditors see the group queue |
| POST | /api/repayment-requests | Members or treasurers submit requests |
| PUT | /api/repayment-requests/{id}/decision | Chairperson approves or rejects |
| GET | /api/fines | Members see own fines; group officers see group fines |
| POST | /api/fines | Chairperson/secretary assigns |
| PUT | /api/fines/{id} | Treasurer/admin marks paid or waived |
| GET | /api/reports/group-summary | Group scoped |
| GET | /api/admin/audit-logs | Admin reviews security and activity events |

Member profile endpoints do not return password hashes. Audit logs record login outcomes and account, group, savings, loan, repayment and fine changes; they are application-level audit records, not host or network intrusion monitoring.

## Example requests

### Register member
```http
POST /api/register
Content-Type: application/json

{
  "full_name": "Aline Uwase",
  "email": "aline@example.com",
  "password": "StrongPass123",
  "phone": "0780000000",
  "group_id": 1
}
```
Response: `201 Created`
```json
{"success":true,"message":"Registration submitted. Wait for group approval.","data":{"user_id":2}}
```

### Login
```http
POST /api/login
Content-Type: application/json

{"email":"admin@example.com","password":"ChangeThisPassword!"}
```
Response includes a JWT token. Use it as a Bearer token for protected endpoints.

### Create group (admin)
```http
POST /api/groups
Authorization: Bearer TOKEN
Content-Type: application/json

{"name":"Twitezimbere VSLA","location":"Gatsibo, Rwanda","meeting_day":"Saturday","share_value":1000}
```

### Approve a pending member (chairperson)
```http
PUT /api/members/2/approval
Authorization: Bearer CHAIRPERSON_TOKEN
Content-Type: application/json

{"status":"active"}
```

### Record savings (treasurer)
```http
GET /api/savings/members
Authorization: Bearer TREASURER_TOKEN
```

Choose a `member_id` from the returned active members, then record the contribution for the meeting date:
```http
POST /api/savings
Authorization: Bearer TOKEN
Content-Type: application/json

{"member_id":2,"amount":5000,"transaction_date":"2026-12-16","note":"Weekly contribution"}
```

### Apply for loan
```http
POST /api/loans
Authorization: Bearer MEMBER_TOKEN
Content-Type: application/json

{"principal":50000,"interest_rate":5,"purpose":"Small business"}
```

Members apply for themselves; their token determines the borrower, so they do not send `member_id`. A chairperson, treasurer, secretary, or admin submitting on a member's behalf must include that borrower's `member_id`. Successful submissions return `status: pending` while waiting for a decision. A member can check `GET /api/loans` to see whether the application is pending, approved, or rejected. The chairperson reviews pending applications with `GET /api/loans?status=pending` and records a decision with `PUT /api/loans/{id}/decision`.

### Approve loan
```http
PUT /api/loans/1/decision
Authorization: Bearer CHAIRPERSON_TOKEN
Content-Type: application/json

{"status":"approved"}
```

### Request a repayment (member or treasurer)
```http
POST /api/repayment-requests
Authorization: Bearer MEMBER_OR_TREASURER_TOKEN
Content-Type: application/json

{"loan_id":1,"amount":10000}
```

Members can request repayment only for their own approved loan. A treasurer can submit a request on behalf of an active borrower in the treasurer's group. List requests with `GET /api/repayment-requests?group_id=1`; members see only their own requests.

### Approve or reject a repayment request (chairperson)
```http
PUT /api/repayment-requests/1/decision
Authorization: Bearer CHAIRPERSON_TOKEN
Content-Type: application/json

{"status":"approved","decision_note":"Reviewed at group meeting"}
```

### Record an approved repayment (treasurer)
```http
POST /api/repayments
Authorization: Bearer TREASURER_TOKEN
Content-Type: application/json

{"request_id":1,"paid_on":"2026-12-16"}
```

The treasurer records the exact amount approved by the chairperson. Posted repayments are listed with `GET /api/repayments?group_id=1`.

### Group summary
```http
GET /api/reports/group-summary
Authorization: Bearer TOKEN
```

## HTTP status codes
- 200 OK: successful read/update
- 201 Created: resource created
- 400 Bad Request: invalid JSON
- 401 Unauthorized: missing/invalid token
- 403 Forbidden: insufficient permissions or inactive account
- 404 Not Found: resource/route not found
- 409 Conflict: duplicate email/group
- 422 Unprocessable Entity: validation failed
- 500 Internal Server Error: unexpected server failure

## Security controls
- Passwords are hashed using `password_hash()` and checked with `password_verify()`.
- JWTs are signed with HMAC-SHA256 and expire.
- PDO prepared statements are used to prevent SQL injection.
- Role-based access control restricts sensitive operations.
- Group scoping prevents a user from reading another group's records.
- Cross-origin browser access is disabled unless the frontend origin is listed in `CORS_ALLOWED_ORIGINS`.
- Sensitive settings are stored in `.env`, which must not be committed or exposed.
- Production must use HTTPS, disable debug output, restrict database privileges and configure backups.

## Testing plan
Test at least:
1. Login with correct and incorrect credentials.
2. Request a protected endpoint without a token (expect 401).
3. Member tries to create savings (expect 403).
4. Treasurer records a valid saving (expect 201).
5. Chairperson approves a pending loan (expect 200).
6. Repayment larger than remaining loan balance (expect 422).
7. User from group A tries to access group B data (expect 403 or 404).
8. Duplicate email registration (expect 409).

## Deployment
Deploy to a PHP hosting service that supports PHP 8+, MySQL and HTTPS:
1. Create a production MySQL database and import schema.sql.
2. Upload application files; keep `.env` outside the public web root where possible.
3. Install Composer dependencies on the server.
4. Set production environment variables and a strong JWT secret.
5. Point the web root to `public/`.
6. Enable HTTPS and set `APP_DEBUG=false`.
7. Test login and the protected group summary endpoint on the live base URL.
8. Record the real deployed base URL in the final report. Do not claim deployment until it has been tested.

### Render with Docker
The repository includes a Dockerfile for Render's Docker web service. In Render, use the repository root as the service root directory and set the Dockerfile path to ./Dockerfile. Set the health check path to /api/health.

Add these environment variables in the Render service settings; do not commit production secrets:

- APP_ENV=production
- APP_DEBUG=false
- DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASS for a MySQL server reachable from Render
- JWT_SECRET set to a long, random value
- JWT_TTL=3600
- CORS_ALLOWED_ORIGINS set to the exact frontend origin, such as the deployed Vercel URL

Render's web service supplies PORT; the container configures Apache to listen on that port and serves the API from public/.

## Limitations to explain honestly
This assessment starter implementation is suitable for a practical demonstration, but it needs further production hardening before real financial use: approval workflow for pending registrations, immutable financial ledger/reversal process, rate limiting, refresh-token/revocation strategy, automated tests, pagination, and stronger audit review. Never use it with real member money until these are implemented and independently tested.
