<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# TrainFlow TH — Course Training Registration & Approval System

ระบบลงทะเบียนอบรมและอนุมัติอัตโนมัติระดับองค์กร พร้อม RBAC, Auto Validation, Dashboard วัดผล KPI/SLA และ Audit Log

View in AI Studio: https://ai.studio/apps/4014978c-e53b-4da8-ac8c-bbd1caa313d5

## Run Locally

**Prerequisites:** Node.js, PostgreSQL

1. Install dependencies:
   - `npm install` (on Windows PowerShell with restricted script policy, use `npm.cmd install`)
2. Configure environment variables:
   - Copy `.env.example` to `.env` and fill in `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`, and `SUPER_ADMIN_EMAIL`.
3. Push database schema to PostgreSQL:
   - `npm run db:push` (or `npm.cmd run db:push`)
4. Run the app:
   - Development: `npm run dev`
   - Production: `npm run build` then `npm run start`
5. Firebase Authentication:
   - Ensure your local domain (e.g. `localhost`) and deployed domains (`*.vercel.app`, `*.up.railway.app`) are added to **Authorized domains** in Firebase Console > Authentication > Settings.

## Deploy to Vercel / Railway

- **Vercel (Full-stack: Frontend + Serverless API):**
  - Ready via `vercel.json` and `api/index.ts`.
  - Set `DATABASE_URL` (or `SQL_HOST`/`SQL_DB_NAME`/`SQL_USER`/`SQL_PASSWORD`) and `SUPER_ADMIN_EMAIL` in Vercel Project Environment Variables.
- **Vercel (Frontend only) + Railway (Backend & PostgreSQL):**
  - Deploy `server.ts` + PostgreSQL on Railway (`npm run build` / `npm run start`).
  - In `vercel.json`, update the `/api/(.*)` rewrite destination to `https://<your-railway-domain>/api/$1`.
