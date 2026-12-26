import React from 'react';
import { ArrowRight, Calendar, MapPin, Users, CheckCircle2, ShieldCheck, Clock, FileCheck2 } from 'lucide-react';
import { type CourseItem, formatThaiDate } from '../types.ts';

interface LandingViewProps {
  courses: CourseItem[];
  loadingCourses: boolean;
  authError: string | null;
  signingIn: boolean;
  onSignIn: () => void;
  onSelectCourseToSignIn: (courseId: number) => void;
}

const HERO_IMAGE = '/src/assets/images/training_hero_hall_1798260886062.jpg';

export function LandingView({
  courses,
  loadingCourses,
  authError,
  signingIn,
  onSignIn,
  onSelectCourseToSignIn,
}: LandingViewProps) {
  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#0F172A]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-[#1E3A5F] whitespace-nowrap shrink-0"
          >
            TrainFlow TH
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#courses"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              หลักสูตรเปิดรับ
            </a>
            <a
              href="#workflow"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              ขั้นตอนการอนุมัติ
            </a>
            <a
              href="#governance"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              มาตรฐานความปลอดภัย
            </a>
          </nav>

          <button
            type="button"
            onClick={onSignIn}
            disabled={signingIn}
            className="px-4 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            {signingIn ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบด้วย Google'}
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          {authError && (
            <div className="mb-6 p-4 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
              {authError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium tracking-wide text-slate-500 mb-3">
                ระบบลงทะเบียนอบรมและอนุมัติอัตโนมัติระดับองค์กร
              </p>
              <h1
                className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-[#0F172A] leading-[1.2] mb-5"
                style={{ textWrap: 'balance' }}
              >
                จัดการลงทะเบียนและอนุมัติการอบรมอย่างโปร่งใส รวดเร็ว ตรวจสอบได้ทุกขั้นตอน
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-8">
                ลดเวลาตรวจสอบข้อมูลซ้ำซ้อนด้วยระบบ Auto Validation ผสานการพิจารณาโดยเจ้าหน้าที่และผู้ดูแลระบบ
                แยกสิทธิ์ตามบทบาท (RBAC) พร้อมติดตามสถานะเรียลไทม์และบันทึก Audit Log ครบถ้วน
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  เข้าสู่ระบบเพื่อลงทะเบียน
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#courses"
                  className="inline-flex items-center px-5 py-3 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  ดูหลักสูตรทั้งหมด
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={HERO_IMAGE}
                  alt="ศูนย์ฝึกอบรมองค์กรสมัยใหม่"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* Full-width KPI target strip */}
          <div className="mt-14 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-8">
            <div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#1E3A5F]">≤ 3 นาที</div>
              <div className="text-sm font-medium text-slate-900 mt-1">เวลาตรวจสอบต่อรายการ</div>
              <div className="text-xs text-slate-500 mt-0.5">ลดลงไม่น้อยกว่า 80% จากเดิม 15 นาที</div>
            </div>
            <div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#1E3A5F]">&lt; 2%</div>
              <div className="text-sm font-medium text-slate-900 mt-1">อัตราข้อมูลผิดพลาด</div>
              <div className="text-xs text-slate-500 mt-0.5">ด้วย Auto Validation ตรวจข้อมูลซ้ำทันที</div>
            </div>
            <div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#1E3A5F]">≤ 1 วันทำการ</div>
              <div className="text-sm font-medium text-slate-900 mt-1">SLA การอนุมัติคำขอ</div>
              <div className="text-xs text-slate-500 mt-0.5">วัดผลอัตโนมัติจากเวลาส่งจริง</div>
            </div>
            <div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#1E3A5F]">100%</div>
              <div className="text-sm font-medium text-slate-900 mt-1">ตรวจสอบย้อนหลังได้</div>
              <div className="text-xs text-slate-500 mt-0.5">บันทึก Audit Log ทุกการเปลี่ยนแปลง</div>
            </div>
          </div>
        </section>

        {/* Open Course Catalog */}
        <section id="courses" className="bg-white border-y border-slate-200 py-16">
          <div className="max-w-7xl mx-auto px-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-[#0F172A]">
                  หลักสูตรที่เปิดรับสมัคร
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  เข้าสู่ระบบด้วยบัญชี Google เพื่อลงทะเบียนและติดตามสถานะการอนุมัติของคุณ
                </p>
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {courses.length} หลักสูตรเปิดรับสมัคร
              </div>
            </div>

            {loadingCourses ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50 animate-pulse">
                    <div className="aspect-[4/3] bg-slate-200" />
                    <div className="p-5 space-y-3">
                      <div className="h-3 bg-slate-200 rounded w-1/2" />
                      <div className="h-5 bg-slate-200 rounded w-full" />
                      <div className="h-4 bg-slate-200 rounded w-3/4" />
                    </div>
                  </div>
                ))}
              </div>
            ) : courses.length === 0 ? (
              <div className="py-16 text-center border border-slate-200 rounded-lg bg-[#F7F8FA]">
                <p className="text-sm text-slate-600">ยังไม่มีหลักสูตรเปิดรับสมัครในขณะนี้</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {courses.map((course) => {
                  const remaining = Math.max(course.maxSeats - course.registeredCount, 0);
                  const isFull = remaining <= 0;
                  return (
                    <article
                      key={course.id}
                      className="flex flex-col border border-slate-200 rounded-lg overflow-hidden bg-white hover:border-slate-300 transition-colors"
                    >
                      <div className="aspect-[4/3] bg-slate-100 overflow-hidden flex items-center justify-center">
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
                          <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs font-mono">
                            {course.code}
                          </div>
                        )}
                      </div>

                      <div className="p-5 flex-1 flex flex-col">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5 mb-2">
                          <span className="font-mono tabular-nums">{course.code}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{course.category}</span>
                        </div>
                        <h3 className="text-base font-semibold text-[#0F172A] leading-snug mb-3">
                          {course.name}
                        </h3>

                        <div className="space-y-1.5 text-xs text-slate-600 mt-auto mb-5">
                          <div className="flex items-center gap-2">
                            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{formatThaiDate(course.startAt)}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{course.location}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="tabular-nums">
                              {isFull ? 'ที่นั่งเต็มแล้ว' : `ว่าง ${remaining} / ${course.maxSeats} ที่นั่ง`}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectCourseToSignIn(course.id)}
                          disabled={isFull || signingIn}
                          className="w-full py-2 px-4 text-sm font-medium rounded-md border border-[#1E3A5F] text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {isFull ? 'เต็มแล้ว' : 'สมัครเข้าอบรม'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Workflow */}
        <section id="workflow" className="max-w-7xl mx-auto px-6 py-16">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              กระบวนการลงทะเบียนและอนุมัติ (Human-in-the-loop)
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              แยกสถานะคำขอออกจากสถานะการส่งอีเมลอย่างชัดเจน เพื่อให้ตรวจสอบข้อผิดพลาดได้แม่นยำ
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 border-t border-slate-200 pt-8">
            <div>
              <FileCheck2 className="w-5 h-5 text-[#1E3A5F] mb-3" />
              <h3 className="text-sm font-semibold text-[#0F172A]">01. ส่งคำขอและตรวจอัตโนมัติ</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                ตรวจสอบรูปแบบอีเมล เบอร์โทรศัพท์ การลงทะเบียนซ้ำ ที่นั่งว่าง และความยินยอม PDPA ทันที
              </p>
            </div>
            <div>
              <Clock className="w-5 h-5 text-[#1E3A5F] mb-3" />
              <h3 className="text-sm font-semibold text-[#0F172A]">02. เจ้าหน้าที่กลั่นกรอง</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                Staff ตรวจสอบความถูกต้องเฉพาะหลักสูตรที่รับผิดชอบ ก่อนส่งต่อไปยังขั้นตอนอนุมัติ
              </p>
            </div>
            <div>
              <CheckCircle2 className="w-5 h-5 text-[#1E3A5F] mb-3" />
              <h3 className="text-sm font-semibold text-[#0F172A]">03. อนุมัติพร้อมตัดที่นั่งอัตโนมัติ</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                Admin กดอนุมัติหรือปฏิเสธพร้อมระบุเหตุผล ระบบจองที่นั่งแบบ Transaction ป้องกันที่นั่งเกิน
              </p>
            </div>
            <div>
              <ShieldCheck className="w-5 h-5 text-[#1E3A5F] mb-3" />
              <h3 className="text-sm font-semibold text-[#0F172A]">04. แจ้งผลและออกรหัสเช็กอิน</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                สร้างรหัส QR Check-in อัตโนมัติ ติดตามสถานะการส่งอีเมลและรองรับการลองส่งซ้ำ (Retry)
              </p>
            </div>
          </div>
        </section>

        {/* Governance */}
        <section id="governance" className="bg-white border-t border-slate-200 py-14">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A]">การควบคุมสิทธิ์ตามบทบาท (RBAC)</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                บังคับยืนยันตัวตนด้วย Google และแบ่งสิทธิ์ 4 ระดับ (User, Staff, Admin, Super Admin)
                ตรวจสอบทุกคำขอบนเซิร์ฟเวอร์
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A]">บันทึกประวัติการดำเนินการ (Audit Log)</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                จัดเก็บเหตุการณ์สำคัญแบบ Append-only ทั้งการอนุมัติ ปฏิเสธ แก้ไขข้อมูล เปลี่ยนสิทธิ์ และส่งออก CSV
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A]">สอดคล้องกฎหมาย PDPA</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                บันทึกความยินยอมพร้อมเวลาและเวอร์ชันนโยบาย ผู้สมัครมองเห็นเฉพาะข้อมูลของตนเองเท่านั้น
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-[#F7F8FA] py-6">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span>TrainFlow TH — Course Training Registration &amp; Approval System</span>
          <span>ฐานข้อมูล PostgreSQL พร้อมการยืนยันตัวตน Google Account</span>
        </div>
      </footer>
    </div>
  );
}
