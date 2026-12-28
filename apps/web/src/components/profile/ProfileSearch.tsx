import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Link } from '../../lib/router';
import { profileApi, type SearchProfile } from '../../services/profileApi';
import FlairBadge from './FlairBadge';

export default function ProfileSearch() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<SearchProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
    {q.trim().length >= 2 && <div className="profile-search-results" role="status">{busy ? <span>Searching…</span> : error ? <span>{error}</span> : items.length ? items.map(item => <Link key={item.id} to={`/profile/${item.id}`} onClick={() => setQ('')}><span>{item.visibleName ?? 'Student'} <FlairBadge flair={item.flair}/></span><small>{item.flair==='Campus Head'?'College account':`${item.branch?.toUpperCase()??''} · ${item.admissionYear??''}`}</small></Link>) : <span>No students found</span>}</div>}
  </div>;
}
