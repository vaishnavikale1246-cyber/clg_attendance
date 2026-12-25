import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastHost } from './components/ToastHost';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LoginPage } from './pages/LoginPage';
import { AdminPortal } from './pages/AdminPortal';
import { TeacherPortal } from './pages/TeacherPortal';
import { StudentPortal } from './pages/StudentPortal';

function AttendEaseRouter() {
  const { user, loading } = useAuth();
  const [adminPreview, setAdminPreview] = useState<'ADMIN' | 'TEACHER' | 'STUDENT'>('ADMIN');

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F7FB] dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-[#5146E5]" aria-hidden="true" />
        Loading AttendEase...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  // Strict RBAC routing — non-admins can never preview or switch roles
  if (user.role === 'ADMIN') {
    if (adminPreview === 'TEACHER') {
      return (
        <TeacherPortal
          isAdminPreview
          onExitPreview={() => setAdminPreview('ADMIN')}
        />
      );
    }
    if (adminPreview === 'STUDENT') {
      return (
        <StudentPortal
          isAdminPreview
          onExitPreview={() => setAdminPreview('ADMIN')}
        />
      );
    }
    return <AdminPortal onPreviewRole={setAdminPreview} />;
  }

  if (user.role === 'TEACHER') {
    return <TeacherPortal />;
  }

  return <StudentPortal />;
}

export default function App() {
  return (
    <AuthProvider>
      <AttendEaseRouter />
      <ToastHost />
      <OfflineIndicator />
    </AuthProvider>
  );
}
