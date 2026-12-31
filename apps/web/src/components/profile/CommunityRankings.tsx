import { useEffect, useState } from 'react';
import { request } from '../../services/api';
import FlairBadge from './FlairBadge';

type Reputation = {id:string;visibleName:string;branch:string|null;flair:string|null;position:number;points:number;
  upvotes:number;helpfulAnswers:number;discussions:number;technicalContributions:number;achievementPoints:number};
export default function CommunityRankings(){
  const [branch,setBranch]=useState('');
  const [entries,setEntries]=useState<Reputation[]|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setEntries(null);setError('');
    const params=new URLSearchParams();
    if(branch.trim()) params.set('branch',branch.trim());
    void request<{items:Reputation[]}>('/leaderboards/community?'+params.toString(),{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setEntries(result.items);})
      .catch(cause=>{if(!controller.signal.aborted)setError((cause as Error).message);});
    return ()=>controller.abort();
  },[branch]);
  return <section aria-label="Community reputation">
    <h2>Community reputation</h2>
    <div className="academic-filters"><label>Branch<input value={branch} placeholder="All branches" maxLength={40}
      onChange={event=>setBranch(event.target.value)}/></label></div>
    {error?<p role="alert">{error}</p>:!entries?<p role="status">Loading community rankings…</p>
      :!entries.length?<p>No eligible contributions match this filter.</p>:<div className="academic-table"><table>
        <thead><tr><th scope="col">Rank</th><th scope="col">Student</th><th scope="col">Branch</th><th scope="col">Reputation</th>
          <th scope="col">Upvotes</th><th scope="col">Helpful answers</th><th scope="col">Discussions</th>
          <th scope="col">Technical contributions</th><th scope="col">Achievement points</th></tr></thead>
        <tbody>{entries.map(row=><tr key={row.id}><td>{row.position}</td><th scope="row">{row.visibleName} <FlairBadge flair={row.flair}/></th>
          <td>{row.branch?.toUpperCase()??'—'}</td><td>{row.points}</td><td>{row.upvotes}</td><td>{row.helpfulAnswers}</td>
          <td>{row.discussions}</td><td>{row.technicalContributions}</td><td>{row.achievementPoints}</td></tr>)}</tbody>
      </table></div>}
  </section>;
}
