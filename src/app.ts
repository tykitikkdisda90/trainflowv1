import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { sql } from 'drizzle-orm';
import { db } from './db/index.ts';
import { coursesRouter } from './routes/courses.ts';
import { registrationsRouter } from './routes/registrations.ts';
import { adminRouter } from './routes/admin.ts';
import { reportsRouter } from './routes/reports.ts';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  const allowedOrigins = (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (allowedOrigins.length > 0) {
    app.use((req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 150,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => req.path === '/health',
    message: { error: 'มีการเรียกใช้งาน API บ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง' },
  });

  const registrationWriteLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'มีการส่งคำขอลงทะเบียนถี่เกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง' },
  });

  app.use('/api', apiLimiter);
  app.post('/api/registrations', registrationWriteLimiter);
  app.post('/api/registrations/validate', registrationWriteLimiter);

  app.use('/api', coursesRouter);
  app.use('/api', registrationsRouter);
  app.use('/api', adminRouter);
  app.use('/api', reportsRouter);

  app.get('/api/health', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.json({ status: 'ok', db: 'connected' });
    } catch (error) {
      console.error('Health check database probe failed:', error);
      res.status(503).json({ status: 'error', db: 'disconnected' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'ไม่พบ API ที่เรียกใช้งาน' });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง' });
      return;
    }
    if (req.path.startsWith('/api')) {
      console.error('Unhandled API error:', err);
      res.status(500).json({ error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
      return;
    }
    next(err);
  });

  return app;
}
