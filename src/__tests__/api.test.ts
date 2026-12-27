import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.ts';
import { db } from '../db/index.ts';
import {
  csvCell,
  isSafeHttpUrl,
  normalizePhone,
  parsePositiveInt,
} from '../lib/helpers.ts';

describe('Helper utilities', () => {
  it('sanitizes CSV formula injection payloads', () => {
    expect(csvCell('=cmd|"/C calc"!A0')).toBe(`"'=cmd|""/C calc""!A0"`);
    expect(csvCell('+1234')).toBe(`"'+1234"`);
    expect(csvCell('-SUM(A1:A2)')).toBe(`"'-SUM(A1:A2)"`);
    expect(csvCell('@evil')).toBe(`"'@evil"`);
    expect(csvCell('สมชาย ใจดี')).toBe('"สมชาย ใจดี"');
  });

  it('normalizes Thai phone numbers', () => {
    expect(normalizePhone('081-234-5678')).toBe('0812345678');
    expect(normalizePhone('+66 81 234 5678')).toBe('+66812345678');
  });

  it('validates safe http/https URLs only', () => {
    expect(isSafeHttpUrl('')).toBe(true);
    expect(isSafeHttpUrl('https://example.com/doc.pdf')).toBe(true);
    expect(isSafeHttpUrl('http://example.com')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>')).toBe(false);
  });

  it('parses positive integers safely', () => {
    expect(parsePositiveInt('42')).toBe(42);
    expect(parsePositiveInt('0')).toBeNull();
    expect(parsePositiveInt('-5')).toBeNull();
    expect(parsePositiveInt('12abc')).toBeNull();
    expect(parsePositiveInt(undefined)).toBeNull();
  });
});

describe('API Endpoints & Security', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('GET /api/health returns 200 with db connected and helmet headers', async () => {
    vi.spyOn(db, 'execute').mockResolvedValueOnce([] as never);
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'connected' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('GET /api/health returns 503 when database probe fails', async () => {
    vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('DB down'));
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'error', db: 'disconnected' });
  });

  it('rejects unauthenticated requests to protected routes with 401', async () => {
    const endpoints = [
      { method: 'get' as const, path: '/api/me' },
      { method: 'get' as const, path: '/api/courses' },
      { method: 'get' as const, path: '/api/users' },
      { method: 'get' as const, path: '/api/audit-logs' },
      { method: 'get' as const, path: '/api/reports/registrations.csv' },
      { method: 'post' as const, path: '/api/registrations/check-in' },
    ];

    for (const ep of endpoints) {
      const res = await request(app)[ep.method](ep.path);
      expect(res.status).toBe(401);
      expect(res.body.error).toBeTruthy();
    }
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const res = await request(app).get('/api/non-existent-route');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'ไม่พบ API ที่เรียกใช้งาน' });
  });

  it('returns 400 for malformed JSON payloads', async () => {
    const res = await request(app)
      .post('/api/registrations/validate')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง' });
  });
});
