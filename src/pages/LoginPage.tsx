import { useState, type FormEvent } from 'react';
import {
  Eye,
  EyeOff,
  ShieldCheck,
  Loader2,
  AlertCircle,
  Lock,
  Mail,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from '../components/PWAInstallButton';

export function LoginPage() {
  const { loginWithGoogle, loginWithEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForgotNote, setShowForgotNote] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter both your college email and password.');
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      await loginWithEmail(email.trim(), password, rememberMe);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setIsGoogleLoading(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or could not be completed.'
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F6F7FB] dark:bg-[#0B1120]">
      {/* Left: Architectural Campus Showcase */}
      <div className="hidden lg:flex lg:col-span-6 relative overflow-hidden bg-[#101A35] text-white flex-col justify-between p-12">
        {!imgFailed && (
          <img
            src="/src/assets/images/campus_login_arch_1798214721572.jpg"
            alt="Sharadabai Pawar College Computer Science campus building at dusk"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#101A35] via-[#101A35]/65 to-[#101A35]/40"
        />

        <div className="relative z-10 flex items-center gap-3">
          <img
            src="/icon.svg"
            alt="AttendEase"
            className="w-10 h-10 rounded-xl shadow-lg shrink-0"
          />
          <div>
            <p className="font-display text-lg font-bold tracking-tight">AttendEase</p>
            <p className="text-xs text-slate-300">Department of Computer Science</p>
          </div>
        </div>

        <div className="relative z-10 max-w-lg space-y-5">
          <h1 className="font-display text-balance text-4xl font-bold leading-[1.15] tracking-tight">
            Smart College Attendance &amp; Academic Management
          </h1>
          <p className="text-slate-200 text-base leading-relaxed">
            Sharadabai Pawar Arts, Commerce and Science College, Shardanagar —
            unified portal for FY, SY, and TY B.Sc. Computer Science faculty,
            administrators, and students.
          </p>
          <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/15 text-sm">
            <div>
              <p className="font-mono font-semibold text-white">3 Portals</p>
              <p className="text-xs text-slate-300 mt-0.5">HOD · Teacher · Student</p>
            </div>
            <div>
              <p className="font-mono font-semibold text-white">75% Radar</p>
              <p className="text-xs text-slate-300 mt-0.5">Live shortage alerts</p>
            </div>
            <div>
              <p className="font-mono font-semibold text-white">Verified</p>
              <p className="text-xs text-slate-300 mt-0.5">Full audit trail</p>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-400">
          Academic Year 2026–27 · Role permissions are assigned exclusively by the college administration.
        </p>
      </div>

      {/* Right: Sign-In Form */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-7 animate-reveal">
          <div className="lg:hidden flex items-center gap-3 mb-2">
            <img
              src="/icon.svg"
              alt="AttendEase"
              className="w-10 h-10 rounded-xl shadow-sm shrink-0"
            />
            <div>
              <p className="font-display text-lg font-bold text-[#101A35] dark:text-white">
                AttendEase
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sharadabai Pawar College · B.Sc. CS
              </p>
            </div>
          </div>

          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#101A35] dark:text-white">
              Sign in to AttendEase
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              You are automatically routed to your assigned Admin, Teacher, or Student
              portal after authentication.
            </p>
          </div>

          {/* Primary Google Sign-In */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-7 shadow-sm space-y-5">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isGoogleLoading || isSubmitting}
              className="w-full h-11 inline-flex items-center justify-center gap-3 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-medium text-slate-900 dark:text-white transition-colors cursor-pointer disabled:opacity-60"
            >
              {isGoogleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" aria-hidden="true" />
              ) : (
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
              )}
              Continue with Google
            </button>

            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              <span>or use college email credentials</span>
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5"
                >
                  College Email
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@spcollege.edu.in"
                    className="w-full h-11 pl-10 pr-3.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:border-[#5146E5] focus:ring-2 focus:ring-indigo-100 dark:focus:ring-indigo-900/50 outline-none transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-11 pl-10 pr-11 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:border-[#5146E5] focus:ring-2 focus:ring-indigo-100 dark:focus:ring-indigo-900/50 outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 accent-[#5146E5] rounded"
                  />
                  <span>Remember session</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowForgotNote((prev) => !prev)}
                  className="text-[#5146E5] dark:text-indigo-400 hover:underline font-medium cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>

              {showForgotNote && (
                <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg p-3 leading-relaxed">
                  For security, password resets for teacher and student accounts are
                  handled by the Computer Science HOD inside the Admin portal, or sign
                  in using your linked Google account.
                </p>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-3 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || isGoogleLoading}
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-[#5146E5] hover:bg-[#4338CA] text-white text-sm font-medium shadow-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Verifying...
                  </>
                ) : (
                  'Secure Sign In'
                )}
              </button>
            </form>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>Protected with server-side role verification &amp; encrypted credentials.</span>
            </div>
          </div>

          <div className="flex justify-center">
            <PWAInstallButton />
          </div>
        </div>
      </div>
    </div>
  );
}
