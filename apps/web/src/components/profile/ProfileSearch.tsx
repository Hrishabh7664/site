import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Link, useNavigate } from '../../lib/router';
import { profileApi, type SearchProfile } from '../../services/profileApi';
import FlairBadge from './FlairBadge';
import {friendApi} from '../../services/friendApi';
import {messageApi} from '../../services/messageApi';
import './profileSearchActions.css';

export default function ProfileSearch() {
  const navigate=useNavigate();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<SearchProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice,setNotice]=useState('');
  const [pending,setPending]=useState<string|null>(null);
  async function act(id:string,action:'friend'|'message'){
    setPending(id);setNotice('');
    try{
      if(action==='friend'){await friendApi.send(id);setNotice('Friend request sent.');}
      else{const thread=await messageApi.direct(id);setQ('');navigate('/personal/'+thread.id);}
    }catch(cause){setNotice((cause as Error).message);}
    finally{setPending(null);}
  }
  useEffect(() => {
    if (q.trim().length < 2) { setItems([]); setBusy(false); setError(''); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setBusy(true); setError('');
      try { setItems((await profileApi.search(q.trim(), controller.signal)).items); }
      catch (cause) { if (!controller.signal.aborted) setError((cause as Error).message); }
      finally { if (!controller.signal.aborted) setBusy(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [q]);
  return <div className="profile-search"><Search size={17}/><input aria-label="Search students" placeholder="Search students" value={q} onChange={event => setQ(event.target.value)}/>
    {q.trim().length >= 2 && <div className="profile-search-results">{busy ? <span role="status">Searching...</span> : error ? <span role="alert">{error}</span> : items.length ? items.map(item => <div className="student-search-result" key={item.id}>
      <Link to={`/profile/${item.id}`} onClick={() => setQ('')}><span>{item.visibleName ?? 'Student'} <FlairBadge flair={item.flair}/></span><small>{item.flair==='Campus Head'?'College account':`${item.branch?.toUpperCase()??''} · ${item.admissionYear??''}`}</small></Link>
      <div className="student-search-actions"><button type="button" disabled={pending!==null} onClick={()=>void act(item.id,'friend')}>Add Friend</button><button type="button" disabled={pending!==null} onClick={()=>void act(item.id,'message')}>Message</button></div>
    </div>) : <span>No students found</span>}{notice&&<p role="status">{notice}</p>}</div>}
  </div>;
}
