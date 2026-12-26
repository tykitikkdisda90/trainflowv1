import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  fullName: text('full_name').notNull().default(''),
  email: text('email').notNull().unique(),
  phone: text('phone').notNull().default(''),
  company: text('company').notNull().default(''),
  position: text('position').notNull().default(''),
  role: text('role').notNull().default('USER'), // USER | STAFF | ADMIN | SUPER_ADMIN
  accountStatus: text('account_status').notNull().default('ACTIVE'), // ACTIVE | SUSPENDED
  pdpaConsent: boolean('pdpa_consent').notNull().default(false),
  pdpaConsentAt: timestamp('pdpa_consent_at'),
  pdpaConsentVersion: text('pdpa_consent_version'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull().default(''),
  instructor: text('instructor').notNull().default(''),
  startAt: timestamp('start_at').notNull(),
  endAt: timestamp('end_at').notNull(),
  registrationDeadline: timestamp('registration_deadline'),
  location: text('location').notNull(),
  maxSeats: integer('max_seats').notNull(),
  registeredCount: integer('registered_count').notNull().default(0),
  status: text('status').notNull().default('OPEN'), // DRAFT | OPEN | CLOSED | COMPLETED
  coverImage: text('cover_image').notNull().default(''),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const courseStaffAssignments = pgTable(
  'course_staff_assignments',
  {
    id: serial('id').primaryKey(),
    courseId: integer('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('course_staff_unique_idx').on(table.courseId, table.userId),
  ],
);

export const registrations = pgTable(
  'registrations',
  {
    id: serial('id').primaryKey(),
    regCode: text('reg_code').notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    courseId: integer('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'restrict' }),
    applicantName: text('applicant_name').notNull(),
    applicantEmail: text('applicant_email').notNull(),
    applicantPhone: text('applicant_phone').notNull(),
    company: text('company').notNull(),
    position: text('position').notNull(),
    attachmentUrl: text('attachment_url').notNull().default(''),
    notes: text('notes').notNull().default(''),
    pdpaConsent: boolean('pdpa_consent').notNull().default(false),
    pdpaConsentAt: timestamp('pdpa_consent_at'),
    // Status cleanly decoupled from emailStatus
    status: text('status').notNull().default('WAITING_VALIDATION'), // DRAFT | SUBMITTED | WAITING_VALIDATION | WAITING_APPROVAL | APPROVED | REJECTED | COMPLETED | CANCELLED
    validationSummary: text('validation_summary').notNull().default(''),
    emailStatus: text('email_status').notNull().default('PENDING'), // PENDING | SENT | FAILED
    emailRetryCount: integer('email_retry_count').notNull().default(0),
    emailLastError: text('email_last_error').notNull().default(''),
    emailSentAt: timestamp('email_sent_at'),
    reviewedBy: integer('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at'),
    reviewNote: text('review_note').notNull().default(''),
    approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at'),
    rejectReason: text('reject_reason').notNull().default(''),
    qrToken: text('qr_token').notNull().default(''),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('reg_course_idx').on(table.courseId),
    index('reg_user_idx').on(table.userId),
    index('reg_status_idx').on(table.status),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    timestamp: timestamp('timestamp').defaultNow().notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default(''),
    actorRole: text('actor_role').notNull().default(''),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull().default(''),
    detail: text('detail').notNull().default(''),
    beforeData: jsonb('before_data'),
    afterData: jsonb('after_data'),
    ipOrDevice: text('ip_or_device').notNull().default(''),
  },
  (table) => [
    index('audit_timestamp_idx').on(table.timestamp),
    index('audit_action_idx').on(table.action),
  ],
);

export type User = typeof users.$inferSelect;
export type Course = typeof courses.$inferSelect;
export type Registration = typeof registrations.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
