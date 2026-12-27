import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './src/app.ts';
import { seedSampleData } from './src/db/seed.ts';
import { startEmailRetryScheduler } from './src/lib/email-retry.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = createApp();

async function startServer() {
  try {
    const seedResult = await seedSampleData({ onlyIfEmpty: true });
    if (!seedResult.skipped) {
      console.log(
        `Seeded ${seedResult.coursesInserted} courses and ${seedResult.registrationsInserted} registrations.`,
      );
    }
  } catch (err) {
    console.warn('Auto-seed skipped due to database error:', err);
  }

  startEmailRetryScheduler();

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get(/.*/, (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`TrainFlow TH server listening on http://0.0.0.0:${port}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}

export { app };
export default app;
