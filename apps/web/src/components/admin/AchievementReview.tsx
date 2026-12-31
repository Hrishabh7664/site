import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { request } from '../../services/api';

type Badge = {code:string;label:string;manual:boolean;active:boolean;expiresAt:string|null};
export default function AchievementReview({id,name,onClose}:{id:string;name:string;onClose:()=>void}){
  const [badges,setBadges]=useState<Badge[]>([]);
  const [selected,setSelected]=useState<Badge|null>(null);
  const [reason,setReason]=useState('');
  const [expiry,setExpiry]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const load=useCallback(async()=>{
    const result=await request<{items:Badge[]}>(`/admin/users/${id}/achievements`);
    setBadges(result.items);
  },[id]);
  useEffect(()=>{void load().catch(cause=>setError((cause as Error).message));},[load]);
  async function submit(event:FormEvent){
    event.preventDefault();
    if(!selected)return;
    setBusy(true);setError('');setNotice('');
    const action=selected.active?'revoke':'grant';
    try{
      await request(`/admin/users/${id}/achievements/${selected.code}`,{method:'PUT',body:JSON.stringify({
        action,reason,...(expiry&&action==='grant'?{expiresAt:new Date(expiry).toISOString()}:{}),
      })});
      await load();
      setNotice(action==='grant'?'Achievement granted.':'Achievement revoked.');
      setSelected(null);setReason('');setExpiry('');
    }catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  return <div className="admin-overlay"><section className="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="achievement-review-title">
    <button type="button" className="admin-dialog-close" aria-label="Close achievements" onClick={onClose}><X size={19}/></button>
    <h2 id="achievement-review-title">Achievements for {name}</h2>
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {selected?<form onSubmit={submit}>
      <h3>{selected.active?'Revoke':'Grant'} {selected.label}</h3>
      {!selected.active&&<label>Expiration<input type="datetime-local" value={expiry} onChange={event=>setExpiry(event.target.value)}/></label>}
      <label>Documented reason<textarea required minLength={10} maxLength={1000} value={reason} onChange={event=>setReason(event.target.value)}/></label>
      <div className="admin-dialog-actions"><button type="button" onClick={()=>{setSelected(null);setReason('');setExpiry('');}}>Back</button>
        <button className="admin-primary" type="submit" disabled={busy}>{selected.active?'Revoke achievement':'Grant achievement'}</button></div>
    </form>:<ul className="admin-achievements">
      {badges.map(badge=><li key={badge.code}><strong>{badge.label}</strong>
        <span>{badge.active?'Active':'Inactive'}{badge.expiresAt?' · '+new Date(badge.expiresAt).toLocaleString():''}</span>
        {badge.manual&&<button type="button" onClick={()=>setSelected(badge)}>{badge.active?'Revoke':'Grant'} {badge.label}</button>}
      </li>)}
    </ul>}
  </section></div>;
}
