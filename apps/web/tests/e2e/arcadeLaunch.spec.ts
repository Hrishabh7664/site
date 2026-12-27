import { test, expect } from '@playwright/test';

const student = { id: '00000000-0000-4000-8000-000000000001', username: 'arcade_test', name: 'Arcade Test', visibleName: 'PixelFox', avatarUrl: '', flair: null };
const opponent = { id: '00000000-0000-4000-8000-000000000002', username: 'arcade_other', displayName: 'BinaryTiger', avatarUrl: '', flair: null, isHost: false, ready: true };
const games = [
  { id: 'slither', name: 'SLITHER', marker: 'Campus Arcade Slither match' },
  { id: 'paperio', name: 'TERRITORY TRAILS', marker: 'TERRITORY TRAILS' },
  { id: 'chess', name: 'CAMPUS CHESS', marker: 'Chess board' },
  { id: 'tankwars', name: 'CAMPUS TANKS', marker: 'CAMPUS TANKS' },
] as const;

for (const game of games) test(`${game.name} launches its browser client from the unified lobby fixture`, async ({ page }) => {
  let room: Record<string, unknown> | null = null;
  await page.addInitScript(() => localStorage.setItem('campus_session_token', 'browser-ui-fixture'));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/games') return route.continue();
    if (path === '/api/me') return route.fulfill({ json: student });
    if (path === '/api/rooms' && route.request().method() === 'GET') return route.fulfill({ json: { rooms: [] } });
    if (path === '/api/rooms' && route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as { gameId: string; map: string; mode: string; visibility: string; maxPlayers: number };
      room = { id: 'room-ui', code: 'ABC123', gameId: body.gameId, visibility: body.visibility, hostId: student.id, map: body.map, mode: body.mode, maxPlayers: body.maxPlayers, status: 'waiting', createdAt: Date.now(), players: [{ id: student.id, username: student.username, displayName: student.visibleName, avatarUrl: '', flair: null, isHost: true, ready: true }, ...(body.gameId === 'chess' ? [opponent] : [])] };
      return route.fulfill({ json: room });
    }
    if (path === '/api/rooms/ABC123/start' && room) {
      return route.fulfill({ json: { sessionId: '00000000-0000-4000-8000-000000000003', gameId: room.gameId, roomCode: room.code, hostId: student.id, connection: { mode: 'server_authoritative', serverId: 'local-1', socketPath: '/game/local-1/socket.io' }, players: room.players, config: { map: room.map, mode: room.mode, maxPlayers: room.maxPlayers, durationSeconds: 180 } } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('/gaming');
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: game.name, exact: true }) });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'CREATE' }).click();
  await expect(page.getByRole('heading', { name: 'BUILD YOUR ROOM' })).toBeVisible();
  await page.getByRole('button', { name: 'CREATE ROOM' }).click();
  await expect(page.getByText('ABC123')).toBeVisible();
  await page.getByRole('button', { name: 'START MATCH' }).click();
  if (game.id === 'slither') await expect(page.getByTitle(game.marker)).toBeVisible();
  else if (game.id === 'chess') await expect(page.getByRole('grid', { name: game.marker })).toBeVisible();
  else await expect(page.getByText(game.marker, { exact: true }).first()).toBeVisible();
});
