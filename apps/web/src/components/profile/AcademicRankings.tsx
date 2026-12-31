import { useEffect, useState } from 'react';
import { api, request } from '../../services/api';
import type {Game} from '../../services/types';
import GamingRankingsPanel from '../gaming/GamingRankingsPanel';
import FlairBadge from './FlairBadge';
import CommunityRankings from './CommunityRankings';
import './academicRankings.css';

type Entry = {id:string;visibleName:string;flair:string|null;branch:string;academicYear:number|null;semester:number;sgpa:number;elite:boolean;position:number};
export default function AcademicRankings(){
  const [branch,setBranch]=useState('');
  const [year,setYear]=useState('');
  const [term,setTerm]=useState('');
  const [entries,setEntries]=useState<Entry[]|null>(null);
  const [error,setError]=useState('');
  const [games,setGames]=useState<Game[]|null>(null);
  const [community,setCommunity]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    const filters=new URLSearchParams();
    if(branch.trim()) filters.set('branch',branch.trim());
    if(year) filters.set('year',year);
    if(term) filters.set('semester',term);
    setEntries(null);setError('');
    void request<{items:Entry[]}>('/leaderboards/academic?'+filters.toString(),{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setEntries(result.items);})
      .catch(cause=>{if(!controller.signal.aborted)setError((cause as Error).message);});
    return ()=>controller.abort();
  },[branch,year,term]);
  return <section className="page-wrap academic-rankings">
    <header><h1>Leaderboards</h1><button type="button" aria-pressed={community} onClick={()=>setCommunity(value=>!value)}>{community?'Academic rankings':'Community rankings'}</button><button type="button" onClick={()=>
      void api.games().then(setGames).catch(cause=>setError((cause as Error).message))}>Arcade rankings</button></header>
    {community?<CommunityRankings/>:<>
    <h2>Academic Top 50</h2>
    <div className="academic-filters">
      <label>Branch<input value={branch} placeholder="All branches" maxLength={40} onChange={event=>setBranch(event.target.value)}/></label>
      <label>Academic year<select value={year} onChange={event=>setYear(event.target.value)}>
        <option value="">All years</option>{Array.from({length:8},(_,i)=><option key={i+1} value={i+1}>Year {i+1}</option>)}
      </select></label>
      <label>Semester<select value={term} onChange={event=>setTerm(event.target.value)}>
        <option value="">Latest verified semester</option>{Array.from({length:16},(_,i)=><option key={i+1} value={i+1}>Semester {i+1}</option>)}
      </select></label>
    </div>
    {error?<p role="alert">{error}</p>:!entries?<p role="status">Loading academic rankings…</p>
      :entries.length===0?<p>No verified academic records with consent match these filters.</p>
      :<div className="academic-table"><table>
        <thead><tr><th scope="col">Rank</th><th scope="col">Student</th><th scope="col">Branch</th>
          <th scope="col">Year</th><th scope="col">Semester</th><th scope="col">SGPA</th></tr></thead>
        <tbody>{entries.map(row=><tr key={row.id}><td>{row.position}</td>
          <th scope="row">{row.visibleName} <FlairBadge flair={row.flair}/> {row.elite&&row.flair!=='Campus Elite'&&<FlairBadge flair="Campus Elite"/>}</th>
          <td>{row.branch.toUpperCase()}</td><td>{row.academicYear??'—'}</td><td>{row.semester}</td><td>{row.sgpa.toFixed(2)}</td></tr>)}</tbody>
      </table></div>}</>}
    {games&&<GamingRankingsPanel games={games} onClose={()=>setGames(null)}/>}
  </section>;
}
