# Circle React frontend

The Vite app uses the Node API in the parent project.

## Local development

```powershell
Copy-Item .env.example .env
npm install
npm run dev
```

Set `VITE_API_BASE_URL` to the API origin. The default is `http://localhost:3000`.

## Vercel

- Set the project Root Directory to `frontend`.
- Build command: `npm run build`.
- Output directory: `dist`.
- Set `VITE_API_BASE_URL` to the deployed Node API origin.
- Add the Vercel site origin to the API's `CORS_ALLOWED_ORIGINS` setting.
