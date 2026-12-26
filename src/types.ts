export type UserRole = 'USER' | 'STAFF' | 'ADMIN' | 'SUPER_ADMIN';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED';
export type CourseStatus = 'DRAFT' | 'OPEN' | 'CLOSED' | 'COMPLETED';
export type RegistrationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'WAITING_VALIDATION'
  | 'WAITING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'COMPLETED'
  | 'CANCELLED';
export type EmailStatus = 'PENDING' | 'SENT' | 'FAILED';

export interface AppUser {
  id: number;
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  company: string;
  position: string;
  role: UserRole;
  accountStatus: AccountStatus;
  pdpaConsent: boolean;
  pdpaConsentAt: string | null;
  pdpaConsentVersion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourseItem {
  id: number;
  code: string;
  name: string;
  category: string;
  description: string;
  instructor: string;
  startAt: string;
  endAt: string;
  registrationDeadline: string | null;
  location: string;
  maxSeats: number;
  registeredCount: number;
  status: CourseStatus;
  coverImage: string;
  assignedStaffIds?: number[];
  assignedStaff?: { id: number; fullName: string; email: string }[];
  createdAt?: string;
}

export interface RegistrationItem {
  id: number;
  regCode: string;
  userId: number;
  courseId: number;
  courseCode?: string;
  courseName?: string;
  courseCategory?: string;
  courseLocation?: string;
  courseStartAt?: string;
  courseEndAt?: string;
  courseMaxSeats?: number;
  courseRegisteredCount?: number;
  applicantName: string;
  applicantEmail: string;
  applicantPhone: string;
  company: string;
  position: string;
  attachmentUrl: string;
  notes: string;
  pdpaConsent: boolean;
  pdpaConsentAt: string | null;
  status: RegistrationStatus;
  validationSummary: string;
  emailStatus: EmailStatus;
  emailRetryCount: number;
  emailLastError: string;
  emailSentAt: string | null;
  reviewedBy: number | null;
  reviewedByName?: string | null;
  reviewedAt: string | null;
  reviewNote: string;
  approvedBy: number | null;
  approvedByName?: string | null;
  approvedAt: string | null;
  rejectReason: string;
  qrToken: string;
  submittedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogItem {
  id: number;
  timestamp: string;
  userId: number | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  ipOrDevice: string;
}

export interface DashboardMetrics {
  totals: {
    courses: number;
    openCourses: number;
    registrations: number;
    waitingValidation: number;
    waitingApproval: number;
    approved: number;
    rejected: number;
    completed: number;
    cancelled: number;
    emailPending: number;
    emailSent: number;
    emailFailed: number;
  };
  kpis: {
    avgReviewMinutes: number | null;
    avgEmailMinutes: number | null;
    avgApprovalHours: number | null;
    seatUtilizationPercent: number;
    totalSeats: number;
    totalOccupiedSeats: number;
    reviewSampleSize: number;
    approvalSampleSize: number;
    emailSampleSize: number;
  };
  courseBreakdown: Array<{
    courseId: number;
    code: string;
    name: string;
    category: string;
    status: CourseStatus;
    maxSeats: number;
    registeredCount: number;
    pendingCount: number;
    totalApplicants: number;
  }>;
  emailConfigured: boolean;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  USER: 'ผู้สมัคร (User)',
  STAFF: 'เจ้าหน้าที่ตรวจสอบ (Staff)',
  ADMIN: 'ผู้ดูแลระบบ (Admin)',
  SUPER_ADMIN: 'ผู้ดูแลระบบสูงสุด (Super Admin)',
};

export const STATUS_LABELS: Record<RegistrationStatus, string> = {
  DRAFT: 'ฉบับร่าง',
  SUBMITTED: 'ส่งคำขอแล้ว',
  WAITING_VALIDATION: 'รอตรวจสอบข้อมูล',
  WAITING_APPROVAL: 'รออนุมัติ',
  APPROVED: 'อนุมัติแล้ว',
  REJECTED: 'ปฏิเสธคำขอ',
  COMPLETED: 'เสร็จสิ้นการอบรม',
  CANCELLED: 'ยกเลิกแล้ว',
};

export const COURSE_STATUS_LABELS: Record<CourseStatus, string> = {
  DRAFT: 'ฉบับร่าง',
  OPEN: 'เปิดรับสมัคร',
  CLOSED: 'ปิดรับสมัคร',
  COMPLETED: 'สิ้นสุดแล้ว',
};

export const EMAIL_STATUS_LABELS: Record<EmailStatus, string> = {
  PENDING: 'รอส่งแจ้งเตือน',
  SENT: 'ส่งอีเมลแล้ว',
  FAILED: 'ส่งไม่สำเร็จ',
};

export const ACTION_LABELS: Record<string, string> = {
  LOGIN: 'เข้าสู่ระบบ',
  PROFILE_UPDATE: 'แก้ไขข้อมูลส่วนตัว',
  PDPA_CONSENT: 'ยินยอม PDPA',
  COURSE_CREATE: 'สร้างหลักสูตร',
  COURSE_UPDATE: 'แก้ไขหลักสูตร',
  COURSE_DELETE: 'ลบหลักสูตร',
  STAFF_ASSIGN: 'กำหนดเจ้าหน้าที่หลักสูตร',
  REG_SUBMIT: 'ส่งใบสมัครอบรม',
  REG_UPDATE: 'แก้ไขใบสมัคร',
  REG_CANCEL: 'ยกเลิกใบสมัคร',
  REG_REVIEW_PASS: 'ตรวจผ่าน (ส่งต่ออนุมัติ)',
  REG_REVIEW_RETURN: 'ส่งกลับให้แก้ไขข้อมูล',
  REG_APPROVE: 'อนุมัติใบสมัคร',
  REG_REJECT: 'ปฏิเสธใบสมัคร',
  REG_COMPLETE: 'ยืนยันเข้าร่วมอบรม',
  EMAIL_SEND: 'ส่งอีเมลแจ้งผล',
  EMAIL_RETRY: 'ลองส่งอีเมลซ้ำ',
  USER_ROLE_CHANGE: 'เปลี่ยนสิทธิ์ผู้ใช้',
  USER_STATUS_CHANGE: 'เปลี่ยนสถานะบัญชี',
  EXPORT_CSV: 'ส่งออกรายงาน CSV',
};

export const STATUS_TEXT_COLOR: Record<RegistrationStatus, string> = {
  DRAFT: 'text-slate-500',
  SUBMITTED: 'text-slate-700',
  WAITING_VALIDATION: 'text-amber-700',
  WAITING_APPROVAL: 'text-blue-700',
  APPROVED: 'text-emerald-700',
  REJECTED: 'text-rose-700',
  COMPLETED: 'text-slate-800',
  CANCELLED: 'text-slate-500',
};

export const EMAIL_STATUS_TEXT_COLOR: Record<EmailStatus, string> = {
  PENDING: 'text-amber-700',
  SENT: 'text-emerald-700',
  FAILED: 'text-rose-700',
};

export function formatThaiDate(iso: string | null | undefined, includeTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = d.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  if (!includeTime) return datePart;
  const timePart = d.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} ${timePart}`;
}
