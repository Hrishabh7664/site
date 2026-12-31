import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from '../../lib/router';
import { profileApi, type OwnProfile, type PublicProfile } from '../../services/profileApi';
import FriendControls from '../friends/FriendControls';
import ProfileFriends from './ProfileFriends';
import FlairBadge from './FlairBadge';
import AcademicConsent from './AcademicConsent';
import ProfileDataExport from './ProfileDataExport';
import './academicRankings.css';

export default function ProfilePage() {
  const { pathname } = useLocation();
  const mine = pathname === '/profile/me';
  const userId = pathname.slice('/profile/'.length);
  const [profile, setProfile] = useState<OwnProfile | PublicProfile | null>(null);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [visibleName, setVisibleName] = useState('');
  const [division, setDivision] = useState('');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState('');
  const [skills, setSkills] = useState('');
  const [latestSgpa, setLatestSgpa] = useState('');
  const [latestSgpaSemester, setLatestSgpaSemester] = useState('');
  const [privacy, setPrivacy] = useState<OwnProfile['privacyProfile']>('college');
  const [discoverByName, setDiscoverByName] = useState(false);
  async function load() {
    setBusy(true); setError('');
    try {
      const result = mine ? await profileApi.me() : await profileApi.get(userId);
      setProfile(result); setVisibleName(result.visibleName ?? ''); setDivision(result.division ?? ''); setBio(result.bio ?? '');
      setInterests(result.interests.join(', ')); setSkills(result.skills.join(', '));
      setLatestSgpa(result.latestSgpa?.toString() ?? ''); setLatestSgpaSemester(result.latestSgpaSemester?.toString() ?? '');
      if (mine) { const ownResult = result as OwnProfile; setPrivacy(ownResult.privacyProfile); setDiscoverByName(ownResult.discoverByName); }
    } catch (cause) { setError((cause as Error).message); setProfile(null); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, [pathname]);
  async function save(event: FormEvent) {
    event.preventDefault(); setError(''); setSuccess(''); setSaving(true);
    const tags = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean);
    if (Boolean(latestSgpa) !== Boolean(latestSgpaSemester)) { setError('Enter both SGPA and semester, or clear both.'); setSaving(false); return; }
    try {
      const academic=profile?.flair==='Campus Head'?{}:{division: division || null,latestSgpa: latestSgpa ? Number(latestSgpa) : null,latestSgpaSemester: latestSgpaSemester ? Number(latestSgpaSemester) : null};
      const result = await profileApi.update({ visibleName, bio: bio || null, interests: tags(interests), skills: tags(skills), privacyProfile: privacy, discoverByName,...academic });
      setProfile(result); setSuccess('Profile saved.'); window.dispatchEvent(new Event('profile:updated'));
    } catch (cause) { setError((cause as Error).message); }
    finally { setSaving(false); }
  }
  if (busy) return <section className="page-wrap profile-page"><h1>Loading profile…</h1></section>;
  if (error && !profile) return <section className="page-wrap profile-page"><h1>Profile unavailable</h1><p role="alert">{error}</p><button onClick={() => void load()}>Retry</button></section>;
  if (!profile) return <section className="page-wrap profile-page"><h1>Profile not found</h1></section>;
  const own = profile as OwnProfile;
  const campusHead=profile.flair==='Campus Head';
  return <section className="page-wrap profile-page"><div className="profile-heading"><div><span className="eyebrow">CAMPUS PROFILE</span><h1>{profile.visibleName || 'Student'}</h1><FlairBadge flair={profile.flair}/>{profile.achievements?.filter(badge=>badge!==profile.flair).map(badge=><FlairBadge flair={badge} key={badge}/>)}<p>{campusHead?'College account':<>{profile.branch?.toUpperCase() || 'Branch pending'} · Admission {profile.admissionYear ?? 'pending'} · Academic year {profile.academicYear ?? 'pending verification'}{profile.division ? ` · Division ${profile.division}` : ''}</>}</p></div>{mine && <Link to={`/profile/${profile.id}`}>Public view</Link>}</div>
    <div className="profile-card"><img src={profile.avatarUrl || '/favicon.ico'} alt="Profile avatar" className="profile-avatar"/><div><p>@{profile.username}</p><p>{profile.bio || 'No biography yet.'}</p><p><strong>Interests:</strong> {profile.interests.length ? profile.interests.join(', ') : 'None added'}</p><p><strong>Skills:</strong> {profile.skills.length ? profile.skills.join(', ') : 'None added'}</p>{typeof profile.latestSgpa === 'number' && typeof profile.latestSgpaSemester === 'number' && <p><strong>Semester {profile.latestSgpaSemester} SGPA:</strong> {profile.latestSgpa.toFixed(2)} <small>(self-reported)</small></p>}</div></div>{!mine&&<FriendControls userId={profile.id}/>}<ProfileFriends userId={profile.id} mine={mine}/>
    {mine && !campusHead && <AcademicConsent currentSgpa={profile.latestSgpa} currentSemester={profile.latestSgpaSemester}/>}
    {mine && <form className="profile-form" onSubmit={save}><h2>Edit profile</h2><p>Real name, college email, role and avatar are read-only.</p><p><strong>Real name:</strong> {own.name || 'Not set'} · <strong>Email:</strong> {own.email}</p>
      <label>Visible name<input value={visibleName} onChange={event => setVisibleName(event.target.value)} minLength={3} maxLength={20} required/></label>
      {!campusHead&&<label>Division<input value={division} onChange={event => setDivision(event.target.value)} maxLength={40}/></label>}
      <label>Biography<textarea value={bio} onChange={event => setBio(event.target.value)} maxLength={500}/></label>
      <label>Interests (comma separated)<input value={interests} onChange={event => setInterests(event.target.value)}/></label>
      <label>Skills (comma separated)<input value={skills} onChange={event => setSkills(event.target.value)}/></label>
      {!campusHead&&<><label>Latest semester SGPA (self-reported)<input type="number" value={latestSgpa} onChange={event => setLatestSgpa(event.target.value)} min="0" max="10" step="0.01" placeholder="Optional"/></label>
      <label>SGPA semester<select value={latestSgpaSemester} onChange={event => setLatestSgpaSemester(event.target.value)}><option value="">Not set</option>{Array.from({length:16},(_,index)=><option key={index+1} value={index+1}>Semester {index+1}</option>)}</select></label></>}
      <label>Profile privacy<select value={privacy} onChange={event => setPrivacy(event.target.value as OwnProfile['privacyProfile'])}><option value="college">Visible to all college students</option><option value="friends">Friends only</option><option value="private">Private</option></select></label>
      <label className="profile-check"><input type="checkbox" checked={discoverByName} onChange={event => setDiscoverByName(event.target.checked)}/> Allow discovery by real name</label>
      {error && <p role="alert">{error}</p>}{success && <p role="status">{success}</p>}
      <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
    </form>}
    {mine && <ProfileDataExport/>}
  </section>;
}
