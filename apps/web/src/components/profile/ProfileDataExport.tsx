import { useState } from 'react';
import { profileApi, type ProfileExportSection } from '../../services/profileApi';

export default function ProfileDataExport() {
  const [section, setSection] = useState<ProfileExportSection>('profile');
  const [cursor, setCursor] = useState<string>();
  const [part, setPart] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function download() {
    setBusy(true);
    setError('');
    try {
      const data = await profileApi.exportPage(section, cursor);
      const file = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `guild-${section}-${part}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCursor(data.nextCursor ?? undefined);
      setPart(data.nextCursor ? part + 1 : 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Download failed.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="profile-form">
    <h2>Download your data</h2>
    <label>Data to download
      <select value={section} disabled={busy} onChange={event => {
        setSection(event.target.value as ProfileExportSection);
        setCursor(undefined);
        setPart(1);
        setError('');
      }}>
        <option value="profile">Profile and academic records</option>
        <option value="posts">Your posts</option>
        <option value="comments">Your comments</option>
        <option value="messages">Messages you sent</option>
      </select>
    </label>
    <button type="button" disabled={busy} onClick={() => void download()}>
      {busy ? 'Preparing download…' : cursor ? `Download part ${part}` : 'Download JSON'}
    </button>
    {error && <p role="alert">{error}</p>}
  </section>;
}
