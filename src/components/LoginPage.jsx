import { useState } from 'react';
import { isSupabaseConfigured, supabase, supabaseConfigError } from '../lib/supabase';

export function LoginPage() {
  const [isRegistering, setIsRegistering] = useState(false);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [selectedPortal, setSelectedPortal] = useState('student');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setMessage('');

    if (!isSupabaseConfigured || !supabase) {
      setError(supabaseConfigError || 'Supabase is not configured. Check the values in .env.local and restart the app.');
      return;
    }

    setIsSubmitting(true);
    sessionStorage.setItem('campus-club-portal', selectedPortal);
    const result = isRegistering
      ? await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } },
        })
      : await supabase.auth.signInWithPassword({ email, password });

    setIsSubmitting(false);

    if (result.error) {
      setError(result.error.message);
      return;
    }

    if (isRegistering && !result.data.session) {
      setMessage('Account created. Check your email to confirm your account, then sign in.');
    }
  }

  async function handleGoogleSignIn() {
    setError('');
    setMessage('');

    if (!isSupabaseConfigured || !supabase) {
      setError(supabaseConfigError || 'Supabase is not configured. Check the values in .env.local and restart the app.');
      return;
    }

    setIsSubmitting(true);
    sessionStorage.setItem('campus-club-portal', selectedPortal);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });

    if (oauthError) {
      setIsSubmitting(false);
      setError(oauthError.message);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="brand auth-brand">
          <span className="brand-mark">CC</span>
          <span>Campus Club Explorer</span>
        </div>
        <p className="eyebrow">Your campus, your community</p>
        <h1 id="auth-title">{isRegistering ? 'Create your account' : 'Welcome back'}</h1>
        <p className="auth-intro">
          {isRegistering
            ? 'Create an account to discover clubs and request membership.'
            : 'Sign in to discover clubs, events, and your membership requests.'}
        </p>

        {!isRegistering && (
          <fieldset className="portal-selector">
            <legend>Sign in as</legend>
            <div className="portal-options">
              {[
                ['student', 'Student'],
                ['club_lead', 'Club lead'],
                ['admin', 'Administrator'],
              ].map(([value, label]) => (
                <label className={selectedPortal === value ? 'portal-option selected' : 'portal-option'} key={value}>
                  <input type="radio" name="portal" value={value} checked={selectedPortal === value} onChange={(event) => setSelectedPortal(event.target.value)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          {isRegistering && (
            <label>
              Full name
              <input value={fullName} onChange={(event) => setFullName(event.target.value)} required />
            </label>
          )}
          <label>
            Campus email
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <div className="password-field">
            <label htmlFor="account-password">Password</label>
            <div className="password-input-wrap">
              <input
                id="account-password"
                type={isPasswordVisible ? 'text' : 'password'}
                autoComplete={isRegistering ? 'new-password' : 'current-password'}
                minLength="6"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <button
                className="password-toggle"
                type="button"
                onClick={() => setIsPasswordVisible((visible) => !visible)}
                aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
                aria-pressed={isPasswordVisible}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {isPasswordVisible
                    ? <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>
                    : <><path d="m3 3 18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a14.8 14.8 0 0 1-3.1 3.8M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7a10.7 10.7 0 0 0 3-.4" /></>}
                </svg>
              </button>
            </div>
          </div>
          {error && <p className="form-message error-message" role="alert">{error}</p>}
          {message && <p className="form-message success-message" role="status">{message}</p>}
          <button className="auth-submit" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Please wait...' : isRegistering ? 'Create account' : 'Sign in'}
          </button>
        </form>

        {!isRegistering && (
          <>
            <div className="auth-divider"><span>or</span></div>
            <button className="google-submit" type="button" onClick={handleGoogleSignIn} disabled={isSubmitting}>
              <span className="google-mark" aria-hidden="true">G</span>
              Continue with Google
            </button>
          </>
        )}

        <button className="auth-switch" type="button" onClick={() => { setIsRegistering(!isRegistering); setIsPasswordVisible(false); setSelectedPortal('student'); setError(''); setMessage(''); }}>
          {isRegistering ? 'Already have an account? Sign in' : 'New student? Create an account'}
        </button>
      </section>
    </main>
  );
}
