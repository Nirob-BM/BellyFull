import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Mail, Lock, Eye, EyeOff, ChefHat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';
import { z } from 'zod';
import { Helmet } from 'react-helmet-async';
import { supabase } from '@/integrations/supabase/client';

const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const Auth = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isRecovery, setIsRecovery] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    if (window.location.hash.includes('type=recovery')) setIsRecovery(true);
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setIsRecovery(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const handleForgotPassword = async () => {
    if (!formData.email) { setErrors({ email: 'Enter your email first, then tap Forgot password' }); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(formData.email, {
      redirectTo: `${window.location.origin}/auth`,
    });
    toast(error
      ? { title: 'Could not send reset email', description: 'Please try again later.', variant: 'destructive' }
      : { title: 'Reset email sent', description: 'Check your inbox for the password reset link.' });
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) { toast({ title: 'Password too short', description: 'Use at least 8 characters.', variant: 'destructive' }); return; }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) toast({ title: 'Reset failed', description: 'The link may have expired. Request a new one.', variant: 'destructive' });
    else { toast({ title: 'Password updated', description: 'You can now sign in.' }); setIsRecovery(false); navigate('/69'); }
  };

  const { signIn, user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (user && !isRecovery) {
      navigate('/69');
    }
  }, [user, navigate, isRecovery]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setErrors({ ...errors, [e.target.name]: '' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    try {
      loginSchema.parse(formData);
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
      const { error } = await signIn(formData.email, formData.password);
      if (error) {
        console.error('Login error:', error);
        // Generic message to prevent account enumeration
        toast({ title: 'Login Failed', description: 'Invalid credentials or unable to sign in.', variant: 'destructive' });
      } else {
        toast({ title: 'Welcome back!', description: 'You have successfully logged in.' });
        navigate('/69');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-hero flex items-center justify-center p-4">
      <Helmet>
        <title>Sign In — Belly Full Admin</title>
        <meta name="description" content="Sign in to manage Belly Full restaurant — orders, reservations, menu and site settings." />
        <meta name="robots" content="noindex,nofollow" />
        <link rel="canonical" href="https://bellyfull.lovable.app/auth" />
        <meta property="og:title" content="Sign In — Belly Full Admin" />
        <meta property="og:description" content="Restricted admin sign-in for Belly Full staff." />
        <meta property="og:url" content="https://bellyfull.lovable.app/auth" />
      </Helmet>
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
            <button type="button" onClick={handleForgotPassword} className="w-full text-sm text-secondary hover:underline">
              Forgot password?
            </button>
          </form>
          {isRecovery && (
            <form onSubmit={handleResetPassword} className="space-y-4 mt-6">
              <p className="text-sm text-muted-foreground">Set a new password for your admin account.</p>
              <Input type="password" placeholder="New password (min 8 characters)" aria-label="New password"
                value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="h-12" autoComplete="new-password" />
              <Button type="submit" size="lg" className="w-full h-12">Update password</Button>
            </form>
          )}

          <div className="mt-6 text-center">
            <p className="text-xs text-muted-foreground">
              Admin accounts are provisioned by the restaurant owner.
            </p>
          </div>

          <div className="mt-4 text-center">
            <a href="/" className="inline-flex min-h-11 items-center px-3 text-sm text-secondary hover:underline">
              ← Back to website
            </a>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default Auth;
