import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from '../lib/router';
import { api, request, tokenKey } from '../services/api';
import { useLobbyStore } from '../services/lobbyStore';

type Mode = 'login' | 'signup' | 'verify' | 'recover' | 'reset' | 'appeal' | 'appeal-confirm';

export default function AuthLanding({ onDone }: { onDone: () => void }) {
  const login = useLobbyStore(state => state.login);
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [statement,setStatement]=useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [accountConflict, setAccountConflict] = useState(false);
  const [resendAvailableAt,setResendAvailableAt]=useState(0);
  const [resendSeconds,setResendSeconds]=useState(0);

  useEffect(()=>{if(mode!=='verify')return;const tick=()=>setResendSeconds(Math.max(0,Math.ceil((resendAvailableAt-Date.now())/1000)));tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer);},[mode,resendAvailableAt]);

  function switchMode(next: Mode) { setMode(next); setCode(''); setError(''); setNotice(''); setAccountConflict(false); if(next!=='verify')setResendAvailableAt(0); }
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice(''); setAccountConflict(false);
    if ((mode === 'signup' || mode === 'reset') && (Array.from(password).length < 8 || Array.from(password).length > 256)) {
      setError('Password must be 8 to 256 characters.'); return;
    }
    if ((mode === 'signup' || mode === 'reset') && password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      if (mode === 'login') { await login(email, password); onDone(); }
      else if (mode === 'signup') { await api.register({ email, password }); switchMode('verify'); setResendAvailableAt(Date.now()+60000); setNotice('Check your email for a six-digit verification code.'); }
      else if (mode === 'verify') { const result = await api.verify(email, code); localStorage.setItem(tokenKey, result.token); onDone(); }
      else if (mode === 'recover') { await api.requestRecovery(email); switchMode('reset'); setNotice('If the account exists, a recovery code has been sent.'); }
      else if (mode === 'appeal') {
        await request('/auth/appeals/request',{method:'POST',body:JSON.stringify({email})});
        switchMode('appeal-confirm');setNotice('If this restriction can be appealed, a six-digit code was sent to your college email.');
      }
      else if (mode === 'appeal-confirm') {
        await request('/auth/appeals',{method:'POST',body:JSON.stringify({email,code,statement})});
        setStatement('');switchMode('login');setNotice('Appeal submitted. Guild Master will review it and email the decision.');
      }
      else { await api.completeRecovery(email, code, password); switchMode('login'); setNotice('Password updated. Log in with your new password.'); }
    } catch (cause) {
      const err = cause as Error & { status?: number;code?:string };
      if (mode === 'login' && err.code === 'ACCOUNT_RESTRICTED') { switchMode('appeal');setNotice('This account is restricted. You can request an appeal code.'); }
      else if (mode === 'login' && err.status === 403) { switchMode('verify'); setNotice('Verify your college email before signing in.'); }
      else if(mode==='signup'&&err.code==='EMAIL_DELIVERY_FAILED'){switchMode('verify');setError('Your account was created, but we could not send the code. Try resending it.');}
      else if(mode==='signup'&&err.code==='ACCOUNT_CONFLICT'){setAccountConflict(true);setError('An account already exists for this email. Log in, or continue verification if it is pending.');}
      else if(err.code==='CODE_EXPIRED')setError('This code has expired. Request a new code.');
      else if(err.code==='INVALID_OR_EXPIRED_CODE')setError('The code is incorrect or expired. Please try again.');
      else setError(err.message);
    } finally { setBusy(false); }
  }

  return <main className="landing"><div className="landing-orb orb-a"/><div className="landing-orb orb-b"/><section className="login-card">
    <Link className="brand landing-brand" to="/"><span className="brand-glyph">g</span><span>Guild</span><i>.</i></Link>
    <p className="tagline">Your campus account</p>
    <div className="feed-tabs"><button type="button" className={mode === 'login' ? 'selected' : ''} onClick={() => switchMode('login')}>Log in</button><button type="button" className={mode === 'signup' ? 'selected' : ''} onClick={() => switchMode('signup')}>Sign up</button></div>
    <form className="login-form" onSubmit={submit}>
      <label htmlFor="college-email">College email</label><input id="college-email" type="email" value={email} onChange={event => setEmail(event.target.value.toLowerCase())} placeholder="name@tsdcem.ac.in" required/>
      {mode==='signup'&&<small>Students: firstname.lastname_branch_year@tsdcem.ac.in. Campus Head flair: name or firstname.lastname@tsdcem.ac.in. The flair reflects email format, not verified faculty status.</small>}
      {(mode === 'login' || mode === 'signup' || mode === 'reset') && <><label htmlFor="college-password">Password</label><input id="college-password" type="password" value={password} onChange={event => setPassword(event.target.value)} required/></>}
      {(mode === 'signup' || mode === 'reset') && <><label htmlFor="college-confirm">Confirm password</label><input id="college-confirm" type="password" value={confirm} onChange={event => setConfirm(event.target.value)} required/></>}
      {(mode === 'verify' || mode === 'reset' || mode === 'appeal-confirm') && <><label htmlFor="college-code">Six-digit code</label><input id="college-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g,''))} required/></>}
      {mode==='appeal-confirm'&&<><label htmlFor="appeal-statement">Why should Guild Master reconsider the restriction?</label><textarea id="appeal-statement" minLength={20} maxLength={2000} value={statement} onChange={event=>setStatement(event.target.value)} required/></>}
      {error && <small role="alert">{error}</small>}{notice && <small role="status">{notice}</small>}
      <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Please wait...' : ({ login: 'Log in', signup: 'Create account', verify: 'Verify email', recover: 'Send recovery code', reset: 'Reset password',appeal:'Send appeal code','appeal-confirm':'Submit appeal' }[mode])} <ArrowRight size={17}/></button>
    </form>
    {mode === 'login' && <button className="auth-link" onClick={() => switchMode('recover')}>Forgot password?</button>}
    {mode === 'login' && <button className="auth-link" onClick={() => switchMode('appeal')}>Appeal an account restriction</button>}
    {mode === 'appeal-confirm' && <button className="auth-link" onClick={() => switchMode('appeal')}>Request a new appeal code</button>}
    {mode === 'signup' && accountConflict && <button className="auth-link" onClick={() => switchMode('verify')}>Continue email verification</button>}
    {mode === 'verify' && <button className="auth-link" disabled={busy||resendSeconds>0} onClick={async () => { setBusy(true);setError('');setNotice('');try { await api.resendVerification(email);setCode('');setResendAvailableAt(Date.now()+60000);setNotice('If this account is pending, a new code was sent.'); } catch (cause) { const err=cause as Error&{code?:string};if(err.code==='RESEND_COOLDOWN')setResendAvailableAt(Date.now()+60000);setError(err.code==='EMAIL_DELIVERY_FAILED'?'The email service could not send a code. Please try again.':err.message); }finally{setBusy(false);} }}>{resendSeconds>0?`Resend in ${resendSeconds}s`:'Resend verification code'}</button>}
    {(mode === 'recover' || mode === 'reset') && <button className="auth-link" onClick={() => switchMode('login')}>Back to login</button>}
  </section></main>;
}
