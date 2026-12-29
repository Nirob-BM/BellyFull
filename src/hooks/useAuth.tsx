import { useState, useEffect, createContext, useContext, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { clearEmailMfa } from '@/lib/emailMfa';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  isAdmin: boolean;
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    // Generation counter: only the newest session application may write
    // state, so a slow admin-role check for a previous user can never
    // overwrite a newer sign-in/sign-out.
    let generation = 0;
    // Auth events are authoritative. getSession() only seeds the initial
    // state; if an event (e.g. SIGNED_OUT) arrived first, a late
    // getSession() result must not resurrect the old session.
    let authEventSeen = false;

    const applySession = async (nextSession: Session | null) => {
      const gen = ++generation;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        // Keep loading until the admin check finishes so the dashboard
        // doesn't redirect away before the role is known.
        setIsLoading(true);
        const admin = await checkAdminRole(nextSession.user.id);
        if (!active || gen !== generation) return;
        setIsAdmin(admin);
      } else {
        setIsAdmin(false);
      }
      if (active && gen === generation) setIsLoading(false);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        authEventSeen = true;
        if (event === 'TOKEN_REFRESHED') {
          // Same user, new token: update the session without re-running
          // the role check or flashing the loading state.
          setSession((current) =>
            current?.user?.id === nextSession?.user?.id ? nextSession : current,
          );
          return;
        }
        // Mark loading synchronously so pages wait for the role check.
        if (nextSession?.user) setIsLoading(true);
        setSession(nextSession);
        setUser(nextSession?.user ?? null);
        if (!nextSession?.user) setIsAdmin(false);
        setTimeout(() => { void applySession(nextSession); }, 0);
      }
    );

    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      if (!active || authEventSeen) return;
      void applySession(initialSession);
    }).catch(() => {
      if (active && !authEventSeen) setIsLoading(false);
    });

    return () => {
      active = false;
      generation++;
      subscription.unsubscribe();
    };
  }, []);

  const checkAdminRole = async (userId: string): Promise<boolean> => {
    try {
      const { data, error } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userId)
        .eq('role', 'admin')
        .maybeSingle();
      return !!data && !error;
    } catch {
      return false;
    }
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error as Error | null };
  };

  const signOut = async (): Promise<{ error: Error | null }> => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      // Keep local state: the session may still be valid, so callers must
      // not show "signed out" or navigate away as if it worked.
      return { error: error as Error };
    }
    clearEmailMfa();
    setUser(null);
    setSession(null);
    setIsAdmin(false);
    return { error: null };
  };

  return (
    <AuthContext.Provider value={{ user, session, isAdmin, isLoading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
