import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {AlertTriangle,BarChart3,BookOpen,Flag,Gamepad2,LogOut,Menu,Settings,Shield,ShieldAlert,Trophy,Users,X} from 'lucide-react';
import {api,request,tokenKey} from '../../services/api';
import './admin.css';
import AchievementReview from './AchievementReview';

type Row=Record<string,unknown>;
type Page='overview'|'reports'|'appeals'|'users'|'games'|'rooms'|'matches'|'communities'|'tournaments'|'academic'|'settings'|'audit';
type Field={key:string;label:string;type?:'text'|'number'|'datetime-local'|'select'|'textarea';options?:string[];optional?:boolean};
type Action={title:string;path:string;method:'POST'|'PATCH'|'PUT'|'DELETE';body:Row;fields?:Field[];confirm?:string;description?:string};
const adminEmail='guild3935@gmail.com';
const pages: {key:Page;label:string;icon:typeof Shield}[]=[
  {key:'overview',label:'Overview',icon:BarChart3},{key:'reports',label:'Reports',icon:Flag},{key:'appeals',label:'Appeals',icon:ShieldAlert},
  {key:'users',label:'Students',icon:Users},{key:'games',label:'Games',icon:Gamepad2},
  {key:'rooms',label:'Rooms',icon:Shield},{key:'matches',label:'Matches & rankings',icon:Trophy},
  {key:'communities',label:'Communities',icon:BookOpen},{key:'tournaments',label:'Tournaments',icon:Trophy},
  {key:'academic',label:'Academic records',icon:BookOpen},{key:'settings',label:'Platform settings',icon:Settings},{key:'audit',label:'Audit log',icon:ShieldAlert}
];
const str=(row:Row,key:string)=>String(row[key]??'');
const date=(input:unknown)=>input?new Date(String(input)).toLocaleString():'-';
const reason:Field={key:'reason',label:'Documented reason'};
const uuidField=(key:string,label:string):Field=>({key,label,optional:['description','rules','notes'].includes(key)});

export default function AdminApp(){
  const [authorized,setAuthorized]=useState<boolean|null>(null);
  const [loginStep,setLoginStep]=useState<'credentials'|'bootstrap'|'code'|'reset'>('credentials');
  const [password,setPassword]=useState(''),[code,setCode]=useState('');
  const [page,setPage]=useState<Page>('overview'),[menu,setMenu]=useState(false);
  const [records,setRecords]=useState<Row[]>([]),[overview,setOverview]=useState<Row>({});
  const [recordsPage,setRecordsPage]=useState<Page|null>(null);
  const [query,setQuery]=useState(''),[userStatus,setUserStatus]=useState('all'),[userRole,setUserRole]=useState('all');
  const [deleteType,setDeleteType]=useState('post'),[deleteId,setDeleteId]=useState('');
  const [userOffset,setUserOffset]=useState(0),[moreUsers,setMoreUsers]=useState(false);
  const [academicStatus,setAcademicStatus]=useState('pending'),[academicOffset,setAcademicOffset]=useState(0),[moreAcademic,setMoreAcademic]=useState(false);
  const [reportStatus,setReportStatus]=useState('pending'),[reportSource,setReportSource]=useState('all');
  const [appealStatus,setAppealStatus]=useState('pending'),[appealOffset,setAppealOffset]=useState(0),[moreAppeals,setMoreAppeals]=useState(false);
  const [action,setAction]=useState<Action|null>(null),[form,setForm]=useState<Row>({});
  const [achievementStudent,setAchievementStudent]=useState<{id:string;name:string}|null>(null);
  const [history,setHistory]=useState<{name:string;warnings:Row[];actions:Row[]}|null>(null);
  const [ranking,setRanking]=useState<Row[]|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const loadVersion=useRef(0);
  const load=useCallback(async()=>{
    const version=++loadVersion.current;
    setBusy(true);setError('');
    const paths:Record<Page,string>={
      overview:'/admin/overview',reports:`/admin/reports?status=${reportStatus}${reportSource==='all'?'':`&source=${reportSource}`}`,
      appeals:`/admin/appeals?status=${appealStatus}&offset=${appealOffset}`,
      users:`/admin/users?q=${encodeURIComponent(query)}&status=${userStatus}&role=${userRole}&offset=${userOffset}`,
      games:'/admin/games',rooms:'/admin/rooms',matches:'/admin/matches',
      communities:'/admin/communities',tournaments:'/admin/tournaments',academic:`/admin/academic?status=${academicStatus}&offset=${academicOffset}`,settings:'/admin/settings',audit:'/admin/audit'
    };
    try{
      if(page==='overview'){
        const result=await request<Row>(paths.overview);
        if(version===loadVersion.current)setOverview(result);
      }else{
        const result=await request<{items:Row[];hasMore?:boolean}>(paths[page]);
        if(version===loadVersion.current){
          setRecords(result.items);
          setRecordsPage(page);
          if(page==='users')setMoreUsers(Boolean(result.hasMore));
          if(page==='academic')setMoreAcademic(Boolean(result.hasMore));
          if(page==='appeals')setMoreAppeals(Boolean(result.hasMore));
        }
      }
    }catch(cause){
      if(version!==loadVersion.current)return;
      const failure=cause as Error&{status?:number};
      setRecords([]);setError(failure.message);
      if(failure.status===401||failure.status===403)setAuthorized(false);
    }finally{if(version===loadVersion.current)setBusy(false);}
  },[page,query,userStatus,userRole,userOffset,reportStatus,reportSource,academicStatus,academicOffset,appealStatus,appealOffset]);
  useEffect(()=>{void request('/admin/me').then(()=>setAuthorized(true)).catch(()=>setAuthorized(false));},[]);
  useEffect(()=>{if(authorized)void load();},[authorized,load]);
  async function login(event:FormEvent){
    event.preventDefault();setBusy(true);setError('');setNotice('');
    try{
      if(loginStep==='credentials'){
        await request('/admin/auth/login',{method:'POST',body:JSON.stringify({email:adminEmail,password})});
        setPassword('');setLoginStep('code');setNotice('A sign-in code was sent to the Guild Master mailbox.');
      }else if(loginStep==='bootstrap'){
        await request('/admin/auth/verify-email',{method:'POST',body:JSON.stringify({email:adminEmail,code})});
        setCode('');setLoginStep('credentials');setNotice('Email verified. Sign in to receive a new code.');
      }else if(loginStep==='reset'){
        await request('/admin/auth/password-reset/complete',{method:'POST',body:JSON.stringify({email:adminEmail,code,password})});
        setCode('');setPassword('');setLoginStep('credentials');setNotice('Password saved. Sign in with your new password.');
      }else{
        const result=await request<{token:string}>('/admin/auth/confirm',{method:'POST',body:JSON.stringify({email:adminEmail,code})});
        localStorage.setItem(tokenKey,result.token);setCode('');setAuthorized(true);window.history.replaceState(null,'','/admin');
      }
    }catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  }
  async function resend(event:FormEvent){
    event.preventDefault();setBusy(true);setError('');setNotice('');
    try{
      await request('/admin/auth/verify-email/resend',{method:'POST',body:JSON.stringify({email:adminEmail,password})});
      setPassword('');setNotice('A fresh setup code was sent to the Guild Master mailbox.');
    }catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  }
  async function requestReset(){
    setBusy(true);setError('');setNotice('');
    try{
      await request('/admin/auth/password-reset/request',{method:'POST',body:JSON.stringify({email:adminEmail})});
      setLoginStep('reset');setNotice('A password setup code was sent to the Guild Master mailbox.');
    }catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  }
  function open(next:Action){setAction(next);setForm({...next.body});setError('');}
  function change(key:string,input:string,type?:Field['type']){
    setForm(previous=>({...previous,[key]:type==='number'?Number(input):key==='value'&&typeof previous.value==='boolean'?input==='true':key==='pinned'?input==='true':input}));
  }
  async function submit(event:FormEvent){
    event.preventDefault();if(!action)return;
    const payload:Row={...form};
    let actionPath=action.path;
    if(actionPath==='/admin/technical-credit'){
      actionPath='/admin/posts/'+encodeURIComponent(String(payload.postId))+'/technical-credit';
      delete payload.postId;payload.approved=payload.approved==='true';
    }
    if(typeof payload.reason!=='string'||payload.reason.trim().length<(action.method==='DELETE'?1:10)){
      setError(action.method==='DELETE'?'Select a deletion reason.':'Enter a reason of at least 10 characters.');return;
    }
    if(action.confirm&&payload.confirm!==action.confirm){setError(`Type ${action.confirm} to confirm.`);return;}
    if(action.path==='/admin/tournaments'){
      const start=new Date(String(payload.startsAt));
      if(Number.isNaN(start.getTime())){setError('Enter a valid start time.');return;}
      payload.startsAt=start.toISOString();
      if(payload.registrationDeadline){
        const cutoff=new Date(String(payload.registrationDeadline));
        if(Number.isNaN(cutoff.getTime())){setError('Enter a valid registration deadline.');return;}
        payload.registrationDeadline=cutoff.toISOString();
      }else delete payload.registrationDeadline;
      if(payload.scope!=='branch')delete payload.branch;
      payload.rules={maxEntrants:Number(payload.maxEntrants),format:payload.format,notes:payload.notes};
      delete payload.maxEntrants;delete payload.format;delete payload.notes;
    }
    if(action.path==='/admin/tech-club/publications'){
      const eventAt=payload.format==='event'?new Date(String(payload.eventAt)):null;
      if(eventAt&&Number.isNaN(eventAt.getTime())){setError('Enter a valid event date.');return;}
      payload.item={body:payload.body,category:payload.category,format:payload.format,eventAt:eventAt?.toISOString()??null};
      delete payload.body;delete payload.category;delete payload.format;delete payload.eventAt;
    }
    if(action.path.startsWith('/admin/academic/')&&payload.recordReference==='')delete payload.recordReference;
    setBusy(true);setError('');
    try{
      const result=await request<Row>(actionPath,{method:action.method,body:JSON.stringify(payload)});
      setNotice(action.path.endsWith('/reveal-author')?`Authorized author: ${str(result,'visibleName')} (${str(result,'id')}). Disclosure was audited.`:'Saved and recorded in the audit log.');
      setAction(null);await load();
    }catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  }
  function command(title:string,path:string,method:Action['method'],body:Row,fields:Field[]=[],confirm?:string){
    open({title,path,method,body,fields:[...fields,reason,...(confirm?[{key:'confirm',label:`Type ${confirm} to confirm`}]:[])],confirm});
  }
  function confirmDeletion(type:string,id:string,name?:string){
    const description=type==='user'
      ? 'The account and its personal data will be erased. A banned account remains blocked from registration.'
      : type==='post'?'The post, its attachments, and its discussion will be erased.'
      : type==='comment'?'The comment will be erased. Replies remain in the discussion.'
      : type==='community'?`${name} and its posts, comments, attachments and memberships will be permanently deleted.`
      :'The file will be erased. Any message caption will remain.';
    open({title:`Permanently delete ${type==='user'?'account':type}`,description,
      path:type==='user'?`/admin/users/${id}`:type==='community'?`/admin/communities/${id}`:`/admin/content/${type}/${id}`,method:'DELETE',
      body:{reason:'',confirm:''},confirm:'DELETE',fields:[
        {key:'reason',label:'Deletion reason',type:'select',options:['','privacy_request','policy_violation','duplicate','erroneous_upload','other_moderation']},
        {key:'confirm',label:'Type DELETE to confirm'}
      ]});
  }
  async function signOut(){try{await api.logout();}catch{}localStorage.removeItem(tokenKey);setAuthorized(false);window.history.replaceState(null,'','/admin/login');}
  async function showHistory(row:Row){try{const data=await request<{warnings:Row[];actions:Row[]}>(`/admin/users/${row.id}/history`);setHistory({name:str(row,'visibleName'),...data});}catch(cause){setError((cause as Error).message);}}
  async function showRanking(){try{const data=await request<{items:Row[]}>('/admin/leaderboards');setRanking(data.items);}catch(cause){setError((cause as Error).message);}}
  const table=(headers:string[],cells:(row:Row)=>ReactNode)=>(
    busy||recordsPage!==page||!records.length?null:<div className="admin-table-wrap"><table><thead><tr>{headers.map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{records.map((row,index)=><tr key={str(row,'id')||str(row,'key')||index}>{cells(row)}</tr>)}</tbody></table></div>
  );
  if(authorized===null)return <main className="admin-wait" role="status">Checking administrator session...</main>;
  if(!authorized)return <main className="admin-login"><section className="admin-login-card">
    <div className="admin-mark"><Shield size={24}/> Guild Master</div>
    <h1>{loginStep==='bootstrap'?'Verify the administrator mailbox':loginStep==='reset'?'Set your password':loginStep==='code'?'Confirm sign-in':'Administrator sign-in'}</h1>
    <p>Restricted to the verified Guild Master account. A new email code is required for each sign-in.</p>
    <form onSubmit={login}>
      <label>Email<input value={adminEmail} disabled/></label>
      {(loginStep==='credentials'||loginStep==='reset')&&<label>{loginStep==='reset'?'New password (16 characters minimum)':'Password'}<input type="password" minLength={loginStep==='reset'?16:undefined} autoComplete={loginStep==='reset'?'new-password':'current-password'} value={password} onChange={event=>setPassword(event.target.value)} required/></label>}
      {loginStep!=='credentials'&&<label>Six-digit email code<input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" value={code} onChange={event=>setCode(event.target.value)} required/></label>}
      {error&&<div className="admin-error" role="alert">{error}</div>}{notice&&<p role="status">{notice}</p>}
      <button className="admin-primary" disabled={busy}>{busy?'Working...':loginStep==='credentials'?'Send sign-in code':loginStep==='bootstrap'?'Verify email':loginStep==='reset'?'Save password':'Open dashboard'}</button>
    </form>
    {loginStep==='bootstrap'&&<form onSubmit={resend}><label>Bootstrap password for a new code<input type="password" value={password} onChange={event=>setPassword(event.target.value)} required/></label><button type="submit" disabled={busy}>Resend setup code</button></form>}
    <div className="admin-login-links">{loginStep==='credentials'?<><button onClick={()=>setLoginStep('bootstrap')}>First-time email verification</button><button onClick={()=>void requestReset()}>Set or reset password</button></>:<button onClick={()=>setLoginStep('credentials')}>Back to sign-in</button>}</div>
  </section></main>;
  return <div className="admin-layout">
    <aside className={`admin-side ${menu?'open':''}`}><div className="admin-brand"><Shield size={24}/><span>Guild Master</span><button className="admin-side-close" onClick={()=>setMenu(false)} aria-label="Close menu"><X size={18}/></button></div><p className="admin-caption">PLATFORM CONTROL</p><nav>{pages.map(({key,label,icon:Icon})=><button key={key} className={page===key?'active':''} onClick={()=>{setPage(key);setMenu(false);}}><Icon size={18}/>{label}</button>)}</nav><button className="admin-signout" onClick={signOut}><LogOut size={17}/> Sign out</button></aside>
    <div className="admin-main"><header className="admin-top"><button className="admin-menu" onClick={()=>setMenu(true)} aria-label="Open menu"><Menu/></button><div><span>Administration</span><h1>{pages.find(item=>item.key===page)?.label}</h1></div><strong>Guild Master <Shield size={14}/></strong></header>
    <main className="admin-content">{notice&&<div className="admin-notice" role="status">{notice}<button onClick={()=>setNotice('')}>Close</button></div>}{error&&!action&&<div className="admin-error" role="alert">{error} <button onClick={()=>void load()}>Retry</button></div>}{busy&&<div className="admin-loading" role="status">Loading...</div>}
    {page==='overview'&&<><div className="admin-cards">{[['Registered students','students'],['Verified students','verified'],['Online students','totalOnline'],['Active rooms','activeRooms'],['Active matches','activeMatches'],['Posts','posts'],['Confessions','confessions'],['Pending reports','pendingReports'],['Suspended','suspended'],['Banned','banned']].map(([label,key])=><article key={key} className="admin-card"><small>{label}</small><strong>{str(overview,key)||'0'}</strong></article>)}</div><div className="admin-panels"><section className="admin-panel"><h2>Service health</h2>{Object.entries((overview.health??{}) as Row).map(([name,ok])=><p key={name}><span>{name}</span><b className={ok?'good':'bad'}>{ok===null?'Not configured':ok?'Healthy':'Unavailable'}</b></p>)}</section><section className="admin-panel"><h2>Community activity (7 days)</h2>{((overview.communityActivity??[]) as Row[]).map(row=><p key={str(row,'id')}><span>{str(row,'name')}</span><b>{str(row,'posts')} posts</b></p>)}</section></div></>}
    {page==='reports'&&<><form className="admin-toolbar" onSubmit={event=>{event.preventDefault();confirmDeletion(deleteType,deleteId.trim());}}>
  <select aria-label="Content type to delete" value={deleteType} onChange={event=>setDeleteType(event.target.value)}><option value="post">Post</option><option value="comment">Comment</option><option value="attachment">Attachment</option></select>
  <input aria-label="Content ID" placeholder="Content UUID" value={deleteId} onChange={event=>setDeleteId(event.target.value)} required pattern="[0-9a-fA-F\-]{36}"/>
  <button className="danger">Review permanent deletion</button>
</form><div className="admin-toolbar"><button onClick={()=>command('Review technical contribution','/admin/technical-credit','PUT',{postId:'',approved:'true',reason:''},[uuidField('postId','Tech Club post ID'),{key:'approved',label:'Award reputation credit',type:'select',options:['true','false']}])}>Technical contribution</button><select aria-label="Report source" value={reportSource} onChange={event=>setReportSource(event.target.value)}>{['all','post','comment','message','user','community','game'].map(item=><option key={item} value={item}>{item==='all'?'All sources':item}</option>)}</select><select aria-label="Report status" value={reportStatus} onChange={event=>setReportStatus(event.target.value)}>{['pending','resolved','dismissed','all'].map(item=><option key={item}>{item}</option>)}</select><button onClick={()=>void load()}>Refresh</button></div>{table(['Source','Report','Target','Submitted','Actions'],row=><><td>{str(row,'source')}</td><td><b>{str(row,'reason')}</b><small>{str(row,'excerpt')}</small></td><td>{str(row,'targetId')}</td><td>{date(row.createdAt)}</td><td className="admin-actions">{!row.status&&<><button onClick={()=>command('Dismiss report',`/admin/reports/${row.source}/${row.id}/decision`,'POST',{decision:'dismiss',reason:''})}>Dismiss</button>{['post','comment','message','community'].includes(str(row,'source'))&&<button className="danger" onClick={()=>command('Remove reported content',`/admin/reports/${row.source}/${row.id}/decision`,'POST',{decision:'remove',reason:'',confirm:''},[],'REMOVE')}>Remove</button>}</>}{row.source==='post'&&<button onClick={()=>command('Reveal anonymous author',`/admin/posts/${row.targetId}/reveal-author`,'POST',{reason:''})}>Reveal author</button>}{row.source==="post"&&<button className="danger" onClick={()=>confirmDeletion("post",str(row,"targetId"))}>Delete permanently</button>}</td></>)}</>}
    {page==='users'&&<><div className="admin-toolbar"><input aria-label="Search students" placeholder="Name or email" value={query} maxLength={120} onChange={event=>{setUserOffset(0);setQuery(event.target.value);}}/><select aria-label="Student status" value={userStatus} onChange={event=>{setUserOffset(0);setUserStatus(event.target.value);}}>{['all','verified','unverified','suspended','banned'].map(item=><option key={item}>{item}</option>)}</select><select aria-label="Student role" value={userRole} onChange={event=>{setUserOffset(0);setUserRole(event.target.value);}}>{['all','student'].map(item=><option key={item}>{item}</option>)}</select><button onClick={()=>void load()}>Search</button></div>{table(['Student','Email','Role','Status','Actions'],row=><><td><b>{str(row,'visibleName')}</b><small>{str(row,'name')}</small><small>Account ID {str(row,'id')}</small>{row.flair==='Campus Head'&&<small>Campus Head</small>}</td><td>{str(row,'email')}</td><td>{str(row,'role')}</td><td>{row.bannedAt?'Banned':row.suspendedUntil&&new Date(String(row.suspendedUntil))>new Date()?'Suspended':row.verified?'Verified':'Unverified'}</td><td className="admin-actions"><button onClick={()=>command('Warn student',`/admin/users/${row.id}/action`,'POST',{action:'warn',reason:''})}>Warn</button><button onClick={()=>command('Suspend student',`/admin/users/${row.id}/action`,'POST',{action:'suspend',hours:24,reason:'',confirm:''},[{key:'hours',label:'Hours',type:'number'}],'SUSPEND')}>Suspend</button><button className="danger" onClick={()=>command('Ban student',`/admin/users/${row.id}/action`,'POST',{action:'ban',reason:'',confirm:''},[],'BAN')}>Ban</button><button onClick={()=>command('Restore student',`/admin/users/${row.id}/action`,'POST',{action:'restore',reason:''})}>Restore</button><button onClick={()=>command('Revoke sessions',`/admin/users/${row.id}/action`,'POST',{action:'revoke_sessions',reason:'',confirm:''},[],'REVOKE_SESSIONS')}>Revoke</button><button onClick={()=>command('Set flair',`/admin/users/${row.id}/action`,'POST',{action:'flair',flair:row.flair??'',reason:''},[{key:'flair',label:'Flair'}])}>Flair</button><button onClick={()=>setAchievementStudent({id:str(row,"id"),name:str(row,"visibleName")})}>Achievements</button><button onClick={()=>void showHistory(row)}>History</button><button className="danger" onClick={()=>confirmDeletion("user",str(row,"id"))}>Delete account</button></td></>)}</>}
    {page==='games'&&<div className="admin-grid">{records.map(row=><article className="admin-card" key={str(row,'id')}><h2>{str(row,'name')||str(row,'id')}</h2><p>{str(row,'status')}</p><p>Availability: {row.enabled?'Enabled':'Disabled'}</p><p>Competitive: {row.competitive_enabled?'Enabled':'Disabled'}</p><div className="admin-actions"><button onClick={()=>command(row.enabled?'Disable game':'Enable game',`/admin/games/${row.id}`,'PATCH',{enabled:!row.enabled,reason:''})}>{row.enabled?'Disable':'Enable'}</button><button onClick={()=>command('Set competitive mode',`/admin/games/${row.id}`,'PATCH',{competitiveEnabled:!row.competitive_enabled,reason:''})}>Toggle competitive</button></div></article>)}</div>}
    {page==='rooms'&&table(['Code','Game','Players','Status','Action'],row=><><td>{str(row,'code')}</td><td>{str(row,'gameId')}</td><td>{str(row,'players')}</td><td>{str(row,'status')}</td><td>{row.status==='waiting'&&<button onClick={()=>command('Close waiting room',`/admin/rooms/${row.code}/close`,'POST',{reason:'',confirm:''},[],'CLOSE')}>Close room</button>}</td></>)}
    {page==='matches'&&<><div className="admin-toolbar"><button onClick={()=>void showRanking()}>Review Slither leaderboard</button></div>{table(['Match','Game','Status','Reports','Rankings'],row=><><td>{str(row,'roomCode')}<small>{date(row.startedAt)}</small></td><td>{str(row,'gameId')}</td><td>{str(row,'status')}</td><td>{str(row,'reports')}</td><td><button onClick={()=>command(row.excluded?'Restore rankings':'Exclude suspicious match',`/admin/matches/${row.id}/exclusion`,'POST',{excluded:!row.excluded,reason:'',confirm:''},[],'UPDATE')}>{row.excluded?'Restore':'Exclude'}</button></td></>)}</>}
    {page==='communities'&&<><div className="admin-toolbar"><button className="admin-primary" onClick={()=>command('Create community','/admin/communities','POST',{slug:'',name:'',description:'',type:'custom',visibility:'public',rules:'',reason:''},[uuidField('slug','Slug'),uuidField('name','Name'),uuidField('description','Description'),{key:'type',label:'Type',type:'select',options:['custom','interest','technical']},{key:'visibility',label:'Visibility',type:'select',options:['public','private']},uuidField('rules','Rules')])}>Create community</button></div>{table(['Community','Type','Members','Status','Actions'],row=><><td><b>{str(row,'name')}</b><small>{str(row,'slug')}</small></td><td>{str(row,'type')}</td><td>{str(row,'members')}</td><td>{row.archivedAt?'Archived':'Active'}</td><td className="admin-actions"><button onClick={()=>command('Edit community',`/admin/communities/${row.id}`,'PATCH',{name:row.name,description:row.description??'',rules:row.rules??'',visibility:row.visibility,reason:''},[uuidField('name','Name'),uuidField('description','Description'),uuidField('rules','Rules'),{key:'visibility',label:'Visibility',type:'select',options:['public','private']}])}>Edit</button><button onClick={()=>command(row.archivedAt?'Restore community':'Archive community',`/admin/communities/${row.id}/archive`,'POST',{archived:!row.archivedAt,reason:'',confirm:''},[],'ARCHIVE')}>{row.archivedAt?'Restore':'Archive'}</button>{row.canPermanentlyDelete===true&&<button className="danger" onClick={()=>confirmDeletion('community',str(row,'id'),str(row,'name'))}>Delete permanently</button>}{row.slug === 'tech-hub' && <><button onClick={()=>command('Publish to Tech Club','/admin/tech-club/publications','POST',{body:'',category:'software',format:'announcement',eventAt:'',reason:''},[{key:'body',label:'Post',type:'textarea'},{key:'category',label:'Category',type:'select',options:['software','cloud_devops','cybersecurity','ai','robotics','game_development','open_source','hackathons']},{key:'format',label:'Format',type:'select',options:['announcement','event']},{key:'eventAt',label:'Event date',type:'datetime-local',optional:true}])}>Publish to Tech Club</button><button onClick={()=>command('Manage Tech Club membership',`/admin/communities/${row.id}/tech-membership`,'POST',{userId:'',decision:'grant',reason:''},[uuidField('userId','Account ID'),{key:'decision',label:'Membership',type:'select',options:['grant','revoke']}])}>Manage membership</button></>}{['branch','year','division'].includes(str(row,'type'))&&<button onClick={()=>command('Set academic eligibility',`/admin/communities/${row.id}/eligibility`,'POST',{userId:'',decision:'allow',reason:''},[uuidField('userId','Student user ID'),{key:'decision',label:'Decision',type:'select',options:['allow','deny']}])}>Eligibility</button>}<button onClick={()=>command('Pin announcement',`/admin/communities/${row.id}/pin`,'POST',{postId:'',pinned:true,reason:''},[uuidField('postId','Community post ID'),{key:'pinned',label:'Pin',type:'select',options:['true','false']}])}>Pin</button></td></>)}</>}
    {page==='tournaments'&&<><div className="admin-toolbar"><button className="admin-primary" onClick={()=>command('Schedule tournament','/admin/tournaments','POST',{title:'',gameId:'slither',startsAt:'',registrationDeadline:'',scope:'college',branch:'',teamSize:1,maxEntrants:16,format:'single_elimination',notes:'',reason:''},[uuidField('title','Title'),{key:'gameId',label:'Game',type:'select',options:['slither','paperio','chess','tankwars']},{key:'startsAt',label:'Start time',type:'datetime-local'},{key:'registrationDeadline',label:'Registration deadline',type:'datetime-local',optional:true},{key:'scope',label:'Audience',type:'select',options:['college','branch']},{key:'branch',label:'Branch code for branch tournaments',optional:true},{key:'teamSize',label:'Players per entry',type:'number'},{key:'maxEntrants',label:'Max entries',type:'number'},{key:'format',label:'Format',type:'select',options:['single_elimination','round_robin']},uuidField('notes','Rules and notes')])}>Schedule tournament</button></div>{table(['Tournament','Game','Audience','Start','Players','Status','Action'],row=><><td>{str(row,'title')}</td><td>{str(row,'gameId')}</td><td>{str(row,'scope')}{row.branch?' / '+String(row.branch):''}</td><td>{date(row.startsAt)}</td><td>{str(row,'entries')}</td><td>{str(row,'status')}</td><td>{['scheduled','open'].includes(str(row,'status'))&&<button onClick={()=>command('Update tournament',`/admin/tournaments/${row.id}`,'PATCH',{status:'open',reason:'',confirm:''},[{key:'status',label:'Status',type:'select',options:['scheduled','open','cancelled']}] ,'UPDATE')}>Update</button>}{str(row,'status')==='running'&&<button onClick={()=>command('Cancel tournament',`/admin/tournaments/${row.id}`,'PATCH',{status:'cancelled',reason:'',confirm:''},[],'UPDATE')}>Cancel</button>}{str(row,'status')==='open'&&<button onClick={()=>command('Generate bracket',`/tournaments/${row.id}/bracket`,'POST',{reason:''})}>Generate bracket</button>}<a href={`/gaming?tournament=${row.id}`}>View</a></td></>)}</>}
    {page==='appeals'&&<>
      <div className="admin-toolbar">
        <label>Review status<select value={appealStatus} onChange={event=>{setAppealStatus(event.target.value);setAppealOffset(0);}}>
          <option value="pending">Pending</option><option value="reviewed">Reviewed</option>
        </select></label>
        <button disabled={busy||appealOffset===0} onClick={()=>setAppealOffset(Math.max(0,appealOffset-50))}>Previous</button>
        <button disabled={busy||!moreAppeals} onClick={()=>setAppealOffset(appealOffset+50)}>Next</button>
      </div>
      {table(['Student','Restriction','Statement','Submitted','Decision'],row=><>
        <td>{str(row,'visibleName')}<small>{str(row,'userId')}</small></td>
        <td>{str(row,'restriction')}</td><td>{str(row,'statement')}</td><td>{date(row.createdAt)}</td>
        <td>{row.decision?<>{str(row,'decision')}<small>{date(row.decidedAt)}</small></>:
          <button onClick={()=>command('Decide appeal',`/admin/appeals/${row.id}/decision`,'POST',{decision:'upheld',reason:'',confirm:''},[
            {key:'decision',label:'Decision',type:'select',options:['upheld','lifted']}
          ],'DECIDE')}>Decide appeal</button>}</td>
      </>)}
    </>}
    {page==='academic'&&<>
      <div className="admin-toolbar">
        <label>Review status<select value={academicStatus} onChange={event=>{setAcademicStatus(event.target.value);setAcademicOffset(0);}}>
          {['pending','verified','rejected','all'].map(status=><option key={status}>{status}</option>)}
        </select></label>
        <button className="admin-primary" onClick={()=>command('Import authorized academic records','/admin/academic/import','POST',
          {csv:'',reason:''},[{key:'csv',label:'CSV with student_email,semester,sgpa,record_reference',type:'textarea'}])}>Import CSV</button>
      </div>
      {table(['Student','Semester','SGPA','Review','Consent','Action'],row=><>
        <td><b>{str(row,'visibleName')}</b><small>{str(row,'email')}</small></td><td>{str(row,'semester')}</td>
        <td>{str(row,'sgpa')}</td><td>{str(row,'status')}</td><td>{row.rankingConsent?'Granted':'Withheld'}</td>
        <td><button onClick={()=>command('Review academic record','/admin/academic/'+row.userId+'/'+row.semester,'PATCH',
          {decision:'verified',expectedSgpa:Number(row.sgpa),recordReference:str(row,'recordReference'),reason:''},
          [{key:'decision',label:'Decision',type:'select',options:['verified','rejected']},{key:'recordReference',label:'Supporting record reference',optional:true}])}>Review</button></td>
      </>)}
      <div className="admin-toolbar"><button disabled={academicOffset===0||busy} onClick={()=>setAcademicOffset(value=>Math.max(0,value-50))}>Previous</button>
        <button disabled={!moreAcademic||busy} onClick={()=>setAcademicOffset(value=>value+50)}>Next</button></div>
    </>}
    {page==='settings'&&recordsPage===page&&!busy&&<div className="admin-grid">{records.map(row=><article className="admin-card" key={str(row,'key')}><h2>{str(row,'key').replaceAll('_',' ')}</h2><p>{typeof row.value==='boolean'?(row.value?'Enabled':'Disabled'):String(row.value)}</p><button onClick={()=>command('Update '+str(row,'key'),`/admin/settings/${row.key}`,'PATCH',{value:row.value,reason:''},[{key:'value',label:'Value',type:typeof row.value==='boolean'?'select':typeof row.value==='number'?'number':'text',options:typeof row.value==='boolean'?['true','false']:undefined}])}>Configure</button></article>)}</div>}
    {page==='audit'&&table(['When','Action','Target','Reason'],row=><><td>{date(row.createdAt)}</td><td>{str(row,'action')}</td><td>{str(row,'targetType')} / {str(row,'targetId')}</td><td>{str(row,'reason')}</td></>)}
    {page==='users'&&recordsPage===page&&!busy&&!error&&(userOffset>0||moreUsers)&&<nav className="admin-toolbar" aria-label="Student pages"><button disabled={userOffset===0} onClick={()=>setUserOffset(value=>value-50)}>Previous</button><span>Page {userOffset/50+1}</span><button disabled={!moreUsers} onClick={()=>setUserOffset(value=>value+50)}>Next</button></nav>}
    {!busy&&!error&&recordsPage===page&&page!=='overview'&&records.length===0&&<div className="admin-empty">No records found.</div>}
    </main></div>
    {achievementStudent&&<AchievementReview {...achievementStudent} onClose={()=>setAchievementStudent(null)}/>}
    {history&&<div className="admin-overlay"><div className="admin-dialog" role="dialog" aria-modal="true" aria-label="Moderation history"><button className="admin-dialog-close" onClick={()=>setHistory(null)} aria-label="Close history"><X size={19}/></button><h2>Moderation history: {history.name}</h2><h3>Warnings</h3>{history.warnings.length?history.warnings.map((item,index)=><p key={index}>{date(item.createdAt)}: {str(item,'reason')}</p>):<p>No warnings.</p>}<h3>Actions</h3>{history.actions.length?history.actions.map((item,index)=><p key={index}>{date(item.createdAt)}: {str(item,'action')} - {str(item,'reason')}</p>):<p>No actions.</p>}</div></div>}
    {ranking&&<div className="admin-overlay"><div className="admin-dialog" role="dialog" aria-modal="true" aria-label="Leaderboard"><button className="admin-dialog-close" onClick={()=>setRanking(null)} aria-label="Close leaderboard"><X size={19}/></button><h2>Slither leaderboard</h2>{ranking.map((row,index)=><p key={str(row,'id')}>{index+1}. {str(row,'visibleName')} - {str(row,'wins')} wins, {str(row,'score')} points</p>)}</div></div>}
    {action&&<div className="admin-overlay"><div className="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-dialog-title"><button className="admin-dialog-close" onClick={()=>setAction(null)} aria-label="Close dialog"><X size={19}/></button><h2 id="admin-dialog-title"><AlertTriangle size={20}/>{action.title}</h2>{action.description&&<p>{action.description}</p>}<form onSubmit={submit}>{action.fields?.map(field=><label key={field.key}>{field.label}{field.type==='select'?<select value={String(form[field.key]??'')} onChange={event=>change(field.key,event.target.value,field.type)}>{field.options?.map(option=><option key={option} value={option}>{option.replaceAll('_',' ')||'Select a reason'}</option>)}</select>:field.type==='textarea'?<textarea value={String(form[field.key]??'')} required={!field.optional} onChange={event=>change(field.key,event.target.value,field.type)}/>:<input type={field.type??'text'} value={String(form[field.key]??'')} required={!field.optional} onChange={event=>change(field.key,event.target.value,field.type)}/>}</label>)}{error&&<div className="admin-error" role="alert">{error}</div>}<div className="admin-dialog-actions"><button type="button" onClick={()=>setAction(null)}>Cancel</button><button className="admin-primary" disabled={busy}>{busy?'Saving...':'Confirm action'}</button></div></form></div></div>}
  </div>;
}
