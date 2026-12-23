import { useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from '../lib/router';
import { api, tokenKey } from '../services/api';
import { useLobbyStore } from '../services/lobbyStore';

type Mode = 'login' | 'signup' | 'verify' | 'recover' | 'reset';

export default function AuthLanding({ onDone }: { onDone: () => void }) {
  const login = useLobbyStore(state => state.login);
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [name, setName] = useState('');
  const [visibleName, setVisibleName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function switchMode(next: Mode) { setMode(next); setError(''); setNotice(''); }
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('');
    if ((mode === 'signup' || mode === 'reset') && (Array.from(password).length < 8 || Array.from(password).length > 256)) {
      setError('Password must be 8 to 256 characters.'); return;
    }
    if ((mode === 'signup' || mode === 'reset') && password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      if (mode === 'login') { await login(email, password); onDone(); }
      else if (mode === 'signup') { await api.register({ email, password, name, visibleName }); switchMode('verify'); setNotice('Check your college inbox for an eight-digit verification code.'); }
      else if (mode === 'verify') { const result = await api.verify(email, code); localStorage.setItem(tokenKey, result.token); onDone(); }
      else if (mode === 'recover') { await api.requestRecovery(email); switchMode('reset'); setNotice('If the account exists, a recovery code has been sent.'); }
      else { await api.completeRecovery(email, code, password); switchMode('login'); setNotice('Password updated. Log in with your new password.'); }
    } catch (cause) {
      const err = cause as Error & { status?: number };
      if (mode === 'login' && err.status === 403) { switchMode('verify'); setNotice('Verify your college email before signing in.'); }
      else setError(err.message);
    } finally { setBusy(false); }
  }

  return <main className="landing"><div className="landing-orb orb-a"/><div className="landing-orb orb-b"/><section className="login-card">
    <Link className="brand landing-brand" to="/"><span className="brand-glyph">c</span><span>campushub</span><i>.</i></Link>
    <p className="tagline">Your campus account</p>
    <div className="feed-tabs"><button type="button" className={mode === 'login' ? 'selected' : ''} onClick={() => switchMode('login')}>Log in</button><button type="button" className={mode === 'signup' ? 'selected' : ''} onClick={() => switchMode('signup')}>Sign up</button></div>
    <form className="login-form" onSubmit={submit}>
      <label htmlFor="college-email">College email</label><input id="college-email" type="email" value={email} onChange={event => setEmail(event.target.value.toLowerCase())} placeholder="firstname.lastname_branch_year@college.edu" required/>
      {(mode === 'login' || mode === 'signup' || mode === 'reset') && <><label htmlFor="college-password">Password</label><input id="college-password" type="password" value={password} onChange={event => setPassword(event.target.value)} required/></>}
      {(mode === 'signup' || mode === 'reset') && <><label htmlFor="college-confirm">Confirm password</label><input id="college-confirm" type="password" value={confirm} onChange={event => setConfirm(event.target.value)} required/></>}
      {mode === 'signup' && <><label htmlFor="college-name">Real name</label><input id="college-name" value={name} onChange={event => setName(event.target.value)} required/><label htmlFor="college-visible">Visible name</label><input id="college-visible" value={visibleName} onChange={event => setVisibleName(event.target.value)} minLength={3} maxLength={20} required/></>}
      {(mode === 'verify' || mode === 'reset') && <><label htmlFor="college-code">Eight-digit code</label><input id="college-code" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} value={code} onChange={event => setCode(event.target.value)} required/></>}
      {error && <small role="alert">{error}</small>}{notice && <small role="status">{notice}</small>}
      <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Please wait…' : ({ login: 'Log in', signup: 'Create account', verify: 'Verify email', recover: 'Send recovery code', reset: 'Reset password' }[mode])} <ArrowRight size={17}/></button>
    </form>
    {mode === 'login' && <button className="auth-link" onClick={() => switchMode('recover')}>Forgot password?</button>}
    {mode === 'verify' && <button className="auth-link" disabled={busy} onClick={async () => { setError(''); try { await api.resendVerification(email); setNotice('A new code was sent.'); } catch (cause) { setError((cause as Error).message); } }}>Resend verification code</button>}
    {(mode === 'recover' || mode === 'reset') && <button className="auth-link" onClick={() => switchMode('login')}>Back to login</button>}
  </section></main>;
}
