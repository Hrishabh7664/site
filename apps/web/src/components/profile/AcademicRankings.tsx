import { useEffect, useState } from 'react';
import { request } from '../../services/api';
import {GamingRankings} from '../gaming/GamingRankingsPanel';
import FlairBadge from './FlairBadge';
import './academicRankings.css';

type Entry = {id:string;visibleName:string;flair:string|null;branch:string;academicYear:number|null;semester:number;sgpa:number;elite:boolean;position:number};
export default function AcademicRankings(){
  const [section,setSection]=useState<'gaming'|'academic'>('gaming');
  return <section className="page-wrap academic-rankings">
    <header><h1>Leaderboards</h1></header>
    <div className="ranking-tabs ranking-primary" role="group" aria-label="Leaderboard category">
      <button type="button" aria-pressed={section==='gaming'} onClick={()=>setSection('gaming')}>Gaming</button>
      <button type="button" aria-pressed={section==='academic'} onClick={()=>setSection('academic')}>Academic</button>
    </div>
    {section==='gaming'?<GamingRankings/>:<AcademicResults/>}
  </section>;
}

const academicScopes=[['campus','Campus-wide'],['branch','Branch']] as const;
const branches=['IT','CE','EXTC','MECH','CIVIL','ELECTRICAL','AIDS','ECS'];

function AcademicResults(){
  const [scope,setScope]=useState<'campus'|'branch'>('campus');
  const [branch,setBranch]=useState(branches[0]);
  const selectedBranch=scope==='branch'?branch:null;
  const [entries,setEntries]=useState<Entry[]|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    const query=selectedBranch?'?'+new URLSearchParams({branch:selectedBranch}):'';
    setEntries(null);setError('');
    void request<{items:Entry[]}>('/leaderboards/academic'+query,{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setEntries(result.items);})
      .catch(cause=>{if(!controller.signal.aborted)setError((cause as Error).message);});
    return ()=>controller.abort();
  },[selectedBranch]);
  return <div className="ranking-content">
    <h2>Academic Top 50</h2>
    <div className="ranking-tabs" role="group" aria-label="Academic scope">{academicScopes.map(([id,label])=><button type="button" key={id} aria-pressed={id===scope} onClick={()=>setScope(id)}>{label}</button>)}</div>
    {scope==='branch'&&<div className="ranking-tabs" role="group" aria-label="Branch">{branches.map(value=><button type="button" key={value} aria-pressed={branch===value} onClick={()=>setBranch(value)}>{value}</button>)}</div>}
    {error?<p role="alert">{error}</p>:!entries?<p role="status">Loading academic rankings…</p>
      :entries.length===0?<p>No verified academic records with consent match these filters.</p>
      :<div className="academic-table"><table>
        <thead><tr><th scope="col">Rank</th><th scope="col">Student</th><th scope="col">Branch</th>
          <th scope="col">Year</th><th scope="col">Semester</th><th scope="col">SGPA</th></tr></thead>
        <tbody>{entries.map(row=><tr key={row.id}><td>{row.position}</td>
          <th scope="row">{row.visibleName} <FlairBadge flair={row.flair}/> {row.elite&&row.flair!=='Campus Elite'&&<FlairBadge flair="Campus Elite"/>}</th>
          <td>{row.branch.toUpperCase()}</td><td>{row.academicYear??'—'}</td><td>{row.semester}</td><td>{row.sgpa.toFixed(2)}</td></tr>)}</tbody>
      </table></div>}
  </div>;
}
