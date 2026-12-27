import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { courses, registrations } from '../db/schema.ts';
import { recordAuditLog } from '../db/audit.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { csvCell, getClientMeta } from '../lib/helpers.ts';

export const reportsRouter = Router();

reportsRouter.get('/reports/registrations.csv', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        regCode: registrations.regCode,
        courseCode: courses.code,
        courseName: courses.name,
        applicantName: registrations.applicantName,
        applicantEmail: registrations.applicantEmail,
        applicantPhone: registrations.applicantPhone,
        company: registrations.company,
        position: registrations.position,
        status: registrations.status,
        emailStatus: registrations.emailStatus,
        submittedAt: registrations.submittedAt,
        reviewedAt: registrations.reviewedAt,
        approvedAt: registrations.approvedAt,
        rejectReason: registrations.rejectReason,
        qrToken: registrations.qrToken,
      })
      .from(registrations)
      .innerJoin(courses, eq(registrations.courseId, courses.id))
      .orderBy(desc(registrations.submittedAt));

    const header = [
      'รหัสใบสมัคร',
      'รหัสหลักสูตร',
      'ชื่อหลักสูตร',
      'ชื่อ-นามสกุล',
      'อีเมล',
      'เบอร์โทร',
      'บริษัท/หน่วยงาน',
      'ตำแหน่ง',
      'สถานะคำขอ',
      'สถานะอีเมล',
      'เวลาที่สมัคร',
      'เวลาที่ตรวจสอบ',
      'เวลาที่อนุมัติ/ปฏิเสธ',
      'เหตุผลปฏิเสธ',
      'รหัสเช็กอิน QR',
    ];

    const lines = [
      header.map(csvCell).join(','),
      ...rows.map((r) =>
        [
          r.regCode,
          r.courseCode,
          r.courseName,
          r.applicantName,
          r.applicantEmail,
          r.applicantPhone,
          r.company,
          r.position,
          r.status,
          r.emailStatus,
          r.submittedAt?.toISOString() ?? '',
          r.reviewedAt?.toISOString() ?? '',
          r.approvedAt?.toISOString() ?? '',
          r.rejectReason,
          r.qrToken,
        ]
          .map(csvCell)
          .join(','),
      ),
    ];

    await recordAuditLog({
      actor: req.currentUser!,
      action: 'EXPORT_CSV',
      targetType: 'REPORT',
      targetId: 'registrations.csv',
      detail: `ส่งออกรายงานใบสมัครทั้งหมด ${rows.length} รายการ`,
      ipOrDevice: getClientMeta(req),
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="training-registrations-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (error) {
    console.error('Failed to export CSV:', error);
    res.status(500).json({ error: 'ไม่สามารถส่งออกไฟล์ CSV ได้' });
  }
});
