import React, { useState } from 'react';
import {
  BookOpen,
  ClipboardList,
  LayoutDashboard,
  Users,
  ShieldCheck,
  UserCircle,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { type AppUser, ROLE_LABELS } from '../types.ts';

export type WorkspaceTab =
  | 'dashboard'
  | 'registrations'
  | 'courses'
  | 'my-registrations'
  | 'users'
  | 'audit'
  | 'profile';

interface WorkspaceLayoutProps {
  user: AppUser;
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

interface NavItem {
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: AppUser['role'][];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'ภาพรวมและ KPI', icon: LayoutDashboard, roles: ['STAFF', 'ADMIN', 'SUPER_ADMIN'] },
  { id: 'registrations', label: 'จัดการคำขออบรม', icon: ClipboardList, roles: ['STAFF', 'ADMIN', 'SUPER_ADMIN'] },
  { id: 'courses', label: 'หลักสูตรอบรม', icon: BookOpen, roles: ['USER', 'STAFF', 'ADMIN', 'SUPER_ADMIN'] },
  { id: 'my-registrations', label: 'สถานะการสมัครของฉัน', icon: ClipboardList, roles: ['USER', 'STAFF', 'ADMIN', 'SUPER_ADMIN'] },
  { id: 'users', label: 'ผู้ใช้งานและสิทธิ์', icon: Users, roles: ['ADMIN', 'SUPER_ADMIN'] },
  { id: 'audit', label: 'ประวัติการทำงาน', icon: ShieldCheck, roles: ['ADMIN', 'SUPER_ADMIN'] },
  { id: 'profile', label: 'ข้อมูลส่วนตัว', icon: UserCircle, roles: ['USER', 'STAFF', 'ADMIN', 'SUPER_ADMIN'] },
];

const TAB_TITLES: Record<WorkspaceTab, string> = {
  dashboard: 'ภาพรวมและ KPI / SLA',
  registrations: 'ตรวจสอบและอนุมัติคำขอลงทะเบียน',
  courses: 'รายการและจัดการหลักสูตรอบรม',
  'my-registrations': 'สถานะการสมัครของฉัน',
  users: 'จัดการผู้ใช้งานและสิทธิ์ (RBAC)',
  audit: 'ประวัติการทำงาน (Audit Logs)',
  profile: 'ข้อมูลส่วนตัวและความยินยอม PDPA',
};

export function WorkspaceLayout({
  user,
  activeTab,
  onChangeTab,
  onLogout,
  children,
}: WorkspaceLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  const handleSelect = (tab: WorkspaceTab) => {
    onChangeTab(tab);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 shrink-0">
        <span className="text-lg font-bold tracking-tight text-[#1E3A5F] whitespace-nowrap">
          TrainFlow TH
        </span>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded"
          aria-label="ปิดเมนู"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors text-left cursor-pointer ${
                isActive
                  ? 'bg-[#1E3A5F] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 shrink-0">
        <div className="text-sm font-medium text-[#0F172A] truncate">
          {user.fullName || user.email}
        </div>
        <div className="text-xs text-slate-500 truncate mt-0.5">{user.email}</div>
        <div className="text-xs text-[#1E3A5F] font-medium mt-1.5">{ROLE_LABELS[user.role]}</div>
        <button
          type="button"
          onClick={onLogout}
          className="mt-3 w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          ออกจากระบบ
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F8FA] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[82vw] h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
              aria-label="เปิดเมนู"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-xs text-slate-500 hidden sm:block">TrainFlow TH / ระบบบริหารการอบรม</div>
              <h1 className="text-base sm:text-lg font-semibold text-[#0F172A] truncate">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
              {ROLE_LABELS[user.role]}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
