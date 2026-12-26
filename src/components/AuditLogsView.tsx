import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { type AuditLogItem, ACTION_LABELS, formatThaiDate } from '../types.ts';

interface AuditLogsViewProps {
  logs: AuditLogItem[];
  loading: boolean;
  actionFilter: string;
  onChangeActionFilter: (action: string) => void;
}

export function AuditLogsView({
  logs,
  loading,
  actionFilter,
  onChangeActionFilter,
}: AuditLogsViewProps) {
  const [expandedId, setExpandedId] = useState<number | null>(null);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <select
              value={actionFilter}
              onChange={(e) => onChangeActionFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            >
              <option value="ALL">ทุกเหตุการณ์</option>
              {Object.entries(ACTION_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            แสดง {logs.length} รายการล่าสุด (Append-only)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-4 w-8" />
                <th className="py-3 px-4 whitespace-nowrap">วัน-เวลา</th>
                <th className="py-3 px-4 whitespace-nowrap">ผู้กระทำ</th>
                <th className="py-3 px-4 whitespace-nowrap">การกระทำ</th>
                <th className="py-3 px-4 whitespace-nowrap">เป้าหมาย</th>
                <th className="py-3 px-4">รายละเอียด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">กำลังโหลด...</td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">ยังไม่มีประวัติการดำเนินการ</td>
                </tr>
              ) : (
                logs.map((log) => {
                  const hasDiff = Boolean(log.beforeData || log.afterData);
                  const expanded = expandedId === log.id;
                  return (
                    <React.Fragment key={log.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          {hasDiff && (
                            <button
                              type="button"
                              onClick={() => setExpandedId(expanded ? null : log.id)}
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatThaiDate(log.timestamp, true)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="text-slate-900 font-medium">{log.actorEmail}</div>
                          <div className="text-slate-400">{log.actorRole}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-medium text-[#1E3A5F]">
                          {ACTION_LABELS[log.action] || log.action}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                          {log.targetType}{log.targetId ? `:${log.targetId}` : ''}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{log.detail}</td>
                      </tr>
                      {expanded && hasDiff && (
                        <tr className="bg-slate-50">
                          <td colSpan={6} className="px-8 py-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {log.beforeData && (
                                <div>
                                  <div className="font-medium text-slate-600 mb-1">ก่อนแก้ไข (Before)</div>
                                  <pre className="p-3 bg-white border border-slate-200 rounded text-[11px] font-mono overflow-x-auto text-slate-700">
                                    {JSON.stringify(log.beforeData, null, 2)}
                                  </pre>
                                </div>
                              )}
                              {log.afterData && (
                                <div>
                                  <div className="font-medium text-slate-600 mb-1">หลังแก้ไข (After)</div>
                                  <pre className="p-3 bg-white border border-slate-200 rounded text-[11px] font-mono overflow-x-auto text-slate-700">
                                    {JSON.stringify(log.afterData, null, 2)}
                                  </pre>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
