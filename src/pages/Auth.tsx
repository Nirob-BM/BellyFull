import { useState, useEffect } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Mail, Lock, Eye, EyeOff, ChefHat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';
import { z } from 'zod';
import Seo from "@/components/Seo";
import { supabase } from '@/integrations/supabase/client';
import { emailMfaEnabled, isEmailMfaVerified, markEmailMfaVerified, normalizeCode, isValidCode } from '@/lib/emailMfa';

// One minimum everywhere (sign-in hint, reset, placeholder). Note: this
// only rejects short passwords client-side; Supabase Auth policy + MFA
// must also be set in the dashboard — code cannot enforce those.
export const ADMIN_PASSWORD_MIN = 10;
const loginSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  password: z.string().min(ADMIN_PASSWORD_MIN, `Password must be at least ${ADMIN_PASSWORD_MIN} characters`),
});

const Auth = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isRecovery, setIsRecovery] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [resetCooldown, setResetCooldown] = useState(0);
  const [isResetting, setIsResetting] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaSent, setMfaSent] = useState(false);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  // Intended admin page after login (?next=/69/orders or router state),
  // restricted to the admin area so it can never be an open redirect.
  const rawNext = searchParams.get('next')
    || (location.state as { from?: string } | null)?.from || '';
  const nextPath = /^\/69(\/|\?|$)/.test(rawNext) ? rawNext : '/69';

  useEffect(() => {
    if (window.location.hash.includes('type=recovery')) setIsRecovery(true);
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setIsRecovery(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const t = setTimeout(() => setResetCooldown((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resetCooldown]);

  const handleForgotPassword = async () => {
    if (resetCooldown > 0) return;
    const email = formData.email.trim().toLowerCase();
    if (!z.string().email().safeParse(email).success) {
      setErrors({ email: 'Enter a valid email first, then tap Forgot password' });
      return;
    }
    setResetCooldown(60); // client cooldown; server rate limit still applies
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth`,
    });
    toast(error
      ? { title: 'Could not send reset email', description: 'Please try again later.', variant: 'destructive' }
      : { title: 'Reset email sent', description: 'Check your inbox for the password reset link.' });
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < ADMIN_PASSWORD_MIN) {
      toast({ title: 'Password too short', description: `Use at least ${ADMIN_PASSWORD_MIN} characters.`, variant: 'destructive' });
      return;
    }
    if (isResetting) return;
    setIsResetting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) toast({ title: 'Reset failed', description: 'The link may have expired. Request a new one.', variant: 'destructive' });
      else { toast({ title: 'Password updated', description: 'You can now sign in.' }); setIsRecovery(false); setNewPassword(''); if (!emailMfaEnabled()) navigate(nextPath); }
    } finally {
      setIsResetting(false);
    }
  };

  const { signIn, user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const needsEmailCode = !!user && emailMfaEnabled() && !isEmailMfaVerified(user.id);
  useEffect(() => {
    if (user && !isRecovery && !needsEmailCode) {
      navigate(nextPath);
    }
  }, [user, navigate, isRecovery, nextPath, needsEmailCode]);

  const sendEmailCode = async () => {
    if (!user?.email || mfaBusy) return;
    setMfaBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ email: user.email, options: { shouldCreateUser: false } });
    setMfaBusy(false);
    if (error) toast({ title: 'Could not send code', description: 'Please try again later.', variant: 'destructive' });
    else { setMfaSent(true); toast({ title: 'Code sent', description: 'Check your email for the 6-digit code.' }); }
  };
  const verifyEmailCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email || !isValidCode(mfaCode) || mfaBusy) return;
    setMfaBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: user.email, token: normalizeCode(mfaCode), type: 'email' });
    setMfaBusy(false);
    if (error) toast({ title: 'Invalid code', description: 'Check the code and try again.', variant: 'destructive' });
    else { markEmailMfaVerified(user.id); navigate(nextPath); }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setErrors({ ...errors, [e.target.name]: '' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    try {
      loginSchema.parse({ email: formData.email.trim().toLowerCase(), password: formData.password });
    } catch (err) {
      if (err instanceof z.ZodError) {
        const fieldErrors: Record<string, string> = {};
        err.issues.forEach((error) => {
          if (error.path[0]) {
            fieldErrors[error.path[0] as string] = error.message;
          }
        });
        setErrors(fieldErrors);
        return;
      }
    }

    setIsSubmitting(true);

    try {
      const { error } = await signIn(formData.email.trim().toLowerCase(), formData.password);
      if (error) {
        // Generic message to prevent account enumeration
        toast({ title: 'Login Failed', description: 'Invalid credentials or unable to sign in.', variant: 'destructive' });
      } else {
        toast({ title: 'Welcome back!', description: emailMfaEnabled() ? 'Now enter the code from your email.' : 'You have successfully logged in.' });
        if (!emailMfaEnabled()) navigate(nextPath);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-hero flex items-center justify-center p-4">
      <Seo
        title="Sign In — Belly Full Admin"
        description="Sign in to manage Belly Full restaurant — orders, reservations, menu and site settings."
        path="/auth"
        ogDescription="Restricted admin sign-in for Belly Full staff."
        noindex
      />
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <div className="bg-card rounded-2xl shadow-elegant-lg p-8">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 mb-4">
              <ChefHat className="w-8 h-8 text-primary" />
            </div>
            <h1 className="font-display text-2xl font-bold text-foreground">Belly Full Admin</h1>
            <p className="text-muted-foreground mt-2">Sign in to manage your restaurant</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                <Input
                  type="email"
                  name="email"
                  placeholder="Email Address"
                  aria-label="Email address"
                  value={formData.email}
                  onChange={handleChange}
                  className="pl-10 h-12"
                  autoComplete="email"
                />
              </div>
              {errors.email && <p className="text-destructive text-sm">{errors.email}</p>}
            </div>

            <div className="space-y-1">
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  placeholder="Password"
                  aria-label="Password"
                  value={formData.password}
                  onChange={handleChange}
                  className="pl-10 pr-10 h-12"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
              {errors.password && <p className="text-destructive text-sm">{errors.password}</p>}
            </div>

            <Button
              type="submit"
              size="lg"
              className="w-full bg-primary text-primary-foreground h-12"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Please wait...' : 'Sign In'}
            </Button>
            <button type="button" onClick={handleForgotPassword} disabled={resetCooldown > 0}
              className="w-full text-sm text-gold-text hover:underline disabled:opacity-60 disabled:no-underline">
              {resetCooldown > 0 ? `Forgot password? Wait ${resetCooldown}s to resend` : 'Forgot password?'}
            </button>
          </form>
          {needsEmailCode && !isRecovery && (
            <form onSubmit={verifyEmailCode} className="space-y-4 mt-6">
              <p className="text-sm text-muted-foreground">Enter the 6-digit code sent to your email.</p>
              <Input inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" aria-label="Email code"
                value={mfaCode} onChange={(e) => setMfaCode(normalizeCode(e.target.value))} className="h-12" />
              <Button type="button" size="lg" variant="outline" className="w-full h-12" disabled={mfaBusy} onClick={sendEmailCode}>
                {mfaSent ? 'Resend code' : 'Send code to my email'}
              </Button>
              <Button type="submit" size="lg" className="w-full h-12" disabled={mfaBusy || !isValidCode(mfaCode)}>
                {mfaBusy ? 'Please wait...' : 'Verify code'}
              </Button>
            </form>
          )}
          {isRecovery && (
            <form onSubmit={handleResetPassword} className="space-y-4 mt-6">
              <p className="text-sm text-muted-foreground">Set a new password for your admin account.</p>
              <Input type="password" placeholder={`New password (min ${ADMIN_PASSWORD_MIN} characters)`} aria-label="New password"
                value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="h-12" autoComplete="new-password" />
              <Button type="submit" size="lg" className="w-full h-12" disabled={isResetting}>{isResetting ? 'Updating…' : 'Update password'}</Button>
            </form>
          )}

          <div className="mt-6 text-center">
            <p className="text-xs text-muted-foreground">
              Admin accounts are provisioned by the restaurant owner.
            </p>
          </div>

          <div className="mt-4 text-center">
            <a href="/" className="inline-flex min-h-11 items-center px-3 text-sm text-gold-text hover:underline">
              ← Back to website
            </a>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default Auth;
