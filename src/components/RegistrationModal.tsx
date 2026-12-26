import React, { useEffect, useState } from 'react';
import { X, CheckCircle2, AlertCircle, Calendar, MapPin, Users } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { type AppUser, type CourseItem, formatThaiDate } from '../types.ts';

interface ValidationCheck {
  key: string;
  label: string;
  passed: boolean;
  message: string;
}

interface RegistrationModalProps {
  course: CourseItem;
  user: AppUser;
  onClose: () => void;
  onSubmitted: () => void;
}

export function RegistrationModal({ course, user, onClose, onSubmitted }: RegistrationModalProps) {
  const [applicantName, setApplicantName] = useState(user.fullName || '');
  const [applicantEmail, setApplicantEmail] = useState(user.email || '');
  const [applicantPhone, setApplicantPhone] = useState(user.phone || '');
  const [company, setCompany] = useState(user.company || '');
  const [position, setPosition] = useState(user.position || '');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [pdpaConsent, setPdpaConsent] = useState(Boolean(user.pdpaConsent));

  const [checks, setChecks] = useState<ValidationCheck[]>([]);
  const [validating, setValidating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!applicantEmail && !applicantPhone) return;
      setValidating(true);
      try {
        const res = await authFetch('/api/registrations/validate', {
          method: 'POST',
          body: JSON.stringify({
            courseId: course.id,
            applicantEmail,
            applicantPhone,
            attachmentUrl,
            pdpaConsent,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setChecks(data.checks || []);
        }
      } catch {
        // Silent dry-run error
      } finally {
        setValidating(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [course.id, applicantEmail, applicantPhone, attachmentUrl, pdpaConsent]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authFetch('/api/registrations', {
        method: 'POST',
        body: JSON.stringify({
          courseId: course.id,
          applicantName,
          applicantEmail,
          applicantPhone,
          company,
          position,
          attachmentUrl,
          notes,
          pdpaConsent,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'ไม่สามารถส่งใบสมัครอบรมได้');
        return;
      }
      onSubmitted();
    } catch {
      setError('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
    } finally {
      setSubmitting(false);
    }
  };

  const remaining = Math.max(course.maxSeats - course.registeredCount, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 font-mono tabular-nums">{course.code} · {course.category}</div>
            <h2 className="text-lg font-semibold text-[#0F172A] mt-0.5">{course.name}</h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 mt-2">
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                {formatThaiDate(course.startAt)}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                {course.location}
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                เหลือ {remaining} / {course.maxSeats} ที่นั่ง
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ชื่อ-นามสกุล <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={applicantName}
                onChange={(e) => setApplicantName(e.target.value)}
                placeholder="เช่น สมชาย ใจดี"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                อีเมล <span className="text-rose-600">*</span>
              </label>
              <input
                type="email"
                required
                value={applicantEmail}
                onChange={(e) => setApplicantEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                เบอร์โทรศัพท์ <span className="text-rose-600">*</span>
              </label>
              <input
                type="tel"
                required
                value={applicantPhone}
                onChange={(e) => setApplicantPhone(e.target.value)}
                placeholder="0812345678"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                บริษัท / หน่วยงาน <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="เช่น ฝ่ายปฏิบัติการองค์กร"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ตำแหน่ง <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="เช่น ผู้จัดการโครงการ"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ลิงก์ไฟล์แนบ / เอกสารรับรอง (ถ้ามี)
              </label>
              <input
                type="url"
                value={attachmentUrl}
                onChange={(e) => setAttachmentUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">หมายเหตุเพิ่มเติม</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ความต้องการพิเศษ หรือข้อสังเกตถึงเจ้าหน้าที่ผู้ตรวจสอบ"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
            />
          </div>

          {/* Live Auto Validation Summary */}
          {checks.length > 0 && (
            <div className="pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-800">
                  ผลการตรวจสอบอัตโนมัติ (Auto Validation)
                </span>
                {validating && <span className="text-xs text-slate-400">กำลังตรวจสอบ...</span>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {checks.map((c) => (
                  <div
                    key={c.key}
                    className={`flex items-start gap-2 text-xs ${
                      c.passed ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {c.passed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <span>
                      <strong className="font-medium">{c.label}:</strong> {c.message}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* PDPA Consent */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={pdpaConsent}
                onChange={(e) => setPdpaConsent(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#1E3A5F] rounded"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                ข้าพเจ้ายินยอมให้องค์กรเก็บรวบรวม ใช้ และเปิดเผยข้อมูลส่วนบุคคลที่ระบุข้างต้น
                เพื่อวัตถุประสงค์ในการลงทะเบียนอบรม พิจารณาอนุมัติ ติดต่อแจ้งผล และจัดทำทะเบียนผู้เข้าอบรม
                ตามพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล (PDPA เวอร์ชัน v1.0-2569)
              </span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={submitting || !pdpaConsent}
              className="px-5 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? 'กำลังส่งคำขอ...' : 'ยืนยันส่งใบสมัคร'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
