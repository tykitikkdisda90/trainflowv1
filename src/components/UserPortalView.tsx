import React, { useState } from 'react';
import { QrCode, Edit2, XCircle, X, Calendar, MapPin, Mail } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  type RegistrationItem,
  STATUS_LABELS,
  STATUS_TEXT_COLOR,
  EMAIL_STATUS_LABELS,
  EMAIL_STATUS_TEXT_COLOR,
  formatThaiDate,
} from '../types.ts';

interface UserPortalViewProps {
  registrations: RegistrationItem[];
  loading: boolean;
  onRefresh: () => void;
  onGoToCourses: () => void;
}

const LIFECYCLE_STEPS = [
  { key: 'SUBMITTED', label: 'ส่งคำขอ' },
  { key: 'WAITING_VALIDATION', label: 'รอตรวจสอบ' },
  { key: 'WAITING_APPROVAL', label: 'รออนุมัติ' },
  { key: 'DECISION', label: 'ผลการพิจารณา' },
];

function getStepIndex(status: RegistrationItem['status']): number {
  switch (status) {
    case 'DRAFT':
    case 'SUBMITTED':
      return 0;
    case 'WAITING_VALIDATION':
      return 1;
    case 'WAITING_APPROVAL':
      return 2;
    case 'APPROVED':
    case 'REJECTED':
    case 'COMPLETED':
      return 3;
    default:
      return -1;
  }
}

export function UserPortalView({
  registrations,
  loading,
  onRefresh,
  onGoToCourses,
}: UserPortalViewProps) {
  const [editing, setEditing] = useState<RegistrationItem | null>(null);
  const [cancelling, setCancelling] = useState<RegistrationItem | null>(null);
  const [editForm, setEditForm] = useState({
    applicantName: '',
    applicantPhone: '',
    company: '',
    position: '',
    notes: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openEdit = (reg: RegistrationItem) => {
    setError(null);
    setEditing(reg);
    setEditForm({
      applicantName: reg.applicantName,
      applicantPhone: reg.applicantPhone,
      company: reg.company,
      position: reg.position,
      notes: reg.notes,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch(`/api/registrations/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'ไม่สามารถแก้ไขข้อมูลได้');
        return;
      }
      setEditing(null);
      onRefresh();
    } catch {
      setError('เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelling) return;
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch(`/api/registrations/${cancelling.id}/cancel`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'ไม่สามารถยกเลิกคำขอได้');
        setCancelling(null);
        return;
      }
      setCancelling(null);
      onRefresh();
    } catch {
      setError('เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2].map((i) => (
          <div key={i} className="bg-white border border-slate-200 rounded-lg h-44 animate-pulse" />
        ))}
      </div>
    );
  }

  if (registrations.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg py-16 px-6 text-center">
        <h2 className="text-base font-semibold text-[#0F172A]">คุณยังไม่มีรายการลงทะเบียนอบรม</h2>
        <p className="text-sm text-slate-500 mt-1">
          เลือกหลักสูตรที่เปิดรับสมัครเพื่อส่งคำขอและติดตามสถานะการอนุมัติได้ที่นี่
        </p>
        <button
          type="button"
          onClick={onGoToCourses}
          className="mt-6 px-5 py-2.5 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md cursor-pointer"
        >
          ดูหลักสูตรที่เปิดรับสมัคร
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
          {error}
        </div>
      )}

      {registrations.map((reg) => {
        const stepIdx = getStepIndex(reg.status);
        const canEdit = ['DRAFT', 'SUBMITTED', 'WAITING_VALIDATION', 'WAITING_APPROVAL'].includes(reg.status);
        const canCancel = reg.status !== 'CANCELLED' && reg.status !== 'COMPLETED' && reg.status !== 'REJECTED';

        return (
          <div key={reg.id} className="bg-white border border-slate-200 rounded-lg p-6">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-5 border-b border-slate-100">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  <span className="font-mono tabular-nums text-slate-700 font-medium">{reg.regCode}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{reg.courseCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>สมัครเมื่อ {formatThaiDate(reg.submittedAt, true)}</span>
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A] mt-1">{reg.courseName}</h3>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 mt-2">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    {formatThaiDate(reg.courseStartAt)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    {reg.courseLocation}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-start lg:items-end gap-1 shrink-0">
                <span className={`text-sm font-semibold ${STATUS_TEXT_COLOR[reg.status]}`}>
                  {STATUS_LABELS[reg.status]}
                </span>
                {(reg.status === 'APPROVED' || reg.status === 'REJECTED') && (
                  <span className={`inline-flex items-center gap-1 text-xs ${EMAIL_STATUS_TEXT_COLOR[reg.emailStatus]}`}>
                    <Mail className="w-3.5 h-3.5" />
                    {EMAIL_STATUS_LABELS[reg.emailStatus]}
                  </span>
                )}
              </div>
            </div>

            {/* Lifecycle Step Progress */}
            {reg.status !== 'CANCELLED' && (
              <div className="py-5 border-b border-slate-100">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {LIFECYCLE_STEPS.map((s, idx) => {
                    const reached = stepIdx >= idx;
                    const label =
                      idx === 3 && reg.status === 'REJECTED'
                        ? 'ปฏิเสธคำขอ'
                        : idx === 3 && reg.status === 'COMPLETED'
                          ? 'เสร็จสิ้นการอบรม'
                          : idx === 3 && reg.status === 'APPROVED'
                            ? 'อนุมัติแล้ว'
                            : s.label;
                    return (
                      <div key={s.key} className="space-y-1.5">
                        <div
                          className={`h-1.5 rounded-full ${
                            !reached
                              ? 'bg-slate-200'
                              : idx === 3 && reg.status === 'REJECTED'
                                ? 'bg-rose-600'
                                : 'bg-[#1E3A5F]'
                          }`}
                        />
                        <div className={`text-xs ${reached ? 'text-[#0F172A] font-medium' : 'text-slate-400'}`}>
                          {idx + 1}. {label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Details, Reject Reason or QR Check-in Token */}
            <div className="pt-4 flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5 text-xs text-slate-600">
                <div>
                  ผู้สมัคร: <span className="text-slate-900 font-medium">{reg.applicantName}</span> ({reg.position} · {reg.company})
                </div>
                <div>
                  ติดต่อ: <span className="font-mono tabular-nums">{reg.applicantPhone}</span> · {reg.applicantEmail}
                </div>
                {reg.validationSummary && (
                  <div className="text-emerald-700">{reg.validationSummary}</div>
                )}
                {reg.reviewNote && (
                  <div className="text-slate-700">บันทึกจากเจ้าหน้าที่: {reg.reviewNote}</div>
                )}
                {reg.rejectReason && (
                  <div className="text-rose-700 font-medium">เหตุผลที่ปฏิเสธ: {reg.rejectReason}</div>
                )}
                {(reg.status === 'APPROVED' || reg.status === 'COMPLETED') && reg.qrToken && (
                  <div className="inline-flex items-center gap-2 mt-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-md text-[#1E3A5F]">
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span>
                      รหัสเช็กอินเข้าอบรม: <strong className="font-mono tabular-nums">{reg.qrToken}</strong>
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openEdit(reg)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    แก้ไขข้อมูล
                  </button>
                )}
                {canCancel && (
                  <button
                    type="button"
                    onClick={() => setCancelling(reg)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50 rounded-md cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    ยกเลิกคำขอ
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {/* Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#0F172A]">แก้ไขข้อมูลใบสมัคร {editing.regCode}</h2>
              <button type="button" onClick={() => setEditing(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อ-นามสกุล</label>
                <input
                  required
                  value={editForm.applicantName}
                  onChange={(e) => setEditForm({ ...editForm, applicantName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">เบอร์โทรศัพท์</label>
                <input
                  required
                  value={editForm.applicantPhone}
                  onChange={(e) => setEditForm({ ...editForm, applicantPhone: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">บริษัท / หน่วยงาน</label>
                <input
                  required
                  value={editForm.company}
                  onChange={(e) => setEditForm({ ...editForm, company: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ตำแหน่ง</label>
                <input
                  required
                  value={editForm.position}
                  onChange={(e) => setEditForm({ ...editForm, position: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">หมายเหตุ</label>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md cursor-pointer"
                >
                  {saving ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Confirm Modal */}
      {cancelling && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6">
            <h2 className="text-base font-semibold text-[#0F172A]">ยืนยันการยกเลิกคำขอ</h2>
            <p className="text-sm text-slate-600 mt-2">
              ต้องการยกเลิกใบสมัคร <strong>{cancelling.regCode}</strong> ({cancelling.courseName}) หรือไม่?
              หากได้รับการอนุมัติแล้ว ระบบจะคืนที่นั่งว่างกลับสู่หลักสูตรอัตโนมัติ
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setCancelling(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">
                ย้อนกลับ
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleCancel}
                className="px-4 py-2 text-sm font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer"
              >
                ยืนยันยกเลิกคำขอ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
