import React, { useState } from 'react';
import { authFetch } from '../lib/firebase.ts';
import { type AppUser, ROLE_LABELS, formatThaiDate } from '../types.ts';

interface ProfileViewProps {
  user: AppUser;
  onUpdated: (user: AppUser) => void;
}

export function ProfileView({ user, onUpdated }: ProfileViewProps) {
  const [fullName, setFullName] = useState(user.fullName || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [company, setCompany] = useState(user.company || '');
  const [position, setPosition] = useState(user.position || '');
  const [pdpaConsent, setPdpaConsent] = useState(user.pdpaConsent);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setSaving(true);
    try {
      const res = await authFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phone, company, position, pdpaConsent }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ type: 'err', text: data.error || 'ไม่สามารถบันทึกข้อมูลได้' });
        return;
      }
      onUpdated(data.user);
      setMessage({ type: 'ok', text: 'บันทึกข้อมูลส่วนตัวเรียบร้อยแล้ว' });
    } catch {
      setMessage({ type: 'err', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="pb-5 mb-5 border-b border-slate-200">
          <h2 className="text-base font-semibold text-[#0F172A]">ข้อมูลบัญชีผู้ใช้งาน</h2>
          <p className="text-xs text-slate-500 mt-1">
            {user.email} · {ROLE_LABELS[user.role]}
          </p>
        </div>

        {message && (
          <div
            className={`mb-5 p-3 rounded-md text-sm border ${
              message.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {message.text}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">ชื่อ-นามสกุล</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">เบอร์โทรศัพท์</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0812345678"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">บริษัท / หน่วยงาน</label>
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">ตำแหน่ง</label>
              <input
                type="text"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={pdpaConsent}
                onChange={(e) => setPdpaConsent(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#1E3A5F]"
              />
              <span className="text-xs text-slate-600 leading-relaxed">
                ยินยอมให้จัดเก็บข้อมูลส่วนบุคคลตามนโยบาย PDPA ({user.pdpaConsentVersion || 'v1.0-2569'})
                {user.pdpaConsentAt && (
                  <span className="block text-slate-500 mt-0.5">
                    บันทึกความยินยอมเมื่อ {formatThaiDate(user.pdpaConsentAt, true)}
                  </span>
                )}
              </span>
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md transition-colors disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'กำลังบันทึก...' : 'บันทึกการเปลี่ยนแปลง'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
