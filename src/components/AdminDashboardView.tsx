import React, { useState } from 'react';
import { Download, Check, X, RotateCcw, Eye, ClipboardCheck, Award, QrCode } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  type AppUser,
  type CourseItem,
  type DashboardMetrics,
  type RegistrationItem,
  STATUS_LABELS,
  STATUS_TEXT_COLOR,
  EMAIL_STATUS_LABELS,
  EMAIL_STATUS_TEXT_COLOR,
  formatThaiDate,
} from '../types.ts';

interface AdminDashboardViewProps {
  mode: 'dashboard' | 'registrations';
  user: AppUser;
  metrics: DashboardMetrics | null;
  courses: CourseItem[];
  registrations: RegistrationItem[];
  staffHasNoAssignments: boolean;
  loading: boolean;
  onRefresh: () => void;
}

export function AdminDashboardView({
  mode,
  user,
  metrics,
  courses,
  registrations,
  staffHasNoAssignments,
  loading,
  onRefresh,
}: AdminDashboardViewProps) {
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [emailFilter, setEmailFilter] = useState('ALL');
  const [courseFilter, setCourseFilter] = useState('ALL');

  const [inspectReg, setInspectReg] = useState<RegistrationItem | null>(null);
  const [rejectTarget, setRejectTarget] = useState<RegistrationItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [reviewTarget, setReviewTarget] = useState<RegistrationItem | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [actionBusyId, setActionBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInToken, setCheckInToken] = useState('');
  const [checkInBusy, setCheckInBusy] = useState(false);
  const [checkInResult, setCheckInResult] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const assignedCourseIds = new Set(
    courses.filter((c) => c.assignedStaffIds?.includes(user.id)).map((c) => c.id),
  );

  const filtered = registrations.filter((r) => {
    if (user.role === 'STAFF' && !assignedCourseIds.has(r.courseId)) {
      return false;
    }
    const matchStatus = statusFilter === 'ALL' || r.status === statusFilter;
    const matchEmail = emailFilter === 'ALL' || r.emailStatus === emailFilter;
    const matchCourse = courseFilter === 'ALL' || String(r.courseId) === courseFilter;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      r.regCode.toLowerCase().includes(q) ||
      r.applicantName.toLowerCase().includes(q) ||
      r.applicantEmail.toLowerCase().includes(q) ||
      r.company.toLowerCase().includes(q) ||
      (r.courseName || '').toLowerCase().includes(q) ||
      (r.courseCode || '').toLowerCase().includes(q);
    return matchStatus && matchEmail && matchCourse && matchSearch;
  });

  const runAction = async (
    regId: number,
    path: string,
    body?: Record<string, unknown>,
    successMsg?: string,
  ) => {
    setActionBusyId(regId);
    setFeedback(null);
    try {
      const res = await authFetch(path, {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'ไม่สามารถดำเนินการได้' });
        return false;
      }
      if (data.emailResult?.status === 'FAILED') {
        setFeedback({
          type: 'err',
          text: `${successMsg ? `${successMsg} — ` : ''}ส่งอีเมลไม่สำเร็จ: ${data.emailResult.error || 'โปรดตรวจสอบการตั้งค่า Resend'}`,
        });
      } else if (data.emailResult?.status === 'PENDING' && path.endsWith('/retry-email')) {
        setFeedback({
          type: 'err',
          text: data.emailResult.error || 'ยังไม่ได้ตั้งค่าผู้ให้บริการอีเมล (RESEND_API_KEY / EMAIL_FROM)',
        });
      } else {
        setFeedback({ type: 'ok', text: successMsg || 'ดำเนินการเรียบร้อยแล้ว' });
      }
      onRefresh();
      return true;
    } catch {
      setFeedback({ type: 'err', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อ' });
      return false;
    } finally {
      setActionBusyId(null);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/reports/registrations.csv');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setFeedback({ type: 'err', text: data.error || 'ส่งออกไฟล์ไม่สำเร็จ' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `training-registrations-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({ type: 'ok', text: 'ส่งออกรายงาน CSV เรียบร้อยแล้ว (รองรับภาษาไทยใน Excel)' });
      onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'ไม่สามารถดาวน์โหลดไฟล์ CSV ได้' });
    } finally {
      setExporting(false);
    }
  };

  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = checkInToken.trim();
    if (!token) return;
    setCheckInBusy(true);
    setCheckInResult(null);
    try {
      const res = await authFetch('/api/registrations/check-in', {
        method: 'POST',
        body: JSON.stringify({ qrToken: token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCheckInResult({ type: 'err', text: data.error || 'ไม่สามารถเช็กอินได้' });
        return;
      }
      const reg = data.registration as RegistrationItem | undefined;
      setCheckInResult({
        type: 'ok',
        text: reg
          ? `เช็กอินสำเร็จ: ${reg.applicantName} (${reg.regCode})`
          : 'บันทึกการเช็กอินเรียบร้อยแล้ว',
      });
      setCheckInToken('');
      onRefresh();
    } catch {
      setCheckInResult({ type: 'err', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อ' });
    } finally {
      setCheckInBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`p-3 rounded-md border text-sm flex items-center justify-between gap-4 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {staffHasNoAssignments && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-md text-sm text-amber-900">
          บัญชีเจ้าหน้าที่ (Staff) ของคุณยังไม่ได้รับมอบหมายให้ดูแลหลักสูตรใด กรุณาติดต่อ Admin เพื่อกำหนดหลักสูตรที่รับผิดชอบ
        </div>
      )}

      {mode === 'dashboard' && metrics && (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs text-slate-500">เวลาตรวจสอบเฉลี่ย (เป้าหมาย ≤ 3 นาที)</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-2">
                {metrics.kpis.avgReviewMinutes !== null ? `${metrics.kpis.avgReviewMinutes} นาที` : '—'}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                จากรายการที่ตรวจแล้ว {metrics.kpis.reviewSampleSize} รายการ
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs text-slate-500">SLA อนุมัติเฉลี่ย (เป้าหมาย ≤ 24 ชม.)</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-2">
                {metrics.kpis.avgApprovalHours !== null ? `${metrics.kpis.avgApprovalHours} ชม.` : '—'}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                จากคำขอที่พิจารณาแล้ว {metrics.kpis.approvalSampleSize} รายการ
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs text-slate-500">รอตรวจสอบ / รออนุมัติ</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#1E3A5F] mt-2">
                {metrics.totals.waitingValidation + metrics.totals.waitingApproval}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                รอตรวจ {metrics.totals.waitingValidation} · รออนุมัติ {metrics.totals.waitingApproval}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs text-slate-500">อัตราการใช้ที่นั่งรวม</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-2">
                {metrics.kpis.seatUtilizationPercent}%
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                อนุมัติแล้ว {metrics.kpis.totalOccupiedSeats} / {metrics.kpis.totalSeats} ที่นั่ง
              </div>
            </div>
          </div>

          {/* Secondary Status Totals */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 text-xs">
            <div>
              <div className="text-slate-500">คำขอทั้งหมด</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-[#0F172A] mt-0.5">{metrics.totals.registrations}</div>
            </div>
            <div>
              <div className="text-slate-500">อนุมัติแล้ว</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">{metrics.totals.approved}</div>
            </div>
            <div>
              <div className="text-slate-500">เสร็จสิ้น</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-800 mt-0.5">{metrics.totals.completed}</div>
            </div>
            <div>
              <div className="text-slate-500">ปฏิเสธคำขอ</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-rose-700 mt-0.5">{metrics.totals.rejected}</div>
            </div>
            <div>
              <div className="text-slate-500">อีเมลส่งสำเร็จ</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">{metrics.totals.emailSent}</div>
            </div>
            <div>
              <div className="text-slate-500">อีเมลรอส่ง / ล้มเหลว</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-amber-700 mt-0.5">
                {metrics.totals.emailPending} / {metrics.totals.emailFailed}
              </div>
            </div>
          </div>

          {!metrics.emailConfigured && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
              คิวแจ้งเตือนอีเมลทำงานในโหมดบันทึกคิว (Pending Queue) — เมื่อกำหนด <span className="font-mono">RESEND_API_KEY</span> และ <span className="font-mono">EMAIL_FROM</span> บนเซิร์ฟเวอร์ ระบบจะส่งอีเมลอัตโนมัติพร้อมปุ่มลองส่งซ้ำทันที
            </div>
          )}

          {/* Course Seat Utilization */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#0F172A]">สัดส่วนที่นั่งแยกตามหลักสูตร</h2>
              <span className="text-xs text-slate-500 tabular-nums">{metrics.courseBreakdown.length} หลักสูตร</span>
            </div>
            <div className="divide-y divide-slate-100">
              {metrics.courseBreakdown.map((c) => {
                const pct = c.maxSeats > 0 ? Math.min(Math.round((c.registeredCount / c.maxSeats) * 100), 100) : 0;
                const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = checkInToken.trim();
    if (!token) return;
    setCheckInBusy(true);
    setCheckInResult(null);
    try {
      const res = await authFetch('/api/registrations/check-in', {
        method: 'POST',
        body: JSON.stringify({ qrToken: token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCheckInResult({ type: 'err', text: data.error || 'ไม่สามารถเช็กอินได้' });
        return;
      }
      const reg = data.registration as RegistrationItem | undefined;
      setCheckInResult({
        type: 'ok',
        text: reg
          ? `เช็กอินสำเร็จ: ${reg.applicantName} (${reg.regCode})`
          : 'บันทึกการเช็กอินเรียบร้อยแล้ว',
      });
      setCheckInToken('');
      onRefresh();
    } catch {
      setCheckInResult({ type: 'err', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อ' });
    } finally {
      setCheckInBusy(false);
    }
  };

  return (
                  <div key={c.courseId} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="sm:w-2/5 min-w-0">
                      <div className="text-xs font-mono text-slate-500">{c.code}</div>
                      <div className="text-sm font-medium text-[#0F172A] truncate">{c.name}</div>
                    </div>
                    <div className="flex-1 flex items-center gap-3">
                      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-[#1E3A5F]" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-700 w-24 text-right shrink-0">
                        {c.registeredCount}/{c.maxSeats} ({pct}%)
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 sm:w-28 sm:text-right shrink-0 tabular-nums">
                      รอดำเนินการ {c.pendingCount}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Queue Filter & Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหารหัสใบสมัคร, ชื่อ, อีเมล, หน่วยงาน..."
              className="w-full sm:w-64 px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            >
              <option value="ALL">ทุกสถานะคำขอ</option>
              <option value="WAITING_VALIDATION">รอตรวจสอบข้อมูล</option>
              <option value="WAITING_APPROVAL">รออนุมัติ</option>
              <option value="APPROVED">อนุมัติแล้ว</option>
              <option value="REJECTED">ปฏิเสธคำขอ</option>
              <option value="COMPLETED">เสร็จสิ้นการอบรม</option>
              <option value="CANCELLED">ยกเลิกแล้ว</option>
            </select>
            <select
              value={emailFilter}
              onChange={(e) => setEmailFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            >
              <option value="ALL">ทุกสถานะอีเมล</option>
              <option value="PENDING">รอส่งแจ้งเตือน</option>
              <option value="SENT">ส่งอีเมลแล้ว</option>
              <option value="FAILED">ส่งไม่สำเร็จ</option>
            </select>
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-md max-w-[220px]"
            >
              <option value="ALL">ทุกหลักสูตร</option>
              {courses.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.code}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCheckInToken('');
                setCheckInResult(null);
                setCheckInOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-1.5 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md whitespace-nowrap cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
              เช็กอิน QR
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={exporting}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-1.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {exporting ? 'กำลังส่งออก...' : 'Export CSV'}
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">รหัสใบสมัคร</th>
                <th className="py-3 px-4 whitespace-nowrap">ผู้สมัคร</th>
                <th className="py-3 px-4 whitespace-nowrap">หลักสูตร</th>
                <th className="py-3 px-4 whitespace-nowrap">สถานะคำขอ</th>
                <th className="py-3 px-4 whitespace-nowrap">สถานะอีเมล</th>
                <th className="py-3 px-4 whitespace-nowrap">วันที่ส่ง</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">การดำเนินการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    กำลังโหลดข้อมูล...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    ไม่พบรายการลงทะเบียนที่ตรงกับตัวกรอง
                  </td>
                </tr>
              ) : (
                filtered.map((reg) => {
                  const busy = actionBusyId === reg.id;
                  const canReview = ['SUBMITTED', 'WAITING_VALIDATION'].includes(reg.status);
                  const canApprove = isAdmin && ['WAITING_VALIDATION', 'WAITING_APPROVAL', 'SUBMITTED'].includes(reg.status);
                  const canReject = isAdmin && ['WAITING_VALIDATION', 'WAITING_APPROVAL', 'SUBMITTED', 'APPROVED'].includes(reg.status);
                  const canRetryEmail = isAdmin && (reg.status === 'APPROVED' || reg.status === 'REJECTED') && reg.emailStatus !== 'SENT';
                  const canComplete = isAdmin && reg.status === 'APPROVED';

                  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = checkInToken.trim();
    if (!token) return;
    setCheckInBusy(true);
    setCheckInResult(null);
    try {
      const res = await authFetch('/api/registrations/check-in', {
        method: 'POST',
        body: JSON.stringify({ qrToken: token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCheckInResult({ type: 'err', text: data.error || 'ไม่สามารถเช็กอินได้' });
        return;
      }
      const reg = data.registration as RegistrationItem | undefined;
      setCheckInResult({
        type: 'ok',
        text: reg
          ? `เช็กอินสำเร็จ: ${reg.applicantName} (${reg.regCode})`
          : 'บันทึกการเช็กอินเรียบร้อยแล้ว',
      });
      setCheckInToken('');
      onRefresh();
    } catch {
      setCheckInResult({ type: 'err', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อ' });
    } finally {
      setCheckInBusy(false);
    }
  };

  return (
                    <tr key={reg.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {reg.regCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#0F172A] whitespace-nowrap">{reg.applicantName}</div>
                        <div className="text-xs text-slate-500 whitespace-nowrap">{reg.company}</div>
                      </td>
                      <td className="py-3 px-4 max-w-[240px]">
                        <div className="text-xs font-mono text-slate-500">{reg.courseCode}</div>
                        <div className="text-sm text-slate-800 truncate">{reg.courseName}</div>
                      </td>
                      <td className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${STATUS_TEXT_COLOR[reg.status]}`}>
                        {STATUS_LABELS[reg.status]}
                      </td>
                      <td
                        className={`py-3 px-4 text-xs whitespace-nowrap ${EMAIL_STATUS_TEXT_COLOR[reg.emailStatus]}`}
                        title={reg.emailLastError || undefined}
                      >
                        {reg.status === 'APPROVED' || reg.status === 'REJECTED'
                          ? `${EMAIL_STATUS_LABELS[reg.emailStatus]}${reg.emailRetryCount > 0 ? ` (${reg.emailRetryCount})` : ''}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
                        {formatThaiDate(reg.submittedAt, true)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectReg(reg)}
                            title="ดูรายละเอียด"
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {canReview && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setReviewTarget(reg);
                                setReviewNote('');
                              }}
                              title="ตรวจสอบข้อมูล (Staff Review)"
                              className="p-1.5 text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                            >
                              <ClipboardCheck className="w-4 h-4" />
                            </button>
                          )}

                          {canApprove && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(reg.id, `/api/registrations/${reg.id}/approve`, {}, `อนุมัติคำขอ ${reg.regCode} เรียบร้อยแล้ว`)
                              }
                              title="อนุมัติคำขอ"
                              className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          )}

                          {canReject && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setRejectTarget(reg);
                                setRejectReason('');
                              }}
                              title="ปฏิเสธคำขอ"
                              className="p-1.5 text-rose-700 hover:bg-rose-50 rounded cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}

                          {canComplete && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(reg.id, `/api/registrations/${reg.id}/complete`, {}, `บันทึกเสร็จสิ้นการอบรม ${reg.regCode}`)
                              }
                              title="ยืนยันเข้าร่วมอบรมเสร็จสิ้น"
                              className="p-1.5 text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
                            >
                              <Award className="w-4 h-4" />
                            </button>
                          )}

                          {canRetryEmail && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(reg.id, `/api/registrations/${reg.id}/retry-email`, {}, `บันทึกการลองส่งอีเมลซ้ำ ${reg.regCode}`)
                              }
                              title="ลองส่งอีเมลแจ้งผลซ้ำ"
                              className="p-1.5 text-amber-700 hover:bg-amber-50 rounded cursor-pointer"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inspect Detail Modal */}
      {inspectReg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-xs font-mono text-slate-500">{inspectReg.regCode}</div>
                <h2 className="text-base font-semibold text-[#0F172A]">{inspectReg.applicantName}</h2>
              </div>
              <button type="button" onClick={() => setInspectReg(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div><span className="text-slate-500 block">หลักสูตร</span>{inspectReg.courseCode} · {inspectReg.courseName}</div>
                <div><span className="text-slate-500 block">สถานะคำขอ</span><strong className={STATUS_TEXT_COLOR[inspectReg.status]}>{STATUS_LABELS[inspectReg.status]}</strong></div>
                <div><span className="text-slate-500 block">อีเมล</span>{inspectReg.applicantEmail}</div>
                <div><span className="text-slate-500 block">เบอร์โทร</span><span className="font-mono tabular-nums">{inspectReg.applicantPhone}</span></div>
                <div><span className="text-slate-500 block">บริษัท/หน่วยงาน</span>{inspectReg.company}</div>
                <div><span className="text-slate-500 block">ตำแหน่ง</span>{inspectReg.position}</div>
                <div><span className="text-slate-500 block">สถานะอีเมล</span>{EMAIL_STATUS_LABELS[inspectReg.emailStatus]}</div>
                <div><span className="text-slate-500 block">รหัส QR เช็กอิน</span><span className="font-mono">{inspectReg.qrToken || '—'}</span></div>
                <div><span className="text-slate-500 block">ผู้ตรวจสอบ</span>{inspectReg.reviewedByName || '—'} ({formatThaiDate(inspectReg.reviewedAt, true)})</div>
                <div><span className="text-slate-500 block">ผู้อนุมัติ</span>{inspectReg.approvedByName || '—'} ({formatThaiDate(inspectReg.approvedAt, true)})</div>
              </div>
              {inspectReg.attachmentUrl && (
                <div className="pt-2 border-t border-slate-100 text-xs">
                  <span className="text-slate-500 block mb-0.5">ไฟล์แนบ</span>
                  <a
                    href={inspectReg.attachmentUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-blue-700 underline break-all"
                  >
                    {inspectReg.attachmentUrl}
                  </a>
                </div>
              )}
              {inspectReg.notes && (
                <div className="pt-2 border-t border-slate-100 text-xs">
                  <span className="text-slate-500 block mb-0.5">หมายเหตุผู้สมัคร</span>
                  <p className="text-slate-700">{inspectReg.notes}</p>
                </div>
              )}
              {inspectReg.emailLastError && (
                <div
                  className={`p-3 rounded text-xs border ${
                    inspectReg.emailStatus === 'FAILED'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  บันทึกการส่งอีเมล: {inspectReg.emailLastError}
                </div>
              )}
              {inspectReg.rejectReason && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded text-xs text-rose-800">
                  เหตุผลปฏิเสธ: {inspectReg.rejectReason}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Staff Review Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6">
            <h2 className="text-base font-semibold text-[#0F172A]">ตรวจสอบข้อมูลผู้สมัคร</h2>
            <p className="text-xs text-slate-500 mt-1">{reviewTarget.regCode} · {reviewTarget.applicantName}</p>
            <textarea
              rows={3}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="บันทึกหมายเหตุการตรวจสอบ (ถ้ามี)"
              className="w-full mt-4 px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setReviewTarget(null)} className="px-3.5 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={actionBusyId !== null}
                onClick={async () => {
                  const ok = await runAction(
                    reviewTarget.id,
                    `/api/registrations/${reviewTarget.id}/review`,
                    { decision: 'RETURN', note: reviewNote },
                    'ส่งกลับให้ตรวจสอบข้อมูลเพิ่มเติมแล้ว',
                  );
                  if (ok) setReviewTarget(null);
                }}
                className="px-3.5 py-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md disabled:opacity-50 cursor-pointer"
              >
                ส่งกลับแก้ไข
              </button>
              <button
                type="button"
                disabled={actionBusyId !== null}
                onClick={async () => {
                  const ok = await runAction(
                    reviewTarget.id,
                    `/api/registrations/${reviewTarget.id}/review`,
                    { decision: 'PASS', note: reviewNote },
                    'ตรวจสอบผ่าน ส่งต่อรออนุมัติแล้ว',
                  );
                  if (ok) setReviewTarget(null);
                }}
                className="px-3.5 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md disabled:opacity-50 cursor-pointer"
              >
                ตรวจผ่าน
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6">
            <h2 className="text-base font-semibold text-[#0F172A]">ปฏิเสธคำขอลงทะเบียน</h2>
            <p className="text-xs text-slate-500 mt-1">{rejectTarget.regCode} · {rejectTarget.applicantName}</p>
            <label className="block text-xs font-medium text-slate-700 mt-4 mb-1">
              ระบุเหตุผลในการปฏิเสธ (อย่างน้อย 5 ตัวอักษร) *
            </label>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="เช่น คุณสมบัติไม่ตรงตามกลุ่มเป้าหมายของหลักสูตร"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={rejectReason.trim().length < 5 || actionBusyId !== null}
                onClick={async () => {
                  const ok = await runAction(
                    rejectTarget.id,
                    `/api/registrations/${rejectTarget.id}/reject`,
                    { reason: rejectReason.trim() },
                    `ปฏิเสธคำขอ ${rejectTarget.regCode} เรียบร้อยแล้ว`,
                  );
                  if (ok) setRejectTarget(null);
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md disabled:opacity-50 cursor-pointer"
              >
                ยืนยันปฏิเสธ
              </button>
            </div>
          </div>
        </div>
      )}

      {checkInOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-base font-semibold text-[#0F172A] flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#1E3A5F]" />
                เช็กอินผู้เข้าอบรมด้วย QR Token
              </h3>
              <button
                type="button"
                onClick={() => setCheckInOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              กรอกหรือสแกนรหัสเช็กอิน (เช่น <span className="font-mono">TF-XXXX...</span>) เพื่อยืนยันการเข้าร่วมอบรมหน้างาน
            </p>
            <form onSubmit={handleCheckIn} className="space-y-4">
              <input
                type="text"
                autoFocus
                value={checkInToken}
                onChange={(e) => setCheckInToken(e.target.value)}
                placeholder="TF-XXXXXXXXXXXXXXXX"
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
              />
              {checkInResult && (
                <div
                  className={`p-3 rounded-md border text-xs ${
                    checkInResult.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {checkInResult.text}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCheckInOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer"
                >
                  ปิด
                </button>
                <button
                  type="submit"
                  disabled={checkInToken.trim().length < 6 || checkInBusy}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {checkInBusy ? 'กำลังตรวจสอบ...' : 'ยืนยันเช็กอิน'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
