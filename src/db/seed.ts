import { fileURLToPath } from 'node:url';
import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { courses, registrations, users } from './schema.ts';
import { SEED_COURSES, SEED_REGISTRATIONS } from './seed-data.ts';

export async function seedSampleData(options: { onlyIfEmpty?: boolean } = {}): Promise<{
  skipped: boolean;
  coursesInserted: number;
  registrationsInserted: number;
}> {
  if (options.onlyIfEmpty) {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(courses);
    if (count > 0) {
      return { skipped: true, coursesInserted: 0, registrationsInserted: 0 };
    }
  }

  let coursesInserted = 0;
  const courseIdByCode = new Map<string, number>();

  for (const item of SEED_COURSES) {
    const startAt = new Date(item.start_at);
    const endAt = new Date(startAt.getTime() + 7 * 60 * 60 * 1000);
    const deadline = new Date(startAt.getTime() - 2 * 24 * 60 * 60 * 1000);

    const existing = await db
      .select({ id: courses.id })
      .from(courses)
      .where(eq(courses.code, item.code))
      .limit(1);

    if (existing[0]) {
      courseIdByCode.set(item.code, existing[0].id);
      continue;
    }

    const [inserted] = await db
      .insert(courses)
      .values({
        code: item.code,
        name: item.name,
        category: item.category,
        description: `หลักสูตร ${item.name} สำหรับบุคลากรและผู้บริหารองค์กร`,
        instructor: 'ทีมวิทยากรผู้เชี่ยวชาญ TrainFlow TH',
        startAt,
        endAt,
        registrationDeadline: deadline,
        location: item.location,
        maxSeats: item.max_seats,
        registeredCount: 0,
        status: 'OPEN',
        coverImage: item.cover_image,
      })
      .returning({ id: courses.id });

    courseIdByCode.set(item.code, inserted.id);
    coursesInserted += 1;
  }

  let registrationsInserted = 0;

  for (const reg of SEED_REGISTRATIONS) {
    const courseId = courseIdByCode.get(reg.course_code);
    if (!courseId) continue;

    const existingReg = await db
      .select({ id: registrations.id })
      .from(registrations)
      .where(eq(registrations.regCode, reg.reg_code))
      .limit(1);

    if (existingReg[0]) {
      continue;
    }

    const email = reg.applicant_email.trim().toLowerCase();
    let [applicant] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    if (!applicant) {
      const [createdUser] = await db
        .insert(users)
        .values({
          uid: `seed-${reg.reg_code.toLowerCase()}`,
          email,
          fullName: reg.applicant_name,
          phone: reg.applicant_phone,
          company: reg.company,
          position: reg.position,
          role: 'USER',
          accountStatus: 'ACTIVE',
          pdpaConsent: reg.pdpa_consent,
          pdpaConsentAt: new Date(reg.submitted_at),
          pdpaConsentVersion: '1.0',
        })
        .returning({ id: users.id });
      applicant = createdUser;
    }

    const submittedAt = new Date(reg.submitted_at);
    await db.insert(registrations).values({
      regCode: reg.reg_code,
      userId: applicant.id,
      courseId,
      applicantName: reg.applicant_name,
      applicantEmail: email,
      applicantPhone: reg.applicant_phone,
      company: reg.company,
      position: reg.position,
      attachmentUrl: reg.attachment_url,
      notes: reg.notes,
      pdpaConsent: reg.pdpa_consent,
      pdpaConsentAt: submittedAt,
      status: reg.status,
      validationSummary: 'ผ่านการตรวจสอบอัตโนมัติ (Sample Import)',
      submittedAt,
      createdAt: submittedAt,
      updatedAt: submittedAt,
    });
    registrationsInserted += 1;
  }

  return { skipped: false, coursesInserted, registrationsInserted };
}

const isDirectRun =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  seedSampleData({ onlyIfEmpty: false })
    .then((result) => {
      console.log('Seed completed:', result);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
