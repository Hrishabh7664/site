import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from '../../lib/router';
import { profileApi, type OwnProfile, type PublicProfile } from '../../services/profileApi';
import FriendControls from '../friends/FriendControls';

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
  const [privacy, setPrivacy] = useState<OwnProfile['privacyProfile']>('college');
  const [discoverByName, setDiscoverByName] = useState(false);
  async function load() {
    setBusy(true); setError('');
    try {
      const result = mine ? await profileApi.me() : await profileApi.get(userId);
      setProfile(result); setVisibleName(result.visibleName ?? ''); setDivision(result.division ?? ''); setBio(result.bio ?? '');
      setInterests(result.interests.join(', ')); setSkills(result.skills.join(', '));
      if (mine) { const ownResult = result as OwnProfile; setPrivacy(ownResult.privacyProfile); setDiscoverByName(ownResult.discoverByName); }
    } catch (cause) { setError((cause as Error).message); setProfile(null); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, [pathname]);
  async function save(event: FormEvent) {
    event.preventDefault(); setError(''); setSuccess(''); setSaving(true);
    const tags = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean);
    try {
      const result = await profileApi.update({ visibleName, division: division || null, bio: bio || null, interests: tags(interests), skills: tags(skills), privacyProfile: privacy, discoverByName });
      setProfile(result); setSuccess('Profile saved.'); window.dispatchEvent(new Event('profile:updated'));
    } catch (cause) { setError((cause as Error).message); }
    finally { setSaving(false); }
  }
  if (busy) return <section className="page-wrap profile-page"><h1>Loading profile…</h1></section>;
  if (error && !profile) return <section className="page-wrap profile-page"><h1>Profile unavailable</h1><p role="alert">{error}</p><button onClick={() => void load()}>Retry</button></section>;
  if (!profile) return <section className="page-wrap profile-page"><h1>Profile not found</h1></section>;
  const own = profile as OwnProfile;
  return <section className="page-wrap profile-page"><div className="profile-heading"><div><span className="eyebrow">CAMPUS PROFILE</span><h1>{profile.visibleName || 'Student'}</h1><p>{profile.branch?.toUpperCase() || 'Branch pending'} · Admission {profile.admissionYear ?? 'pending'} · Academic year {profile.academicYear ?? 'pending verification'}{profile.division ? ` · Division ${profile.division}` : ''}</p></div>{mine && <Link to={`/profile/${profile.id}`}>Public view</Link>}</div>
    <div className="profile-card"><img src={profile.avatarUrl || '/favicon.ico'} alt="Profile avatar" className="profile-avatar"/><div><p>@{profile.username}</p><p>{profile.bio || 'No biography yet.'}</p><p><strong>Interests:</strong> {profile.interests.length ? profile.interests.join(', ') : 'None added'}</p><p><strong>Skills:</strong> {profile.skills.length ? profile.skills.join(', ') : 'None added'}</p></div></div>{!mine&&<FriendControls userId={profile.id}/>}
    {mine && <form className="profile-form" onSubmit={save}><h2>Edit profile</h2><p>Real name, college email, branch, admission year, role and avatar are read-only.</p><p><strong>Real name:</strong> {own.name || 'Not set'} · <strong>Email:</strong> {own.email}</p>
      <label>Visible name<input value={visibleName} onChange={event => setVisibleName(event.target.value)} minLength={3} maxLength={20} required/></label>
      <label>Division<input value={division} onChange={event => setDivision(event.target.value)} maxLength={40}/></label>
      <label>Biography<textarea value={bio} onChange={event => setBio(event.target.value)} maxLength={500}/></label>
      <label>Interests (comma separated)<input value={interests} onChange={event => setInterests(event.target.value)}/></label>
      <label>Skills (comma separated)<input value={skills} onChange={event => setSkills(event.target.value)}/></label>
      <label>Profile privacy<select value={privacy} onChange={event => setPrivacy(event.target.value as OwnProfile['privacyProfile'])}><option value="college">Visible to all college students</option><option value="friends">Friends only</option><option value="private">Private</option></select></label>
      <label className="profile-check"><input type="checkbox" checked={discoverByName} onChange={event => setDiscoverByName(event.target.checked)}/> Allow discovery by real name</label>
      {error && <p role="alert">{error}</p>}{success && <p role="status">{success}</p>}
      <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
    </form>}
  </section>;
}
