import React, { useState } from 'react';
import { Calendar, MapPin, Users, Plus, Edit2, Trash2, UserCheck, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  type AppUser,
  type CourseItem,
  type CourseStatus,
  COURSE_STATUS_LABELS,
  formatThaiDate,
} from '../types.ts';

interface CourseCatalogViewProps {
  user: AppUser;
  courses: CourseItem[];
  allUsers: AppUser[];
  loading: boolean;
  onRefresh: () => void;
  onRegisterCourse: (course: CourseItem) => void;
}

const COVER_OPTIONS = [
  { label: 'ภาวะผู้นำและห้องประชุม', value: '/src/assets/images/course_leadership_1798260886577.jpg' },
  { label: 'ข้อมูลและเทคโนโลยีดิจิทัล', value: '/src/assets/images/course_data_analytics_1798260887988.jpg' },
  { label: 'PDPA และธรรมาภิบาล', value: '/src/assets/images/course_compliance_pdpa_1798260886765.jpg' },
  { label: 'ศูนย์อบรมองค์กร', value: '/src/assets/images/training_hero_hall_1798260886062.jpg' },
];

function toDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CourseCatalogView({
  user,
  courses,
  allUsers,
  loading,
  onRefresh,
  onRegisterCourse,
}: CourseCatalogViewProps) {
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [editingCourse, setEditingCourse] = useState<CourseItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [staffCourse, setStaffCourse] = useState<CourseItem | null>(null);
  const [selectedStaffIds, setSelectedStaffIds] = useState<number[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<CourseItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    code: '',
    name: '',
    category: 'Leadership & Management',
    description: '',
    instructor: '',
    startAt: '',
    endAt: '',
    registrationDeadline: '',
    location: '',
    maxSeats: 30,
    status: 'OPEN' as CourseStatus,
    coverImage: COVER_OPTIONS[0].value,
  });

  const categories = Array.from(new Set(courses.map((c) => c.category)));

  const filtered = courses.filter((c) => {
    const matchCat = categoryFilter === 'ALL' || c.category === categoryFilter;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      c.code.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.location.toLowerCase().includes(q) ||
      c.instructor.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  const openCreate = () => {
    setError(null);
    setEditingCourse(null);
    setForm({
      code: '',
      name: '',
      category: 'Leadership & Management',
      description: '',
      instructor: '',
      startAt: '2027-03-15T09:00',
      endAt: '2027-03-16T16:30',
      registrationDeadline: '2027-03-10T17:00',
      location: '',
      maxSeats: 30,
      status: 'OPEN',
      coverImage: COVER_OPTIONS[0].value,
    });
    setCreating(true);
  };

  const openEdit = (course: CourseItem) => {
    setError(null);
    setCreating(false);
    setEditingCourse(course);
    setForm({
      code: course.code,
      name: course.name,
      category: course.category,
      description: course.description,
      instructor: course.instructor,
      startAt: toDatetimeLocal(course.startAt),
      endAt: toDatetimeLocal(course.endAt),
      registrationDeadline: toDatetimeLocal(course.registrationDeadline),
      location: course.location,
      maxSeats: course.maxSeats,
      status: course.status,
      coverImage: course.coverImage || COVER_OPTIONS[0].value,
    });
  };

  const openStaffAssign = (course: CourseItem) => {
    setError(null);
    setStaffCourse(course);
    setSelectedStaffIds(course.assignedStaffIds ?? []);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = {
        ...form,
        maxSeats: Number(form.maxSeats),
        registrationDeadline: form.registrationDeadline || null,
      };
      const url = editingCourse ? `/api/courses/${editingCourse.id}` : '/api/courses';
      const method = editingCourse ? 'PATCH' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'ไม่สามารถบันทึกหลักสูตรได้');
        return;
      }
      setCreating(false);
      setEditingCourse(null);
      onRefresh();
    } catch {
      setError('เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStaff = async () => {
    if (!staffCourse) return;
    setError(null);
    setSaving(true);
    try {
      const res = await authFetch(`/api/courses/${staffCourse.id}/staff`, {
        method: 'POST',
        body: JSON.stringify({ userIds: selectedStaffIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'ไม่สามารถบันทึกเจ้าหน้าที่ประจำหลักสูตรได้');
        return;
      }
      setStaffCourse(null);
      onRefresh();
    } catch {
      setError('เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCourse = async () => {
    if (!confirmDelete) return;
    setError(null);
    setSaving(true);
    try {
      const res = await authFetch(`/api/courses/${confirmDelete.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'ไม่สามารถลบหลักสูตรได้');
        setConfirmDelete(null);
        return;
      }
      setConfirmDelete(null);
      onRefresh();
    } catch {
      setError('เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setSaving(false);
    }
  };

  const reviewerCandidates = allUsers.filter(
    (u) => u.role === 'STAFF' || u.role === 'ADMIN' || u.role === 'SUPER_ADMIN',
  );

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-rose-600 hover:text-rose-900 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหารหัสหลักสูตร, ชื่อ, วิทยากร, สถานที่..."
            className="w-full sm:w-72 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
          >
            <option value="ALL">ทุกหมวดหมู่</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            สร้างหลักสูตรใหม่
          </button>
        )}
      </div>

      {/* Course Cards */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-lg h-80 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center bg-white border border-slate-200 rounded-lg">
          <p className="text-sm text-slate-600">ไม่พบหลักสูตรที่ตรงกับเงื่อนไขการค้นหา</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filtered.map((course) => {
            const remaining = Math.max(course.maxSeats - course.registeredCount, 0);
            const isFull = remaining <= 0;
            const deadlinePassed = course.registrationDeadline ? new Date() > new Date(course.registrationDeadline) : false;
            const canRegister = course.status === 'OPEN' && !isFull && !deadlinePassed;
            const assignedStaff = course.assignedStaff ?? [];

            return (
              <article
                key={course.id}
                className="flex flex-col bg-white border border-slate-200 rounded-lg overflow-hidden"
              >
                <div className="aspect-[16/9] bg-slate-100 overflow-hidden flex items-center justify-center">
                  {course.coverImage ? (
                    <img
                      src={course.coverImage}
                      alt={course.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-400 font-mono">
                      {course.code}
                    </div>
                  )}
                </div>

                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-center justify-between gap-2 text-xs mb-2">
                    <span className="font-mono tabular-nums text-slate-500">{course.code}</span>
                    <span
                      className={`font-medium ${
                        course.status === 'OPEN'
                          ? 'text-emerald-700'
                          : course.status === 'CLOSED'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {COURSE_STATUS_LABELS[course.status]}
                    </span>
                  </div>

                  <h3 className="text-base font-semibold text-[#0F172A] leading-snug">
                    {course.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">{course.category}</p>
                  {course.description && (
                    <p className="text-xs text-slate-600 leading-relaxed mt-3 line-clamp-2">
                      {course.description}
                    </p>
                  )}

                  <div className="space-y-1.5 text-xs text-slate-600 mt-4 pt-4 border-t border-slate-100">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {formatThaiDate(course.startAt)}
                        {course.endAt && course.endAt !== course.startAt
                          ? ` – ${formatThaiDate(course.endAt)}`
                          : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{course.location}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="tabular-nums">
                        อนุมัติแล้ว {course.registeredCount} / {course.maxSeats} ที่นั่ง (ว่าง {remaining})
                      </span>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-2 text-slate-500">
                        <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">
                          ผู้ตรวจสอบ:{' '}
                          {assignedStaff.length > 0
                            ? assignedStaff.map((s) => s.fullName || s.email).join(', ')
                            : 'ยังไม่กำหนด'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!canRegister}
                      onClick={() => onRegisterCourse(course)}
                      className="flex-1 py-2 px-3 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                    >
                      {isFull ? 'ที่นั่งเต็ม' : course.status !== 'OPEN' ? 'ไม่เปิดรับ' : 'ลงทะเบียน'}
                    </button>

                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => openStaffAssign(course)}
                          title="กำหนดเจ้าหน้าที่ตรวจสอบ"
                          className="p-2 text-slate-600 border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(course)}
                          title="แก้ไขหลักสูตร"
                          className="p-2 text-slate-600 border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(course)}
                          title="ลบหลักสูตร"
                          className="p-2 text-rose-600 border border-slate-300 hover:bg-rose-50 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Course Modal */}
      {(creating || editingCourse) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#0F172A]">
                {editingCourse ? `แก้ไขหลักสูตร ${editingCourse.code}` : 'สร้างหลักสูตรอบรมใหม่'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setCreating(false);
                  setEditingCourse(null);
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCourse} className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">รหัสหลักสูตร *</label>
                  <input
                    required
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    placeholder="TRN-2569-005"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">หมวดหมู่ *</label>
                  <input
                    required
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อหลักสูตร *</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">วิทยากร</label>
                  <input
                    value={form.instructor}
                    onChange={(e) => setForm({ ...form, instructor: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">สถานที่อบรม *</label>
                  <input
                    required
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">วัน-เวลาเริ่มต้น *</label>
                  <input
                    type="datetime-local"
                    required
                    value={form.startAt}
                    onChange={(e) => setForm({ ...form, startAt: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">วัน-เวลาสิ้นสุด *</label>
                  <input
                    type="datetime-local"
                    required
                    value={form.endAt}
                    onChange={(e) => setForm({ ...form, endAt: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">วันปิดรับสมัคร</label>
                  <input
                    type="datetime-local"
                    value={form.registrationDeadline}
                    onChange={(e) => setForm({ ...form, registrationDeadline: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">จำนวนที่นั่งสูงสุด *</label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    required
                    value={form.maxSeats}
                    onChange={(e) => setForm({ ...form, maxSeats: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">สถานะหลักสูตร</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as CourseStatus })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  >
                    <option value="OPEN">เปิดรับสมัคร</option>
                    <option value="DRAFT">ฉบับร่าง</option>
                    <option value="CLOSED">ปิดรับสมัคร</option>
                    <option value="COMPLETED">สิ้นสุดแล้ว</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ภาพหน้าปก</label>
                  <select
                    value={form.coverImage}
                    onChange={(e) => setForm({ ...form, coverImage: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  >
                    {COVER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">รายละเอียดหลักสูตร</label>
                  <textarea
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setEditingCourse(null);
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'กำลังบันทึก...' : 'บันทึกหลักสูตร'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Staff Assignment Modal */}
      {staffCourse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">กำหนดเจ้าหน้าที่ตรวจสอบ</h2>
                <p className="text-xs text-slate-500 mt-0.5">{staffCourse.code} · {staffCourse.name}</p>
              </div>
              <button type="button" onClick={() => setStaffCourse(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 max-h-72 overflow-y-auto">
              {reviewerCandidates.length === 0 ? (
                <p className="text-sm text-slate-500">ยังไม่มีบัญชีระดับ Staff / Admin ในระบบ</p>
              ) : (
                reviewerCandidates.map((cand) => {
                  const checked = selectedStaffIds.includes(cand.id);
                  return (
                    <label key={cand.id} className="flex items-start gap-3 p-2.5 border border-slate-200 rounded-md cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedStaffIds([...selectedStaffIds, cand.id]);
                          } else {
                            setSelectedStaffIds(selectedStaffIds.filter((id) => id !== cand.id));
                          }
                        }}
                        className="mt-0.5 w-4 h-4 accent-[#1E3A5F]"
                      />
                      <div className="min-w-0 text-xs">
                        <div className="font-medium text-[#0F172A]">{cand.fullName || cand.email}</div>
                        <div className="text-slate-500">{cand.email} · {cand.role}</div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-3">
              <button type="button" onClick={() => setStaffCourse(null)} className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-md cursor-pointer">
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveStaff}
                className="px-4 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md cursor-pointer"
              >
                {saving ? 'กำลังบันทึก...' : 'บันทึกการมอบหมาย'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6">
            <h2 className="text-base font-semibold text-[#0F172A]">ยืนยันการลบหลักสูตร</h2>
            <p className="text-sm text-slate-600 mt-2">
              ต้องการลบหลักสูตร <strong>{confirmDelete.code}: {confirmDelete.name}</strong> หรือไม่?
              (หากมีผู้ลงทะเบียนแล้ว ระบบจะป้องกันไม่ให้ลบ)
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setConfirmDelete(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDeleteCourse}
                className="px-4 py-2 text-sm font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer"
              >
                ยืนยันลบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
