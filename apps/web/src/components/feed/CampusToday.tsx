import {useEffect,useState} from 'react';
import {Link} from '../../lib/router';
import {request} from '../../services/api';
import type {Recommendation} from '../../services/discoveryApi';
import type {Post} from '../../services/postApi';
import type {TechItem} from '../../services/techHubApi';
import FlairBadge from '../profile/FlairBadge';
import './campusToday.css';

type CampusData={announcement:string;communities:{slug:string;name:string;recentPosts:number}[]};
type Tournament={id:string;title:string;startsAt:string};
type GamingRank={id:string;visibleName:string;flair:string|null;points:number};
type AcademicRank={id:string;visibleName:string;flair:string|null;elite:boolean};
type Items<T>={items:T[]};
function upcomingDate(date:string){return new Date(date).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});}

export default function CampusToday({showTrending}:{showTrending:()=>void}){
  const [campus,setCampus]=useState<CampusData|null>(null);
  const [discussions,setDiscussions]=useState<Post[]>([]);
  const [tournaments,setTournaments]=useState<Tournament[]>([]);
  const [arcade,setArcade]=useState<GamingRank[]>([]);
  const [academic,setAcademic]=useState<AcademicRank[]>([]);
  const [events,setEvents]=useState<TechItem[]>([]);
  const [students,setStudents]=useState<Recommendation[]>([]);
  const [loaded,setLoaded]=useState(false);
  const [failed,setFailed]=useState(false);
  const [expanded,setExpanded]=useState(()=>!window.matchMedia('(max-width: 900px)').matches);

  useEffect(()=>{
    const controller=new AbortController();
    const options={signal:controller.signal};
    const recommendations=request<Items<Recommendation>>('/discovery/recommendations?mode=daily',options)
      .then(result=>setStudents(result.items.slice(0,3)))
      .catch((error:{code?:string})=>{if(error.code!=='DISCOVERY_OPT_IN_REQUIRED')throw error;});
    void Promise.allSettled([
      request<CampusData>('/campus/highlights',options).then(setCampus),
      request<Items<Post>>('/posts?sort=trending&limit=3',options).then(result=>setDiscussions(result.items)),
      request<Items<Tournament>>('/tournaments?upcoming=true&limit=3',options).then(result=>setTournaments(result.items)),
      request<Items<GamingRank>>('/leaderboards/gaming?limit=3',options).then(result=>setArcade(result.items)),
      request<Items<AcademicRank>>('/leaderboards/academic?limit=3',options).then(result=>setAcademic(result.items)),
      request<Items<TechItem>>('/tech-hub?sort=upcoming&limit=3',options).then(result=>setEvents(result.items)),
      recommendations
    ]).then(results=>{
      if(controller.signal.aborted)return;
      setFailed(results.some(result=>result.status==='rejected'));
      setLoaded(true);
    });
    return()=>controller.abort();
  },[]);

  const hasHighlights=Boolean(campus?.announcement||campus?.communities.length||discussions.length||tournaments.length||arcade.length||academic.length||events.length||students.length);
  return <aside className="campus-today" aria-label="Campus today">
    <details open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)} className="campus-today-panel">
      <summary>Campus today</summary>
      {!loaded&&<p role="status">Loading campus highlights...</p>}
      {failed&&<p role="status">Some campus highlights are temporarily unavailable.</p>}
      {loaded&&!failed&&!hasHighlights&&<p>No campus highlights yet.</p>}
      {campus?.announcement&&<section aria-label="Guild Master announcement"><h2>Guild Master announcement</h2><p className="campus-announcement">{campus.announcement}</p></section>}
      {discussions.length>0&&<section><h2>Trending discussions</h2><ul>{discussions.map(post=><li key={post.id}><span className="campus-preview">{post.body}</span><small>{post.commentCount} comments</small></li>)}</ul><button className="campus-text-button" onClick={showTrending}>View trending discussions</button></section>}
      {tournaments.length>0&&<section><h2>Upcoming tournaments</h2><ul>{tournaments.map(item=><li key={item.id}><a href={`/gaming?tournament=${encodeURIComponent(item.id)}`}>{item.title}</a><small>{upcomingDate(item.startsAt)}</small></li>)}</ul></section>}
      {events.length>0&&<section><h2>Technical events</h2><ul>{events.map(item=><li key={item.id}><Link to="/tech-club" className="campus-preview">{item.body}</Link>{item.eventAt&&<small>{upcomingDate(item.eventAt)}</small>}</li>)}</ul></section>}
      {arcade.length>0&&<section><h2>Arcade leaderboard</h2><ol>{arcade.map(item=><li key={item.id}><strong>{item.visibleName}</strong><small>{item.points} points</small></li>)}</ol><Link to="/gaming">Open Arcade</Link></section>}
      {academic.length>0&&<section><h2>Verified academic achievements</h2><ul>{academic.map(item=><li key={item.id}><Link to={`/profile/${item.id}`}>{item.visibleName}</Link>{item.elite&&<FlairBadge flair="Campus Elite"/>}</li>)}</ul><Link to="/leaderboards">Academic rankings</Link></section>}
      {!!campus?.communities.length&&<section><h2>Active communities</h2><ul>{campus.communities.map(item=><li key={item.slug}><Link to={`/communities/${encodeURIComponent(item.slug)}`}>{item.name}</Link><small>{item.recentPosts} posts this week</small></li>)}</ul></section>}
      {students.length>0&&<section><h2>Students you might know</h2><ul>{students.map(item=><li key={item.id}><Link to={`/profile/${item.id}`}>{item.visibleName}</Link><small>{item.explanation}</small></li>)}</ul><Link to="/discovery">Discover students</Link></section>}
    </details>
  </aside>;
}
