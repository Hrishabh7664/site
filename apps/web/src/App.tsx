import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from './lib/router';
import { Activity, BookOpen, ChevronDown, ChevronRight, Gamepad2, Heart, Home, LogOut, Menu, MessageCircle, Plus, Sparkles, Trophy, Users, X } from 'lucide-react';
import { useSectionTheme } from './theme/ThemeContext';
import { useLobbyStore } from './services/lobbyStore';
import { api, refreshSession, tokenKey } from './services/api';
import GamingLobby from './components/gaming/GamingLobby';
import AuthLanding from './components/AuthLanding';
import ProfileSearch from './components/profile/ProfileSearch';
import NotificationsPanel from './components/notifications/NotificationsPanel';
import SocialErrorBoundary from './components/SocialErrorBoundary';
import { communityApi, type Community } from './services/communityApi';
import { messageApi } from './services/messageApi';
import { connectSocket } from './services/socket';
import './theme/arcade.css';
import { sectionThemes, type SectionKey } from './theme/sectionThemes';

const ProfilePage=lazy(()=>import('./components/profile/ProfilePage'));
const CommunityPage=lazy(()=>import('./components/community/CommunityPage'));
const FeedPage=lazy(()=>import('./components/feed/FeedPage'));
const FriendsPage=lazy(()=>import('./components/friends/FriendsPage'));
const MessagesPage=lazy(()=>import('./components/messages/MessagesPage'));
const ConfessionsPage=lazy(()=>import('./components/confessions/ConfessionsPage'));
const CollegeCornerPage=lazy(()=>import('./components/corner/CollegeCornerPage'));
const DiscoveryPage=lazy(()=>import('./components/discovery/DiscoveryPage'));
const TechHubPage=lazy(()=>import('./components/tech/TechHubPage'));

const navItems: {key:SectionKey;path:string;icon:typeof Home;label:string}[] = [
 {key:'feed',path:'/feed',icon:Home,label:'Feed'}, {key:'communities',path:'/communities',icon:Users,label:'Communities'},
 {key:'personal',path:'/personal',icon:MessageCircle,label:'Personal'}, {key:'gaming',path:'/gaming',icon:Gamepad2,label:'Gaming'},
 {key:'confessions',path:'/confessions',icon:Heart,label:'Confessions'}, {key:'college-corner',path:'/college-corner',icon:BookOpen,label:'College Corner'},
 {key:'tech-club',path:'/tech-club',icon:Activity,label:'Tech Club'}, {key:'leaderboards',path:'/leaderboards',icon:Trophy,label:'Leaderboards'},
];
const titleByPath:Record<string,SectionKey> = Object.fromEntries(navItems.map(item=>[item.path,item.key]));
titleByPath['/lobby']='gaming';
function Shell(){
 const location=useLocation(),navigate=useNavigate(),theme=useSectionTheme(s=>s.theme()),setSection=useSectionTheme(s=>s.setSection);
 const signOutArcade=useLobbyStore(s=>s.logout);
 const [signedIn,setSignedIn]=useState(false),[checking,setChecking]=useState(true),[more,setMore]=useState(false);
 const [circles,setCircles]=useState<Community[]>([]),[unreadMessages,setUnreadMessages]=useState(0);
 useEffect(()=>{let active=true;(async()=>{try{if(!localStorage.getItem(tokenKey)){if(!await refreshSession())throw new Error();}await api.me();if(active)setSignedIn(true);}catch{const renewed=await refreshSession();if(renewed){if(active)setSignedIn(true);}else{localStorage.removeItem(tokenKey);if(active){setSignedIn(false);if(window.location.pathname!=="/")window.location.replace("/");}}}finally{if(active)setChecking(false);}})();return()=>{active=false;};},[]);
 useEffect(()=>{if(!signedIn)return;let active=true;void communityApi.list().then(result=>{if(active)setCircles(result.items.filter(item=>Boolean(item.viewerRole)).slice(0,2));}).catch(()=>{});void messageApi.list().then(result=>{if(active)setUnreadMessages(result.items.reduce((total,item)=>total+item.unreadCount,0));}).catch(()=>{});return()=>{active=false;};},[signedIn,location.pathname]);
 useEffect(()=>{if(!signedIn)return;const socket=connectSocket();const refresh=()=>{void messageApi.list().then(result=>setUnreadMessages(result.items.reduce((total,item)=>total+item.unreadCount,0))).catch(()=>{});};socket.on('message:new',refresh);socket.on('message:read',refresh);socket.on('connect',refresh);return()=>{socket.off('message:new',refresh);socket.off('message:read',refresh);socket.off('connect',refresh);};},[signedIn]);
 useEffect(()=>{const key=titleByPath[location.pathname]??'feed';setSection(key);document.documentElement.style.setProperty('--page',sectionThemes[key].pageBg);document.documentElement.style.setProperty('--chrome',sectionThemes[key].chromeBg);document.documentElement.style.setProperty('--line',sectionThemes[key].chromeBorder);document.documentElement.style.setProperty('--ink',sectionThemes[key].textPrimary);document.documentElement.style.setProperty('--muted',sectionThemes[key].textMuted);document.documentElement.style.setProperty('--accent',sectionThemes[key].accent);document.documentElement.style.setProperty('--accent-soft',sectionThemes[key].accentSoft);document.documentElement.style.setProperty('--radius',sectionThemes[key].radius);},[location.pathname,setSection]);
 if(checking)return null;
 if(location.pathname==='/'||!signedIn)return <AuthLanding onDone={()=>{setSignedIn(true);navigate('/feed');}}/>;
 return <div className={`app-shell theme-${theme.key}`}><header className="topbar"><Link className="brand" to="/feed"><span className="brand-glyph">c</span><span>campushub</span><i>.</i></Link><div className="top-center"><ProfileSearch/></div><div className="top-actions"><NotificationsPanel/><Link className="profile-chip" to="/profile/me"><span className="avatar avatar-small">ME</span><span>My profile</span><ChevronDown size={14}/></Link><button className="signout" onClick={()=>{signOutArcade();setSignedIn(false);navigate('/');}}><LogOut size={16}/><span>Sign out</span></button><button className="mobile-menu" onClick={()=>setMore(!more)} aria-label="Open sections">{more?<X/>:<Menu/>}</button></div></header>
 <aside className="sidebar"><div className="side-caption">YOUR CAMPUS</div><nav>{navItems.map(({key,path,icon:Icon,label})=><NavLink key={key} to={path} className={({isActive})=>`nav-item ${isActive?'active':''}`}><Icon size={18}/><span>{label}</span>{key==='personal'&&unreadMessages>0&&<b className="nav-count">{unreadMessages}</b>}</NavLink>)}</nav><NavLink to="/friends" className="nav-item"><Users size={18}/><span>Friends</span></NavLink><NavLink to="/discovery" className="nav-item"><Sparkles size={18}/><span>Discover students</span></NavLink><div className="sidebar-divider"/><div className="side-caption">YOUR CIRCLES</div>{circles.map((circle,index)=><NavLink key={circle.id} to={`/communities/${circle.slug}`} className="nav-item"><span className={`circle-dot ${index===0?'orange':'violet'}`}/><span>{circle.name}</span></NavLink>)}<button className="add-circle" onClick={()=>navigate('/communities')}><Plus size={16}/> Find a community</button><div className="side-note"><Sparkles size={15}/><p>A little corner of campus, wherever you are.</p></div></aside>
 <main className="main-content"><SocialErrorBoundary key={location.pathname}><Suspense fallback={<div className="social-loading" role="status">Loading section...</div>}>{renderPage(location.pathname)}</Suspense></SocialErrorBoundary></main><nav className="mobile-nav">{navItems.slice(0,4).map(({key,path,icon:Icon,label})=><NavLink key={key} to={path} className={({isActive})=>isActive?'active':''}><Icon size={19}/><span>{label}</span></NavLink>)}<button className={more?'active':''} onClick={()=>setMore(!more)}><Menu size={19}/><span>More</span></button></nav>{more&&<div className="more-sheet"><div className="sheet-handle"/><Link to="/profile/me" onClick={()=>setMore(false)}>My profile<ChevronRight size={15}/></Link><Link to="/search" onClick={()=>setMore(false)}>Search students<ChevronRight size={15}/></Link><Link to="/friends" onClick={()=>setMore(false)}>Friends<ChevronRight size={15}/></Link><Link to="/discovery" onClick={()=>setMore(false)}>Discover students<ChevronRight size={15}/></Link>{navItems.slice(4).map(({key,path,icon:Icon,label})=><Link key={key} to={path} onClick={()=>setMore(false)}><Icon size={17}/>{label}<ChevronRight size={15}/></Link>)}<button onClick={()=>{signOutArcade();setSignedIn(false);navigate('/');}}>Sign out <LogOut size={16}/></button></div>}</div>;
}
function PageHeading({eyebrow,title,description,action}:{eyebrow:string;title:string;description:string;action?:ReactNode}){return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>}
function Feed(){return <FeedPage/>;}
function Personal(){return <MessagesPage/>;}
function Gaming(){return <GamingLobby/>}
function Confessions(){return <ConfessionsPage/>;}
function CollegeCorner(){return <CollegeCornerPage/>;}
function TechClub(){return <TechHubPage/>;}
function Leaderboards(){return <div className="page-wrap leaderboard-page"><PageHeading eyebrow="CAMPUS RANKINGS" title="Leaderboards" description="Verified campus rankings will appear here when available."/><section className="social-empty">No verified rankings are available yet.</section></div>}
function renderPage(path:string){if(path.startsWith('/personal/'))return <MessagesPage/>;if(path==='/friends')return <FriendsPage/>;if(path==='/discovery')return <DiscoveryPage/>;if(path==='/search')return <section className="page-wrap student-search-page"><h1>Search students</h1><ProfileSearch/></section>;if(path.startsWith('/profile/'))return <ProfilePage/>;if(path==='/communities'||path.startsWith('/communities/'))return <CommunityPage/>;const key=titleByPath[path]??'feed';switch(key){case 'feed':return <Feed/>;case 'personal':return <Personal/>;case 'gaming':return <Gaming/>;case 'confessions':return <Confessions/>;case 'college-corner':return <CollegeCorner/>;case 'tech-club':return <TechClub/>;case 'leaderboards':return <Leaderboards/>;}}
function App(){return <Shell/>}
export default App;
