import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { io, type Socket } from 'socket.io-client';
import { auth, logOutFirebase, signInWithGoogle } from '../lib/firebase';
import { apiFetch, getActiveBearerToken, setMemoryToken } from '../lib/api';
import type {
  AuthUser,
  NotificationItem,
  PreviewOptions,
} from '../types/attendEase';

interface ToastMessage {
  id: string;
  title: string;
  tone: 'success' | 'error' | 'info';
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  darkMode: boolean;
  toggleDarkMode: () => void;
  previewOptions: PreviewOptions | null;
  notifications: NotificationItem[];
  unreadCount: number;
  markAllNotificationsRead: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  logout: () => Promise<void>;
  updateLocalUser: (user: AuthUser) => void;
  toasts: ToastMessage[];
  pushToast: (title: string, tone?: 'success' | 'error' | 'info') => void;
  dismissToast: (id: string) => void;
  liveRevision: number;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [previewOptions, setPreviewOptions] = useState<PreviewOptions | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [liveRevision, setLiveRevision] = useState(0);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('attendease_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('attendease_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [darkMode]);

  const pushToast = useCallback(
    (title: string, tone: 'success' | 'error' | 'info' = 'info') => {
      const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, title, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await apiFetch('/api/notifications');
      if (res.ok) {
        const data = await res.json();
        setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
      }
    } catch {
      // Silent retry next action
    }
  }, []);

  const connectSocket = useCallback(async () => {
    const token = await getActiveBearerToken();
    if (!token) return;
    if (socketRef.current) {
      socketRef.current.disconnect();
    }
    const socket = io('/', {
      path: '/socket.io',
      auth: { token },
      reconnectionAttempts: 5,
    });
    socket.on('notification:new', (notif: NotificationItem) => {
      setNotifications((prev) =>
        prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev]
      );
      pushToast(notif.title, 'info');
    });
    socket.on('attendance:updated', () => setLiveRevision((n) => n + 1));
    socket.on('leave:created', () => setLiveRevision((n) => n + 1));
    socket.on('leave:updated', () => setLiveRevision((n) => n + 1));
    socket.on('students:imported', () => setLiveRevision((n) => n + 1));
    socket.on('timetable:updated', () => setLiveRevision((n) => n + 1));
    socketRef.current = socket;
  }, [pushToast]);

  const hydrateSession = useCallback(async () => {
    try {
      const res = await apiFetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setPreviewOptions(data.previewOptions ?? null);
        await refreshNotifications();
        await connectSocket();
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    }
  }, [connectSocket, refreshNotifications]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const idToken = await fbUser.getIdToken();
          const res = await fetch('/api/auth/google', {
            method: 'POST',
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (res.ok) {
            setMemoryToken(null);
            await hydrateSession();
          } else {
            setUser(null);
          }
        } catch {
          setUser(null);
        }
      } else {
        // Keep email/JWT session if active
        const hasToken = await getActiveBearerToken();
        if (!hasToken) {
          setUser(null);
        }
      }
      setLoading(false);
    });

    return () => {
      unsubscribe();
      socketRef.current?.disconnect();
    };
  }, [hydrateSession]);

  const loginWithGoogle = useCallback(async () => {
    const cred = await signInWithGoogle();
    const idToken = await cred.user.getIdToken();
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Google sign-in failed.');
    }
    setMemoryToken(null);
    await hydrateSession();
    pushToast(`Welcome back, ${data.user.fullName}`, 'success');
  }, [hydrateSession, pushToast]);

  const loginWithEmail = useCallback(
    async (email: string, password: string, rememberMe: boolean) => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, rememberMe }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Sign-in failed.');
      }
      setMemoryToken(data.token);
      setUser(data.user);
      await hydrateSession();
      pushToast(`Signed in as ${data.user.fullName}`, 'success');
    },
    [hydrateSession, pushToast]
  );

  const logout = useCallback(async () => {
    socketRef.current?.disconnect();
    socketRef.current = null;
    setMemoryToken(null);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      await logOutFirebase();
    } catch {
      // Ignore logout network glitch
    }
    setUser(null);
    setPreviewOptions(null);
    setNotifications([]);
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    const res = await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    }
  }, []);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        darkMode,
        toggleDarkMode: () => setDarkMode((d) => !d),
        previewOptions,
        notifications,
        unreadCount,
        markAllNotificationsRead,
        refreshNotifications,
        loginWithGoogle,
        loginWithEmail,
        logout,
        updateLocalUser: setUser,
        toasts,
        pushToast,
        dismissToast,
        liveRevision,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
