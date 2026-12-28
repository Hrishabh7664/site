import { expect, test, type Page } from '@playwright/test';

const student = { id: 'player-1', username: 'arcade_test', name: 'Arcade Test', visibleName: 'PixelFox', avatarUrl: '/favicon.ico', flair: null };
const games = [
  { id: 'slither', map: 'Arena 1', mode: 'ffa', capacity: 40 },
  { id: 'paperio', map: 'Campus', mode: 'ffa', capacity: 40 },
  { id: 'chess', map: 'Classic', mode: 'blitz', capacity: 2 },
  { id: 'tankwars', map: 'Bunker', mode: 'team', capacity: 8 }
];
type Game = typeof games[number];

async function openRoom(page: Page, game: Game, count: number, asGuest = false) {
  const players = Array.from({ length: count }, (_, index) => ({
    id: `player-${index + 1}`, username: `tester_${index + 1}`,
    displayName: `QuantumOperative${index + 1}`, avatarUrl: '/favicon.ico',
    flair: index === 0 ? 'Campus Head' : null,
    isHost: index === (asGuest ? 1 : 0), ready: !asGuest || index !== 0
  }));
  const room = { id: 'room-ui', code: 'ABC123', gameId: game.id, visibility: 'private',
    hostId: asGuest ? 'player-2' : student.id, map: game.map, mode: game.mode,
    maxPlayers: game.capacity, status: 'waiting', createdAt: Date.now(), players };
  let leaveRequests = 0;
  await page.addInitScript(() => localStorage.setItem('campus_session_token', 'ready-room-layout-fixture'));
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/games') return route.continue();
    if (path === '/api/me') return route.fulfill({ json: student });
    if (path === '/api/presence') return route.fulfill({ json: {
      totalOnline: count, arcadeOnline: count, activePlayers: 0, activeRooms: 1, activeMatches: 0, onlineByGame: {}
    } });
    if (path === '/api/rooms/ABC123/join') return route.fulfill({ json: room });
    if (path === '/api/rooms/ABC123/ready') {
      players[0].ready = !players[0].ready;
      return route.fulfill({ json: room });
    }
    if (path === '/api/rooms/ABC123/leave') {
      leaveRequests++;
      return route.fulfill({ json: { ok: true } });
    }
    if (path === '/api/rooms') return route.fulfill({ json: { rooms: [] } });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('/gaming?room=ABC123');
  const dialog = page.getByRole('dialog', { name: 'Ready Room' });
  await expect(dialog).toBeVisible();
  return { dialog, leaveRequests: () => leaveRequests };
}

for (const game of games) for (const state of ['empty', 'partial', 'full'] as const) {
  test(`${game.id} keeps controls visible with a ${state} roster`, async ({ page }, info) => {
    const count = state === 'empty' ? 0 : state === 'partial' ? Math.floor(game.capacity / 2) : game.capacity;
    const { dialog, leaveRequests } = await openRoom(page, game, count);
    const roster = dialog.getByRole('region', { name: 'Squad roster' });
    await expect(roster.locator('.player-tile')).toHaveCount(count);
    await expect(roster.locator('.empty-slot')).toHaveCount(game.capacity - count);
    const invite = dialog.getByRole('button', { name: 'Invite', exact: true });
    const leave = dialog.getByRole('button', { name: 'Leave room', exact: true });
    const close = dialog.getByRole('button', { name: 'Close room', exact: true });
    const start = dialog.getByRole('button', { name: /start match|waiting for players/i });

    const assertLayout = async (requireScroll = false) => {
      await expect(dialog).toBeInViewport({ ratio: 1 });
      for (const control of [invite, leave, close, start, dialog.getByRole('button', { name: /copy room code/i })]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        expect(await control.evaluate(node => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        })).toBe(true);
      }
      const closeBox = (await close.boundingBox())!;
      for (const action of [invite, leave]) {
        const box = (await action.boundingBox())!;
        const overlaps = closeBox.x < box.x + box.width && closeBox.x + closeBox.width > box.x &&
          closeBox.y < box.y + box.height && closeBox.y + closeBox.height > box.y;
        expect(overlaps).toBe(false);
      }
      expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight)).toBe(true);
      expect(await roster.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      const overflow = await roster.evaluate(node => node.scrollHeight > node.clientHeight);
      if (requireScroll) expect(overflow).toBe(true);
      if (overflow) {
        const headerBefore = await close.boundingBox();
        const footerBefore = await start.boundingBox();
        const scroll = await roster.evaluate(node => {
          node.scrollTop = node.scrollHeight;
          return { top: node.scrollTop, color: getComputedStyle(node).scrollbarColor };
        });
        expect(scroll.top).toBeGreaterThan(0);
        expect(scroll.color).not.toBe('auto');
        expect(await close.boundingBox()).toEqual(headerBefore);
        expect(await start.boundingBox()).toEqual(footerBefore);
      }
    };
    await assertLayout(game.capacity === 40 && info.project.name === 'mobile-390');
    if (info.project.name === 'mobile-390') {
      await page.setViewportSize({ width: 844, height: 390 });
      await assertLayout(game.capacity === 40);
      await page.setViewportSize({ width: 360, height: 640 });
      await assertLayout(game.capacity === 40);
    } else if (game.capacity === 40) {
      await page.setViewportSize({ width: 1280, height: 460 });
      await assertLayout(true);
    }

    await invite.click();
    const inviteDialog = page.getByRole('dialog', { name: 'Invite players' });
    await expect(inviteDialog).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(inviteDialog).toBeHidden();
    await expect(invite).toBeFocused();
    await (state === 'full' ? leave : close).click();
    await expect(dialog).toBeHidden();
    expect(leaveRequests()).toBe(1);
  });
}

test('guest ready control remains functional in the fixed footer', async ({ page }) => {
  const { dialog } = await openRoom(page, games[2], 2, true);
  await dialog.getByRole('button', { name: "I'm ready" }).click();
  await expect(dialog.getByRole('button', { name: 'Unready' })).toBeInViewport();
  await expect(dialog.getByText('Waiting for host')).toBeVisible();
});
