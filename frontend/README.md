# Circle frontend

This static dashboard uses the VSLA-MS API in the parent project.

## Vercel setup

- Import the GitHub repository into Vercel and set the Root Directory to frontend.
- Keep the build command as npm run build and the output directory as dist.
- Set API_BASE_URL to the backend base URL, including /public when the PHP app is served from that folder. For example: https://your-api.example.com.
- After deployment, add the Vercel production origin to the backend's CORS_ALLOWED_ORIGINS setting.

If API_BASE_URL is left blank, open API settings in the app and enter the backend URL. That value is saved in the current browser.

The dashboard uses the API's existing login, member, group, savings, loan, repayment, fine, report and audit endpoints. It does not contain or deploy a database.
