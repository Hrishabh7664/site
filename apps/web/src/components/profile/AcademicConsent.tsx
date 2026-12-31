import { useEffect, useState } from 'react';
import { request } from '../../services/api';

type AcademicRecord = { semester:number;sgpa:number;status:'pending'|'verified'|'rejected';rankingConsent:boolean };

export default function AcademicConsent({currentSgpa,currentSemester}:{currentSgpa:number|null;currentSemester:number|null}){
  const [records,setRecords]=useState<AcademicRecord[]|null>(null);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState<number|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    void request<{items:AcademicRecord[]}>('/academic/me',{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted){setRecords(result.items);setError('');}})
      .catch(cause=>{if(!controller.signal.aborted)setError((cause as Error).message);});
    return ()=>controller.abort();
  },[currentSgpa,currentSemester]);
  async function consent(record:AcademicRecord,value:boolean){
    setSaving(record.semester);setError('');
    try{
      await request(`/academic/me/${record.semester}/consent`,{method:'PATCH',body:JSON.stringify({consent:value})});
      setRecords(current=>current?.map(row=>row.semester===record.semester?{...row,rankingConsent:value}:row)??null);
    }catch(cause){setError((cause as Error).message);}
    finally{setSaving(null);}
  }
  return <section className="profile-card academic-consent" aria-label="Academic ranking consent">
    <h2>Academic ranking consent</h2>
    {error&&<p role="alert">{error}</p>}
    <p>Verified records appear in rankings only when you opt in and your profile is visible to the college.</p>
    {records?.length===0&&<p>Add your SGPA under Edit profile to request review.</p>}
    {records?.map(record=><label key={record.semester} className="profile-check">
      <input type="checkbox" checked={record.rankingConsent} disabled={saving!==null}
        onChange={event=>void consent(record,event.target.checked)}/>
      Share semester {record.semester} SGPA ({record.sgpa.toFixed(2)} · {record.status})
    </label>)}
  </section>;
}
