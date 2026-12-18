# Practical assessment completion and verification

**Assessment:** ITLAD701 Practical Project, API Development  
**Verification date:** 17 December 2026

The brief numbers its work as Tasks 1-5, 7, and 8. It does not include a Task 6, so this record follows the numbering in the supplied brief.

## Requirement coverage

| Task | Project evidence | Result |
|---|---|---|
| 1. Problem and requirements | `requirements-analysis.md` defines the problem, objectives, intended roles, and implemented functional requirements. | Covered |
| 2. Database design | `ERD.md`, `data-dictionary.md`, and `database/schema.sql` document MySQL tables, keys, foreign keys, and constraints. The running database passes the API schema health check. | Covered |
| 3. API design and development | PHP 8/PDO handlers implement JSON endpoints for groups, members, savings, loans, repayment requests, repayments, fines, reports, and administration. | Covered |
| 4. Security | Password hashing, expiring HS256 bearer tokens, role and group checks, prepared statements, and environment-based configuration are implemented. | Covered for the assessment scope |
| 5. API documentation | `docs/openapi.yaml` describes the API and `public/swagger.html` provides the interactive documentation. | Covered |
| 7. Deployment | XAMPP serves the project locally and the health endpoint confirms database and schema availability. | Local deployment verified; public production deployment remains unconfigured |
| 8. Presentation and demonstration | `presentation-outline.md` contains a talk track, Swagger demonstration sequence, security explanation, and sample technical questions. | Prepared for the presenter |

## Smoke checks performed

These requests did not create, update, or delete database records.
Run the repeatable checks from the project root with `php tests/smoke.php`. Supply a different base URL as the first argument when needed.

| Check | Result |
|---|---:|
| `GET /api/health` | 200. API, database, and required schema reported ready. |
| `GET /api/me` without a bearer token | 401. Protected request rejected. |
| `POST /api/login` with malformed JSON | 400. Invalid JSON rejected. |
| `POST /api/health` | 405. Unsupported method rejected. |
| Authenticated `GET /api/members?group_id=1` in the existing Swagger session | 200. Protected route returned successfully. |
| PHP syntax check across application, seed, and public PHP files | Passed. |

These are local smoke checks, not an automated regression suite or independent security review.

## Deployment boundary

Swagger UI: `http://localhost/VSLA_MS_API/public/swagger.html`  
API base URL: `http://localhost/VSLA_MS_API/public`  
Health check: `http://localhost/VSLA_MS_API/public/api/health`

This URL works on the XAMPP host. It is not a public HTTPS deployment. The brief's production-hosting requirement needs an authorized hosting target, production database credentials, and TLS configuration; none are present in this workspace, so no public deployment is claimed.
