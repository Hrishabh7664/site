# Games workspace

Build each game as an independent client-side module in its matching folder:

- `slither/` — Slither
- `paperio/` — Paper.io
- `tankwars/` — Tank Wars
- `chess/` — Chess
- `minimilitia/` — Mini Militia

Keep gameplay simulation on players' devices. The lobby server coordinates rooms and hands off the session; it does not run game logic. Each game should consume the lobby's session handoff when its integration is added.
