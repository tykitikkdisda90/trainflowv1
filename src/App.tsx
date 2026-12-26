import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import { LandingView } from './components/LandingView.tsx';
import { WorkspaceLayout, type WorkspaceTab } from './components/WorkspaceLayout.tsx';
import { CourseCatalogView } from './components/CourseCatalogView.tsx';
import { RegistrationModal } from './components/RegistrationModal.tsx';
import { UserPortalView } from './components/UserPortalView.tsx';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';
import { UsersRbacView } from './components/UsersRbacView.tsx';
import { AuditLogsView } from './components/AuditLogsView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import type {
  AppUser,
  AuditLogItem,
  CourseItem,
  DashboardMetrics,
  RegistrationItem,
} from './types.ts';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [publicCourses, setPublicCourses] = useState<CourseItem[]>([]);
  const [loadingPublicCourses, setLoadingPublicCourses] = useState(true);
  const [pendingCourseId, setPendingCourseId] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('courses');
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [registrations, setRegistrations] = useState<RegistrationItem[]>([]);
  const [staffHasNoAssignments, setStaffHasNoAssignments] = useState(false);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [allUsers, setAllUsers] = useState<AppUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [registerModalCourse, setRegisterModalCourse] = useState<CourseItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Load public catalog (no login required)
  const loadPublicCourses = useCallback(async () => {
    setLoadingPublicCourses(true);
    try {
      const res = await fetch('/api/public/courses');
      if (res.ok) {
        const data = await res.json();
        setPublicCourses(data.courses || []);
      }
    } catch {
      // ignore initial public fetch error
    } finally {
      setLoadingPublicCourses(false);
    }
  }, []);

  useEffect(() => {
    loadPublicCourses();
  }, [loadPublicCourses]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setAppUser(null);
        setAuthReady(true);
        return;
      }

      try {
        setAuthError(null);
        const token = await fbUser.getIdToken();
        const res = await fetch('/api/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setAuthError(data.error || 'ไม่สามารถยืนยันสิทธิ์บัญชีผู้ใช้ได้');
          setAppUser(null);
          await logOut();
        } else {
          const loadedUser = data.user as AppUser;
          setAppUser(loadedUser);
          setActiveTab(loadedUser.role === 'USER' ? 'courses' : 'dashboard');
        }
      } catch {
        setAuthError('เกิดข้อผิดพลาดในการเชื่อมต่อกับเซิร์ฟเวอร์');
        setAppUser(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsubscribe();
  }, []);

  // Load workspace data based on role
  const loadWorkspaceData = useCallback(async (user: AppUser, auditFilter = 'ALL') => {
    setLoadingData(true);
    setDataError(null);
    const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    const isStaffOrAbove = isAdmin || user.role === 'STAFF';
    const errors: string[] = [];

    try {
      const requests: Array<Promise<void>> = [];

      requests.push(
        authFetch('/api/courses').then(async (res) => {
          const d = await res.json().catch(() => ({}));
          if (res.ok) {
            setCourses(d.courses || []);
          } else {
            errors.push(d.error || 'โหลดรายการหลักสูตรไม่สำเร็จ');
          }
        }),
      );

      requests.push(
        authFetch('/api/registrations').then(async (res) => {
          const d = await res.json().catch(() => ({}));
          if (res.ok) {
            setRegistrations(d.registrations || []);
            setStaffHasNoAssignments(Boolean(d.staffHasNoAssignments));
          } else {
            errors.push(d.error || 'โหลดรายการลงทะเบียนไม่สำเร็จ');
          }
        }),
      );

      if (isStaffOrAbove) {
        requests.push(
          authFetch('/api/dashboard/metrics').then(async (res) => {
            const d = await res.json().catch(() => ({}));
            if (res.ok) {
              setMetrics(d);
            } else {
              errors.push(d.error || 'โหลดข้อมูล KPI ไม่สำเร็จ');
            }
          }),
        );
      }

      if (isAdmin) {
        requests.push(
          authFetch('/api/users').then(async (res) => {
            const d = await res.json().catch(() => ({}));
            if (res.ok) {
              setAllUsers(d.users || []);
            } else {
              errors.push(d.error || 'โหลดรายชื่อผู้ใช้งานไม่สำเร็จ');
            }
          }),
        );
        requests.push(
          authFetch(`/api/audit-logs?action=${encodeURIComponent(auditFilter)}`).then(async (res) => {
            const d = await res.json().catch(() => ({}));
            if (res.ok) {
              setAuditLogs(d.logs || []);
            } else {
              errors.push(d.error || 'โหลดประวัติการทำงานไม่สำเร็จ');
            }
          }),
        );
      }

      await Promise.all(requests);
      if (errors.length > 0) {
        setDataError(errors[0]);
      }
    } catch {
      setDataError('ไม่สามารถโหลดข้อมูลบางส่วนจากฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (appUser) {
      loadWorkspaceData(appUser, auditActionFilter);
    }
  }, [appUser, auditActionFilter, loadWorkspaceData]);

  // Open pending course registration modal right after login
  useEffect(() => {
    if (appUser && pendingCourseId && courses.length > 0) {
      const target = courses.find((c) => c.id === pendingCourseId);
      if (target) {
        setRegisterModalCourse(target);
        setPendingCourseId(null);
      }
    }
  }, [appUser, pendingCourseId, courses]);

  const handleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (error: unknown) {
      setPendingCourseId(null);
      const err = error as { code?: string; message?: string };
      switch (err.code) {
        case 'auth/popup-closed-by-user':
        case 'auth/cancelled-popup-request':
          setAuthError(null);
          break;
        case 'auth/popup-blocked':
          setAuthError('เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ (Pop-up) กรุณาอนุญาต Pop-up แล้วลองใหม่อีกครั้ง');
          break;
        case 'auth/unauthorized-domain':
          setAuthError(`โดเมน "${window.location.hostname}" ยังไม่ได้รับอนุญาตใน Firebase Authentication (Authorized Domains)`);
          break;
        case 'auth/operation-not-allowed':
          setAuthError('ยังไม่ได้เปิดใช้งาน Google Sign-In ใน Firebase Console');
          break;
        case 'auth/network-request-failed':
          setAuthError('ไม่สามารถเชื่อมต่อบริการยืนยันตัวตนได้ กรุณาตรวจสอบเครือข่ายอินเทอร์เน็ต');
          break;
        case 'auth/invalid-api-key':
          setAuthError('การตั้งค่า Firebase API Key ไม่ถูกต้อง');
          break;
        default:
          setAuthError(
            err.code
              ? `เข้าสู่ระบบด้วย Google ไม่สำเร็จ (${err.code})`
              : 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',
          );
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSelectCourseBeforeSignIn = async (courseId: number) => {
    setPendingCourseId(courseId);
    await handleSignIn();
  };

  const handleLogout = async () => {
    await logOut();
    setAppUser(null);
    setCourses([]);
    setRegistrations([]);
    setMetrics(null);
    setAllUsers([]);
    setAuditLogs([]);
    setPendingCourseId(null);
    setRegisterModalCourse(null);
    setToast(null);
    setDataError(null);
    setAuditActionFilter('ALL');
    setActiveTab('courses');
    loadPublicCourses();
  };

  const myRegistrations = appUser
    ? registrations.filter((r) => r.userId === appUser.id)
    : [];

  if (!authReady || (firebaseUser && !appUser && !authError)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] text-slate-600 text-sm">
        กำลังตรวจสอบสถานะการเข้าสู่ระบบ...
      </div>
    );
  }

  if (!firebaseUser || !appUser) {
    return (
      <LandingView
        courses={publicCourses}
        loadingCourses={loadingPublicCourses}
        authError={authError}
        signingIn={signingIn}
        onSignIn={handleSignIn}
        onSelectCourseToSignIn={handleSelectCourseBeforeSignIn}
      />
    );
  }

  return (
    <WorkspaceLayout
      user={appUser}
      activeTab={activeTab}
      onChangeTab={setActiveTab}
      onLogout={handleLogout}
    >
      {dataError && (
        <div className="mb-5 p-3.5 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
          {dataError}
        </div>
      )}

      {toast && (
        <div className="mb-5 p-3.5 bg-emerald-50 border border-emerald-200 rounded-md text-sm text-emerald-800 flex items-center justify-between">
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs font-medium underline cursor-pointer"
          >
            ปิด
          </button>
        </div>
      )}

      {(activeTab === 'dashboard' || activeTab === 'registrations') &&
        appUser.role !== 'USER' && (
          <AdminDashboardView
            mode={activeTab}
            user={appUser}
            metrics={metrics}
            courses={courses}
            registrations={registrations}
            staffHasNoAssignments={staffHasNoAssignments}
            loading={loadingData}
            onRefresh={() => loadWorkspaceData(appUser, auditActionFilter)}
          />
        )}

      {activeTab === 'courses' && (
        <CourseCatalogView
          user={appUser}
          courses={courses}
          allUsers={allUsers}
          loading={loadingData}
          onRefresh={() => loadWorkspaceData(appUser, auditActionFilter)}
          onRegisterCourse={(course) => setRegisterModalCourse(course)}
        />
      )}

      {activeTab === 'my-registrations' && (
        <UserPortalView
          registrations={myRegistrations}
          loading={loadingData}
          onRefresh={() => loadWorkspaceData(appUser, auditActionFilter)}
          onGoToCourses={() => setActiveTab('courses')}
        />
      )}

      {activeTab === 'users' &&
        (appUser.role === 'ADMIN' || appUser.role === 'SUPER_ADMIN') && (
          <UsersRbacView
            currentUser={appUser}
            users={allUsers}
            loading={loadingData}
            onRefresh={() => loadWorkspaceData(appUser, auditActionFilter)}
          />
        )}

      {activeTab === 'audit' &&
        (appUser.role === 'ADMIN' || appUser.role === 'SUPER_ADMIN') && (
          <AuditLogsView
            logs={auditLogs}
            loading={loadingData}
            actionFilter={auditActionFilter}
            onChangeActionFilter={(next) => setAuditActionFilter(next)}
          />
        )}

      {activeTab === 'profile' && (
        <ProfileView
          user={appUser}
          onUpdated={(updated) => setAppUser(updated)}
        />
      )}

      {registerModalCourse && (
        <RegistrationModal
          course={registerModalCourse}
          user={appUser}
          onClose={() => setRegisterModalCourse(null)}
          onSubmitted={() => {
            setRegisterModalCourse(null);
            setToast('ส่งใบสมัครอบรมเรียบร้อยแล้ว ระบบได้ตรวจสอบข้อมูลเบื้องต้นและส่งเข้าสู่คิวเจ้าหน้าที่');
            setActiveTab('my-registrations');
            loadWorkspaceData(appUser, auditActionFilter);
          }}
        />
      )}
    </WorkspaceLayout>
  );
}
