import React, { useState } from 'react';
import { authFetch } from '../lib/firebase.ts';
import { type AppUser, type UserRole, ROLE_LABELS, formatThaiDate } from '../types.ts';

interface UsersRbacViewProps {
  currentUser: AppUser;
  users: AppUser[];
  loading: boolean;
  onRefresh: () => void;
}

export function UsersRbacView({ currentUser, users, loading, onRefresh }: UsersRbacViewProps) {
  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filtered = users.filter((u) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      u.email.toLowerCase().includes(q) ||
      u.fullName.toLowerCase().includes(q) ||
      u.company.toLowerCase().includes(q)
    );
  });

  const handleRoleChange = async (target: AppUser, nextRole: UserRole) => {
    setBusyId(target.id);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/users/${target.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'ไม่สามารถเปลี่ยนสิทธิ์ได้' });
        return;
      }
      setFeedback({ type: 'ok', text: `อัปเดตสิทธิ์ของ ${target.email} เป็น ${ROLE_LABELS[nextRole]} แล้ว` });
      onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อ' });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (target: AppUser) => {
    const nextStatus = target.accountStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setBusyId(target.id);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/users/${target.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ accountStatus: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'ไม่สามารถเปลี่ยนสถานะบัญชีได้' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `${nextStatus === 'ACTIVE' ? 'เปิดใช้งาน' : 'ระงับการใช้งาน'} บัญชี ${target.email} แล้ว`,
      });
      onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อ' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {!isSuperAdmin && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
          เฉพาะผู้ดูแลระบบสูงสุด (Super Admin) เท่านั้นที่สามารถแก้ไขสิทธิ์บทบาทหรือระงับบัญชีผู้ใช้งานได้
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-md border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาชื่อ, อีเมล, หน่วยงาน..."
            className="w-full sm:w-72 px-3 py-1.5 text-sm border border-slate-300 rounded-md"
          />
          <span className="text-xs text-slate-500 tabular-nums">{filtered.length} บัญชี</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">ผู้ใช้งาน</th>
                <th className="py-3 px-4 whitespace-nowrap">หน่วยงาน / ตำแหน่ง</th>
                <th className="py-3 px-4 whitespace-nowrap">PDPA</th>
                <th className="py-3 px-4 whitespace-nowrap">บทบาท (RBAC)</th>
                <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">วันที่สร้าง</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">กำลังโหลด...</td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">ไม่พบผู้ใช้งาน</td>
                </tr>
              ) : (
                filtered.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#0F172A]">{u.fullName || '—'}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div>{u.company || '—'}</div>
                      <div className="text-slate-400">{u.position || '—'}</div>
                    </td>
                    <td className={`py-3 px-4 text-xs whitespace-nowrap ${u.pdpaConsent ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {u.pdpaConsent ? 'ยินยอมแล้ว' : 'ยังไม่บันทึก'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isSuperAdmin && u.id !== currentUser.id ? (
                        <select
                          disabled={busyId === u.id}
                          value={u.role}
                          onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                          className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="USER">USER</option>
                          <option value="STAFF">STAFF</option>
                          <option value="ADMIN">ADMIN</option>
                          <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                        </select>
                      ) : (
                        <span className="text-xs font-medium text-slate-700">{u.role}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isSuperAdmin && u.id !== currentUser.id ? (
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => handleToggleStatus(u)}
                          className={`text-xs font-medium cursor-pointer underline-offset-2 hover:underline ${
                            u.accountStatus === 'ACTIVE' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {u.accountStatus === 'ACTIVE' ? 'ใช้งานปกติ' : 'ถูกระงับ'}
                        </button>
                      ) : (
                        <span className={`text-xs font-medium ${u.accountStatus === 'ACTIVE' ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {u.accountStatus === 'ACTIVE' ? 'ใช้งานปกติ' : 'ถูกระงับ'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatThaiDate(u.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
