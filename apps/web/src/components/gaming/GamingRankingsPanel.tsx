import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { request } from '../../services/api';
import type { Game } from '../../services/types';
import FlairBadge from '../profile/FlairBadge';
import './gamingRankings.css';

type Rank = {
  id: string; visibleName: string; flair: string | null; points: number; rating: number | null;
  matches: number; wins: number; losses: number; draws: number; winPercentage: number;
  highestScore: number; totalScore: number; position: number;
};
type Page = { items: Rank[]; nextOffset: number | null };

export default function GamingRankingsPanel({ games, onClose }: { games: Game[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [game, setGame] = useState('overall');
  const [scope, setScope] = useState('college');
  const [period, setPeriod] = useState('all');
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => { element.close(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ game, scope, period, offset: String(offset) });
    setPage(null);
    setError(false);
    void request<Page>('/leaderboards/gaming?' + params.toString(), { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setPage(result); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [game, scope, period, offset, retry]);

  return <dialog ref={dialog} className="guild-rankings" aria-labelledby="arcade-rankings-title"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header>
      <h2 id="arcade-rankings-title">Arcade rankings</h2>
      <button type="button" onClick={onClose} aria-label="Close rankings"><X size={20}/></button>
    </header>
    <div className="guild-rankings-filters">
      <label>Game<select value={game} onChange={event => { setGame(event.target.value); setOffset(0); }}>
        <option value="overall">All games</option>
        {games.filter(item => item.status !== 'coming_soon').map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>Players<select value={scope} onChange={event => { setScope(event.target.value); setOffset(0); }}>
        <option value="college">Entire college</option><option value="branch">My branch</option><option value="friends">Friends</option>
      </select></label>
      <label>Period<select value={period} onChange={event => { setPeriod(event.target.value); setOffset(0); }}>
        <option value="all">All time</option><option value="daily">Today</option><option value="weekly">This week</option><option value="monthly">This month</option>
      </select></label>
    </div>
    {error ? <p role="alert">Rankings could not load. <button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>
      : !page ? <p role="status">Loading rankings…</p>
      : !page.items.length ? <p>No ranked matches for these filters.</p>
      : <div className="guild-rankings-table"><table>
        <caption>Verified game results</caption>
        <thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Points</th>
          {game === 'chess' && <th scope="col">Elo</th>}
          <th scope="col">Matches</th><th scope="col">Wins</th><th scope="col">Losses</th><th scope="col">Draws</th>
          <th scope="col">Win rate</th><th scope="col">Best score</th><th scope="col">Total score</th>
        </tr></thead>
        <tbody>{page.items.map(row => <tr key={row.id}>
          <td>{row.position}</td><th scope="row">{row.visibleName} <FlairBadge flair={row.flair}/></th>
          <td>{row.points}</td>{game === 'chess' && <td>{row.rating ?? '—'}</td>}
          <td>{row.matches}</td><td>{row.wins}</td><td>{row.losses}</td><td>{row.draws}</td>
          <td>{row.winPercentage}%</td><td>{row.highestScore}</td><td>{row.totalScore}</td>
        </tr>)}</tbody>
      </table></div>}
    {(offset > 0 || page?.nextOffset != null) && <footer>
      <button type="button" disabled={!page || offset === 0} onClick={() => setOffset(Math.max(0, offset - 25))}>Previous</button>
      <button type="button" disabled={page?.nextOffset == null} onClick={() => { if (page?.nextOffset != null) setOffset(page.nextOffset); }}>Next</button>
    </footer>}
  </dialog>;
}
