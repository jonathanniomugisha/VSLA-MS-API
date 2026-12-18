# VSLA Circle

Village savings group management with a React frontend, a Node.js REST API and PostgreSQL storage.

## Technology

- React 18 and Vite (`frontend/`)
- Node.js 20+, Express and JWT (`server/`)
- Prisma ORM 7 and the PostgreSQL driver adapter for registration, sign-in, and account lookup
- PostgreSQL (`database/schema.postgres.sql`)

The API keeps the existing `/api/...` routes and response shapes. Authentication uses Prisma; the existing savings and lending endpoints still use the PostgreSQL driver directly and can be migrated to Prisma as those modules are updated. Existing PHP files are retained as a reference during the move; the Docker service runs the Node API.

## Run locally

Install Node.js 24 or later and configure `NEON_DATABASE_URL` or `DATABASE_URL` in `.env` to the Neon PostgreSQL URL for this project. `NEON_DATABASE_URL` takes precedence when a deployment platform manages `DATABASE_URL`. Keep the URL private and out of source control. In the project root:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm install
```

Set a random `JWT_SECRET` of at least 32 characters and the frontend origin in `CORS_ALLOWED_ORIGINS`. Generate Prisma Client, then apply the PostgreSQL schema. The schema command is idempotent and creates missing tables without clearing existing records.

```powershell
npm run prisma:generate
npm run db:setup
npm start
```

The API runs at `http://localhost:3000`. Its root endpoint shows the service name and links to health and API documentation. Its health endpoint is `http://localhost:3000/api/health`.
Swagger UI is served at `http://localhost:3000/api/docs` and reads the OpenAPI spec from `/docs/openapi.yaml`.

In another terminal, set up the React app:

```powershell
Set-Location frontend
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm install
npm run dev
```

Open `http://localhost:5173`. `VITE_API_BASE_URL` defaults to `http://localhost:3000`; set `CORS_ALLOWED_ORIGINS=http://localhost:5173` in the API `.env`.

The local API allows loopback browser origins during development. The deployed Circle Vercel origin (`https://vsla-circle-frontend.vercel.app`) and this project's Vercel previews under the `jonathan-429f` account are allowed; add any other custom frontend domains to `CORS_ALLOWED_ORIGINS`.

## Sign-up and sign-in

`POST /api/register` creates a member account with a bcrypt password hash and `pending` status. Public sign-up cannot assign an administrator role. An administrator must approve the member and assign the member to a group before the account can sign in. `POST /api/login` verifies the saved password hash, active status, and group assignment, then returns a signed bearer token and the account role. The frontend sends administrators to `/admin/dashboard`; customer/member accounts stay on their current page.

## Create the first administrator

The existing active administrator was copied with the original password hash. For a completely empty database, generate a bcrypt hash using the installed Node packages:

```powershell
node -e "import('bcryptjs').then(async b => console.log(await b.hash('ReplaceThisWithAStrongPassword!', 12)))"
```

Insert that hash into PostgreSQL, replacing the sample values:

```sql
INSERT INTO users(full_name,email,password_hash,role,status)
VALUES ('System Administrator','admin@example.com','PASTE_BCRYPT_HASH_HERE','admin','active');
```

Do not use a real password in shell history or commit its hash to source control.

## Move existing MySQL records

The schema and API now use PostgreSQL. `scripts/migrate-mysql-to-postgres.js` copies the eight existing application tables, including user password hashes and audit history, to an **empty** PostgreSQL schema. It does not delete or alter the MySQL source. It stops before writing if any target application table already contains rows.

1. Create an empty PostgreSQL database and set its `DATABASE_URL` (or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`) in the environment.
2. Set `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, and `MYSQL_PASSWORD` for the current MySQL source. The script also reads the old local `DB_*` values as a source fallback when `MYSQL_*` is not set.
3. Run `npm run db:setup` to create missing PostgreSQL tables.
4. Run `npm run migrate:mysql-to:postgres` once, only when the destination tables are empty.

If the MySQL host requires a custom certificate, set `MYSQL_SSL_CA_PATH` to that CA certificate file. The importer verifies TLS certificates; it does not turn off certificate validation. The destination must be empty so the script can preserve row IDs and reset identity sequences without mixing records.

## Deploy the API on EthioDeploy

The API listens on `0.0.0.0` and reads the platform-provided `PORT`. The repository's Dockerfile builds the Prisma client, applies the idempotent PostgreSQL schema at container startup, and starts the API. EthioDeploy builds the Dockerfile from the repository root and deploys each pushed commit to the project's configured branch.

1. In EthioDeploy, create or open the project connected to `jonathanniomugisha/VSLA-MS-API` and confirm its root directory is the repository root.
2. In the project's environment settings, configure `DATABASE_URL` or `NEON_DATABASE_URL` with the intended PostgreSQL connection string and set `JWT_SECRET` to a new random value of at least 32 characters. Keep `APP_DEBUG=false`. Add any production frontend origin to `CORS_ALLOWED_ORIGINS`. Do not upload the local `.env` file or commit credentials.
3. Deploy the default branch and wait for the platform health check. Check `/api/health`; it must report the database connected and schema ready. The service root `/` lists links to health and Swagger UI.

The API container does not serve the frontend. Keep `frontend/` on its Vercel project, set `VITE_API_BASE_URL` there to the deployed API origin, and redeploy the frontend. The default Circle Vercel origin is already allowed; add any custom Vercel domain to `CORS_ALLOWED_ORIGINS`. A frontend build uses `npm run build` in `frontend/` and writes `frontend/dist`.

The existing MySQL records have been copied to the configured Neon database: 3 groups, 21 users, 5 savings records, 3 loans, 2 fines, and 114 audit logs. The MySQL source remains unchanged.

## API routes

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/register` | Submit a pending member registration |
| GET | `/api/public/groups` | List groups a new member may request to join |
| POST | `/api/login` | Sign in and receive a bearer token |
| GET | `/api/health` | Check API, PostgreSQL connection and schema |
| GET | `/api/me` | Get the signed-in user |
| GET, POST | `/api/groups` | List and create groups (admin) |
| GET, PUT, DELETE | `/api/groups/:id` | Read, update or delete a group |
| GET, POST | `/api/members` | List members and add a member |
| GET, PUT, DELETE | `/api/members/:id` | Read, update or delete a member |
| PUT | `/api/members/:id/approval` | Approve or suspend a member |
| PUT | `/api/members/:id/password` | Reset a password (admin) |
| GET, POST | `/api/savings` | List savings and record contributions |
| GET | `/api/savings/members` | List active members for contribution entry |
| GET, POST | `/api/loans` | List and submit loan applications |
| PUT, DELETE | `/api/loans/:id/decision`, `/api/loans/:id` | Decide or remove a pending loan |
| GET, POST | `/api/repayment-requests` | List and submit repayment requests |
| PUT | `/api/repayment-requests/:id/decision` | Approve or reject a repayment request |
| GET, POST | `/api/repayments` | List repayments and record an approved request |
| GET, POST | `/api/fines` | List and assign fines |
| PUT | `/api/fines/:id` | Mark a fine paid or waived |
| GET | `/api/reports/group-summary` | Show the group dashboard totals |
| GET | `/api/admin/audit-logs` | List the admin audit log |
