# Phase 3 arcade status

The seven implementation milestones are in place on `feat/phase2-social`: dedicated server `2c4901d`, Slither `65ba926`, Territory Trails `983ca31`, Chess `03150b7`, Tanks `8973587`, and trusted results/two-instance routing `1189b83`. Load instrumentation and capacity tuning are the final milestone. No Phase 4 work is included.

The main backend owns identity, social APIs, and permanent match records. Two local game server processes own in-memory simulations and use Redis for atomic room allocation and owner discovery. The browser uses the existing student session. A crashed game server interrupts its matches; it does not recover simulation state. Mini Militia style gameplay is Coming Soon.

See [the networking contract](game-networking.md), [architecture decision](adr/006-authoritative-arcade.md), and [measured load report](phase3-load-report.md). The local default is three rooms per game server process because five 40-player Slither rooms in one process missed too many ticks on the tested machine. This is a conservative local setting, not a production capacity guarantee.

Automated simulation, network admission, allocation and transactional persistence tests pass. Desktop/mobile browser tests cover the signed-out arcade gate, Slither landing, and all four client launches from a fixture-backed lobby. Those launch tests mock identity and room APIs; end-to-end authenticated browser gameplay, sustained match load, and real internet latency remain validation gaps.
