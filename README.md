# CampusVerse — Private College Social Network & Multiplayer Gaming Platform

> **A verified, college-exclusive digital campus combining Reddit-style forums, Discord-style real-time lobbies, browser-based multiplayer gaming, competitive leaderboards, anonymous confessions, interest-based social discovery, and an admin-monitored technical club.**

---

## Table of Contents

1. [Vision & Core Concept](#1-vision--core-concept)
2. [Access Control & Student Verification](#2-access-control--student-verification)
3. [Main Dashboard & Campus Feed](#3-main-dashboard--campus-feed)
4. [Discussion Forums (Reddit-Style Communities)](#4-discussion-forums-reddit-style-communities)
5. [College Corner — Raise a Question](#5-college-corner--raise-a-question)
6. [Anonymous Confessions & Interest-Based Connections](#6-anonymous-confessions--interest-based-connections)
7. [Technical Club & Developer Hub](#7-technical-club--developer-hub)
8. [Student Leaderboard & Badge/Flair System](#8-student-leaderboard--badgeflair-system)
9. [Campus Arcade — Multiplayer Gaming & Common Lobby](#9-campus-arcade--multiplayer-gaming--common-lobby)
10. [Initial Game Collection & Competitive Modes](#10-initial-game-collection--competitive-modes)
11. [Planned System Architecture & Tech Stack](#11-planned-system-architecture--tech-stack)
12. [Future Modules & Extensibility](#12-future-modules--extensibility)
13. [Phased Implementation Roadmap](#13-phased-implementation-roadmap)
14. [Repository Branch & Contributor Rules](#14-repository-branch--contributor-rules)

---

## 1. Vision & Core Concept

Traditional college portals are static and unengaging. **CampusVerse** is designed as a private, high-engagement digital campus accessible exclusively to verified students using the college's official email domain.

It unifies five pillars into one modern, responsive web application (desktop and mobile):

| Pillar | Inspiration | Role on Platform |
| :--- | :--- | :--- |
| **Discussion Forums** | Reddit | Branch/year communities, nested comments, upvotes/downvotes, and smart feed ranking |
| **Real-Time Rooms** | Discord | Live game lobbies, voice/text rooms, player presence, and interest-based group spaces |
| **Campus Arcade** | Gaming Portals | Browser-based 2D & 3D multiplayer games, public/private rooms, tournaments, and rankings |
| **Campus Social** | Social Networks | Student profiles, activity feeds, anonymous confessions, and trait-based friend matching |
| **Academic & Official** | Academic Portals | Verified academic rankings (`Campus Elite – Top 50`) and official College Corner responses |

---

## 2. Access Control & Student Verification

- **Domain-Locked Registration**: Only users with a valid official college email address (e.g., `@college.edu` / `@<domain>`) can register and log in via OTP / magic-link verification.
- **Verified Student Profile**:
  - Academic metadata: **Branch** (IT, Computer Engineering, EXTC, etc.), **Academic Year** (FE / SE / TE / BE), and **Division**.
  - Identity: Display name, profile picture, bio, interest tags, match history, and earned **Flairs & Badges**.
- **Role-Based Access Control (RBAC)**:
  - **Verified Student**: Full access to feeds, forums, College Corner, confessions, matching, and Campus Arcade.
  - **Club / Community Moderator**: Manages community threads and technical club spaces.
  - **Authorized College Representative**: Verified official accounts that respond to College Corner issues and update resolution statuses.
  - **Platform Admin**: Full moderation, tournament bracket control, technical club oversight, and abuse-audit access (including secure backend mapping for anonymous posts).

---

## 3. Main Dashboard & Campus Feed

The dashboard is the central hub for campus activity, designed for fast discovery on both desktop and mobile browsers.

### Landing Page & Header Highlight
- **Top Confession of the Day**: Displayed prominently in the website header and landing page banner to drive daily engagement and retention.

### Feed Capabilities
- **Post Types**: Text posts, image & file attachments, Q&A posts, announcements, and interactive polls.
- **Interactions**: Upvote, downvote, nested comments & replies, save/bookmark, share, and report inappropriate content.
- **Anonymous Posting**: Students can toggle anonymity when posting; public UI hides their identity while the backend securely retains the `author_id` for moderation and abuse prevention.

### Feed Filters & Ranking
- **Scope Filters**:
  - Entire College
  - Branch-wise (IT, Computer Engineering, EXTC, etc.)
  - Academic Year (First, Second, Third, Final Year)
  - Division-wise communities
- **Sorting**: `Trending`, `Latest`, and `Most Upvoted`.
- **Smart Ranking Algorithm**: Combines net vote score with a time-decay factor (hot-ranking) so high-engagement posts rise while newer discussions still get fair visibility instead of being permanently buried.

---

## 4. Discussion Forums (Reddit-Style Communities)

Structured, topic- and cohort-based communities with full Reddit-style mechanics.

### Community Structure
- **Academic & Cohort Communities**: College-Wide, Information Technology, Computer Engineering, Second Year, Third Year, IT Second Year, Division spaces.
- **Interest & Tech Communities**: Hackathon Discussions, Programming & Technology, Competitive Coding, Gaming & Esports.

### Core Forum Features
- Create discussion threads with rich text and attachments.
- **Single-Vote Enforcement**: Each user gets **one vote per post or comment**, with the ability to switch (`upvote ↔ downvote`) or remove their vote.
- Nested comment threads with collapse/expand support.
- Sort by **Newest**, **Trending**, and **Most Popular**; full-text search across discussions; save posts; report posts/comments.
- **Identity & Flairs**: Posts and comments display the author's profile, avatar, and achievement flairs (e.g., `Campus Elite – Top 50`, `Gaming Champion`) unless posted anonymously.

---

## 5. College Corner — Raise a Question

A dedicated civic and administrative feedback hub where students raise campus concerns, questions, and suggestions.

### Example Topics
- Infrastructure & campus utilities (e.g., *"Why is the library Wi-Fi not working?"*)
- Academic schedules (e.g., *"When will examination schedules be released?"*)
- Facility improvements, classroom/lab issues, and college events.

### Workflow & Status Lifecycle
1. Students submit a question (publicly or anonymously).
2. Questions appear in the common **College Corner Feed** where peers upvote, downvote, and discuss.
3. **Authorized College Representatives** post verified official responses and update the issue status:

```
Open  ──▶  Under Review  ──▶  Response Received  ──▶  Resolved
```

### College Corner Leaderboard
- Ranks the **most-supported questions** by upvotes and engagement so high-impact student issues stand out.
- Clearly separates **student popularity** from **verified official college responses**.

---

## 6. Anonymous Confessions & Interest-Based Connections

Designed to boost daily retention and help students build meaningful connections across branches and years.

### Anonymous Confessions & Daily Leaderboard
- Dedicated **Confessions Page** where students share thoughts, shoutouts, and campus stories anonymously.
- Supports **upvotes/downvotes**, comments, and reporting.
- **Confessions Leaderboard**: Ranks top confessions by upvotes; the **#1 Top Confession of the Day** is featured on the landing page and website heading.
- **Safety & Accountability**: Author identity is hidden from all users in the UI but securely logged in the backend for anti-harassment and moderation enforcement.

### Interest-Based Friend & Connection Discovery ("Campus Connect")
- Helps students meet new friends with similar traits, hobbies, music/gaming/tech tastes, and campus interests—naturally creating opportunities for deeper friendships and dating without explicitly branding itself as a dating app.
- **How It Works**:
  - Students select interest tags and personality/trait prompts on their profile.
  - The system surfaces compatible peers or small interest-based groups (2+ students) with shared traits.
  - Mutual opt-in icebreakers and chat rooms allow students to connect comfortably in a verified, college-only environment.

---

## 7. Technical Club & Developer Hub

Built to cultivate a strong engineering and builder culture even when official college support for technical clubs is limited.

- **Admin-Monitored Club Space**: Personally overseen and moderated by the platform founder/admin to maintain high signal and active mentorship.
- **Capabilities**:
  - Technical discussions, coding resources, and peer code reviews.
  - **Project Showcases** & **Hackathon Team Formation** boards.
  - Internal coding challenges, dev-logs, and contributor recognition badges.

---

## 8. Student Leaderboard & Badge/Flair System

A unified recognition engine across academics, community helpfulness, and gaming.

### A. Academic Leaderboard
- Ranks students using verified academic performance across **College-Wide**, **Branch-Wise**, and **Academic-Year** views.
- **Top 50 Recognition**: The top 50 students across the college earn the **`Campus Elite – Top 50`** flair, displayed next to their name across forums, comments, game lobbies, gaming profiles, and leaderboards.

### B. Community Leaderboard
- Ranks students based on **upvotes received**, **helpful/accepted answers**, **quality discussions**, and **positive participation**.
- Uses quality-weighted scoring (e.g., accepted answers and sustained positive ratios) to prevent spam or low-effort engagement farming from inflating ranks.

### C. Gaming Leaderboard
- **Per-Game Leaderboards** + **Overall Gaming Leaderboard**.
- Tracks **Total Wins**, **Matches Played**, **Win Percentage**, **Highest Score**, **Current Rank**, and **Weekly / Monthly** standings.
- High-score holders have their names publicly showcased on the leaderboard with dedicated **game-specific high-score flairs**.

### Reusable Badges & Flairs
| Badge / Flair | Earned By |
| :--- | :--- |
| `Campus Elite – Top 50` | Top 50 verified academic rank across the college |
| `Academic Excellence` | Top performers per branch / academic year |
| `Community Contributor` | High-quality threads and sustained community upvotes |
| `Helpful Student` | High count of accepted / helpful answers |
| `Gaming Champion` | #1 rank or highest score on a game leaderboard |
| `Tournament Winner` | Top 3 podium finish in admin-run knockout competitions |

---

## 9. Campus Arcade — Multiplayer Gaming & Common Lobby

Zero-install, browser-based multiplayer gaming exclusively for verified college students.

### Common Gaming Lobby
All games share a unified lobby interface displaying:
- **Available Games** & **Active Public Rooms** (game, map, mode, current player count / capacity).
- **Live Online Player Count** & **Friends Currently Playing**.
- **Game-Specific Leaderboards** & **Recent Match Results**.
- **Lobby Actions**:
  - **Quick Match**: Instant auto-matchmaking into an active public room.
  - **Create Room**: Configure public or private room, capacity limit, map, and game mode.
  - **Join Room**: Join via room browser or unique **Private Room Code**.
  - **Friend Invitations**: Invite friends directly from profiles or the lobby.

### Room Modes
- **Public Rooms**: Open to any verified student; supports auto-start when minimum players join.
- **Private Rooms**: Unique invite codes, custom player caps, map/mode selection, and host-controlled match start.

---

## 10. Initial Game Collection & Competitive Modes

The initial release includes **5+ real-time multiplayer games** plus **admin-controlled tournament brackets**.

### Core 5+ Multiplayer Games

| # | Game | Genre & Inspiration | Core Mechanics & Features |
| :-: | :--- | :--- | :--- |
| **1** | **Serpent Arena** | *Slither.io*-inspired Survival | Collect orbs to grow, eliminate rivals via head-to-body collisions, last survivor or highest score wins. Snake head displays **player avatar**. Multiple arena sizes/maps & live leaderboard. |
| **2** | **Turf Capture** | *Paper.io*-inspired Territory Control | Expand territory and close loops safely; cut opponents' exposed trails to eliminate them. Largest territory wins. Player-specific colors, **profile picture on character**, multiple maps & live scoreboard. |
| **3** | **SkyStrike 2D** | *Mini Militia*-inspired 2D Shooter | Shared 2D battlefield with jetpack movement and weapon selection. **Free-for-All** & **Team Deathmatch**, K/D tracking, multiple maps, and **player avatars integrated into helmets/faces** (original assets). |
| **4** | **Campus Nitro 3D** | 3D Multiplayer Car Racing | Third-person racing camera, multiple cars & tracks, car customization, physics & multiplayer sync, lap/position tracking, race timer, and **player identity above car/driver**. *(Future: drift mode, time trials, knockout, power-ups)*. |
| **5** | **Tank Wars** | Arena Tank Combat | Tactical tank battles using terrain/obstacles for cover, projectile physics, health & ammo systems, **Free-for-All** & **Team Battles**, multiple tank designs, kill/survival stats, and **player identity on turret/above tank**. *(Future: destructible obstacles)*. |
| **6+** | **Chess & Checkers** | Competitive Strategy | 1v1 ranked matches and automated knockout tournament support. |

### Competition Mode (Automated Knockout Brackets) & Team Play
- **Admin-Triggered Competitions**: For games like **Chess**, **Checkers**, and bracketed arcade events, the admin can start an official competition mode.
- **Automated Bracket Progression**:
  - Winners automatically advance to the next round; losers are eliminated.
  - Brackets continue automatically until the **Top 3 Players** (1st, 2nd, 3rd) are crowned and awarded `Tournament Winner` flairs.
- **Team Participation**: Supports squad/team-based matches (e.g., branch vs. branch, division teams, or friend squads) in SkyStrike 2D, Tank Wars, and team tournaments.

---

## 11. Planned System Architecture & Tech Stack

```mermaid
flowchart TB
    Client["Web Client (Next.js / React + TailwindCSS)"]
    Client -->|"REST / GraphQL"| API["Core API Server (Node.js / NestJS or FastAPI)"]
    Client -->|"WebSockets (Lobby, Chat, 2D/3D Sync)"| Realtime["Multiplayer & Presence Engine (Socket.IO / Colyseus)"]
    Client -->|"Canvas 2D / Phaser / Three.js"| Games["Browser Game Engines"]

    API --> DB[("PostgreSQL — Users, Forums, Leaderboards, Confessions")]
    API --> Cache[("Redis — Sessions, Live Ranks, Room Codes, Rate Limits")]
    API --> Storage[("Object Storage — Avatars, Post Attachments")]
    Realtime --> Cache
    Realtime --> DB
```

### Recommended Stack
- **Frontend**: Next.js (App Router), TypeScript, Tailwind CSS (responsive desktop & mobile UI).
- **Game Rendering**: HTML5 Canvas / Phaser.js (Snake, Territory, 2D Shooter, Tank Wars) & Three.js (3D Car Racing).
- **Backend & Real-Time**: Node.js + TypeScript (NestJS/Express) with **Colyseus** or **Socket.IO** for authoritative multiplayer game loops, lobby presence, and live notifications.
- **Database & Cache**: **PostgreSQL** (relational data, votes, brackets, leaderboards) + **Redis** (live room state, matchmaking queues, hot-feed caching, rate limiting).
- **Auth & Security**: College-domain email verification (OTP/JWT), encrypted backend mapping for anonymous posts, and strict server-side validation for game scores/leaderboards.

---

## 12. Future Modules & Extensibility

The platform is designed modularly so the following features can be plugged in cleanly after the core release:
- Direct Messaging (1-on-1 DMs) & Friend Requests
- Student Clubs & Sub-Communities Directory
- Hackathon Team Formation & Student Project Showcases
- Lost & Found Board
- Student Marketplace (books, calculators, gear)
- College Event Calendar & Campus-wide Polls/Surveys
- Real-Time Push / In-App Notifications
- Inter-Branch Gaming Tournaments & Annual College Gaming Championships

---

## 13. Phased Implementation Roadmap

| Phase | Focus | Key Deliverables |
| :---: | :--- | :--- |
| **Phase 1** | **Foundation & Auth** | College email domain verification, student profiles, RBAC, responsive app shell, header *"Top Confession of the Day"* slot |
| **Phase 2** | **Social & Forums** | Campus Feed (filters + hot ranking), Reddit-style communities, nested comments, single-vote system, College Corner with status workflow |
| **Phase 3** | **Engagement & Club** | Anonymous Confessions + daily leaderboard, Campus Connect trait matching, Admin-monitored Technical Club hub |
| **Phase 4** | **Leaderboards & Flairs** | Academic Top 50 (`Campus Elite`), Community & Gaming leaderboards, global badge/flair rendering |
| **Phase 5** | **Campus Arcade** | Common Gaming Lobby (public/private rooms, room codes, Quick Match), 5+ multiplayer games, Chess/Checkers automated knockout mode |
| **Phase 6** | **Expansion** | DMs, Marketplace, Lost & Found, Event Calendar, Inter-branch championships |

---

## 14. Repository Branch & Contributor Rules

To keep `main` clean and isolate game development:

| Branch / Role | Access & Restrictions |
| :--- | :--- |
| **`main`** | Protected branch. Only repository admin (`Hrishabh7664`) can push directly. Force pushes and branch deletions are blocked. |
| **`games`** | Dedicated branch for Campus Arcade and multiplayer game development. |
| **`priyanshumishra0323`** | Restricted to committing and pushing **only** to the `games` branch. Direct pushes to `main` or creating/pushing to any other branch are disallowed. |
| **Merging to `main`** | All changes from `games` must be submitted via a **Pull Request** and approved by `Hrishabh7664` before merging. |

---

# Campus Arcade: Common Gaming Lobby MVP

The arcade lobby is the first runnable vertical slice of CampusVerse. It coordinates identity, presence, room membership, matchmaking and session handoff. The server does **not** simulate or persist game state; each future game will run on the players' own devices.

## Architecture

```text
Browser (React + Vite static build)
    ï¿½  REST + Socket.IO (same public URL)
    ?
Nginx gateway :8080 ---------------? static web service
    ï¿½ /api/* and /socket.io/*
    ?
Fastify + Socket.IO :3000
    +-- Redis 7: expiring rooms, membership indexes, presence, quick match
    +-- Postgres 16: accounts, sessions, social content and rankings
```

There is one Node server process. The server relays lobby events and RTC signaling; it never handles gameplay packets beyond relaying the future signaling payload.

## Run locally with Docker

1. Copy `.env.example` to `.env`. Generate three independent secrets with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Set JWT_SECRET, POSTGRES_PASSWORD and APP_PASSWORD. For an existing volume keep its current POSTGRES_PASSWORD. Use URL-safe database passwords. Set CDN_HOST to your image host and APP_ORIGINS to the exact comma-separated browser origins, including port.
2. Run `docker compose up -d --build --wait`. The one-shot migrate service runs Drizzle migrations with the database owner. The API connects as campus_app with no schema privileges beyond usage. Run `docker compose run --rm migrate` to reapply grants and pending migrations. For a standalone migration from apps/server run `npm ci`, `npm run build` and `npm run migrate` with the owner DATABASE_URL and APP_PASSWORD set. Give the runtime its own campus_app DATABASE_URL.
3. Open [Gaming](http://localhost:8080/gaming). The existing shell still has its own demo sign-in. Use **Create a new account** in the arcade with a lowercase college address and a password containing a letter and number (8?256 characters). The standalone Slither form uses this same account.

The first migration preserves development identities and UUIDs in users with non-login addresses and null password hashes. The original table remains archived as legacy_arcade_users. Development tokens expire on upgrade. Back up production data before migration.

## Cross-machine testing

Add the LAN origin to `APP_ORIGINS` and set `PUBLIC_URL` in `.env` to the host machine's reachable address, such as `http://192.168.1.10:8080`, then rebuild/restart the stack with `docker compose up --build`. Allow inbound TCP traffic on port 8080 on the host firewall. Devices on the same network should open that address; the web client uses the same public URL for REST and Socket.IO. For an internet test, use a publicly reachable HTTPS URL and configure TLS at the gateway/load balancer.

## Manual acceptance flow

1. Open the lobby in two browser profiles and sign in with two separate college accounts; presence and room lists update over Socket.IO without polling.
2. Create a Slither public room as Arjun. Priya should see the room appear live and join it from the card or with its six-character code.
3. Toggle ready as Priya. Arjun should see the updated badge, start the match, and both clients should reach the Slither arena.
4. Return to the lobby and verify the room is cleaned up. Create a private room and confirm it does not appear in public lists but joins by code.
5. Use Quick Match for Tank Wars from both profiles; the second player should join the first open room.
6. For cross-machine testing, follow the `PUBLIC_URL` instructions above. Check the browser network panel while idle; there should be no periodic REST requests.

## Backend API

Use Node 22 or newer. All paths below have the /api prefix. Send JSON with a 1 MiB maximum. Protected routes take `Authorization: Bearer <accessToken>`. Errors use `{error:{code,message}}`. Treat all returned user text as plain text. Render with text nodes. Media fields accept only HTTPS URLs on CDN_HOST.

- Auth supports POST /auth/register with {email,password,displayName?}, /auth/login with {email,password}, /auth/refresh, /auth/logout and /auth/change-password with {currentPassword,newPassword}. GET and PATCH /auth/me expose the current account. GET /me keeps the lobby player shape. Registration parses addresses such as arjun.sharma_it_2023@tsdcem.ac.in using the June academic year in India. Passwords use Argon2id. Email ownership verification and OTP are deferred. The verification hook currently permits password accounts.
- Registration and login issue a 15-minute HS256 accessToken (also token for the lobby). Browser requests with Origin get a seven-day Secure HttpOnly SameSite=Strict refresh cookie scoped to /api/auth. Use HTTPS and credentials include, POST {} to refresh and reconnect sockets using the new JWT. Native clients without Origin receive refreshToken in JSON and POST {refreshToken}. Rotation invalidates the previous session. Reuse revokes the family. Password changes revoke every session. Never log credentials. Helmet protects API responses, including frame denial. The game iframe is served by the separate static web container.
- GET/POST /posts uses content, category, optional title, scope, scopeRef, mediaUrls, poll and isAnonymous. GET/DELETE /posts/:id, GET/POST /posts/:id/comments, DELETE /comments/:id and GET /users/:username/posts cover threads. Branch/year are inferred from the account. Division requires a staff-provisioned users.division. Feed sorts include new, top and trending.
- GET/POST /confessions, GET /confessions/top-today and staff DELETE /confessions/:id. The top window starts at India midnight. Five net downvotes hide a confession. GET/POST /college-corner, GET /college-corner/:id and /college-corner/leaderboard, POST /college-corner/:id/respond for officials/admins, PATCH /college-corner/:id/status for author or staff. POST /{posts,comments,confessions,college-corner}/:id/vote with {value:1} or {value:-1}. Repeat to remove. Public contributions affect community scores. Anonymous votes are excluded from those public totals.
- POST /reports accepts {targetType,targetId,reason,details?}. Target types are post, comment, confession and college_corner. Five open reports hide the target. Moderators and admins use GET /moderation/reports?status=open, PATCH /moderation/reports/:id, POST /moderation/posts/:id/hide or /remove and audited GET /moderation/{posts,comments,confessions,college-corner}/:id/author. Assign roles through the database owner.
- GET /users/search?q=prefix (2+ characters, 20 results), GET/POST /friends/requests with {userId}, POST /friends/requests/:id/{accept,decline,cancel}, GET /friends or /friends/online and DELETE /friends/:userId. GET/PATCH /profile/me accepts displayName, bio, profilePictureUrl, gamingAvatarUrl, useGamingAvatar, privacy and interestTags on writes. GET /profile/:username, /friends and /badges subpaths respect privacy. GET /users/:username/stats returns scores, gaming rank and badges.
- GET/POST /conversations with {type,memberIds,name?}, PATCH /conversations/:id, GET/POST /conversations/:id/messages with {content?,mediaUrl?}, POST /conversations/:id/read and /members with {memberIds}, DELETE /conversations/:id/members/:userId. GET /notifications?unreadOnly=true, PATCH /notifications/:id/read and POST /notifications/read-all.
- GET /leaderboards/{academic,community,gaming,gaming/overall}. Academic ranks verified GPA averages, with scope college, branch or year and optional ref. Campus Elite marks the top 50 college-wide. Other boards use all, weekly or monthly with India calendar cutoffs. Gaming accepts gameId. POST /session/result takes {sessionId,gameId,winnerId,players:[{userId,score,rank,stats}]}. Only the original host can submit the exact handoff roster. Unique ranks start at 1. Results are idempotent by session UUID. Points are 100/60/40/10. The server validates participants and ranks, while the host supplies scores.
- GET /health and /games are public. Existing /rooms, /matchmaking/quick and handoff contracts remain. Feed, notifications and message pages return items and nextCursor. URL-encode cursor and carry asOf for feeds. Other lists take offset and limit, capped at 50.
- Socket.IO uses auth.token. Room and RTC events retain their names. Use conversation:join with {conversationId} and message:send with {conversationId,content?,mediaUrl?}. The server checks membership and delivers message:new to current members and notification:new to user rooms. Reconnect after JWT rotation.

## Operations and acceptance

The pool allows 25 connections. Redis holds room:{code}, room:{code}:members, userRoom:{id}, game:{id}:rooms, quickmatch:{id}, presence:users and one-hour handoff:{sessionId}. Keys rl:{digest} implement sliding windows. Login and registration each allow 5/minute/IP and 10/hour/email. fail:{digest} locks after ten consecutive failures for 15 minutes. Votes allow 60/minute/user and messages 45/minute/user/conversation. top:{date} lasts 60 seconds, board:{version}:{digest} lasts 30 seconds and boards:version invalidates results. In-process badge and notification jobs are best effort. The Redis socket adapter is active. Before adding replicas enable sticky routing for polling and load-test the shared database and presence behavior.

Run on a disposable instance. The smoke script creates persistent test accounts, notifications, content and matches. Wait one minute between runs for the IP limits. The extended fixture mode explicitly targets the campuscheck Compose project, seeds extra accounts, sets test roles and adds a verified GPA. Use independent test secrets in apps/server/dist/.env copied from the template, with GATEWAY_PORT=18080 appended.

```sh
npm ci --prefix apps/server
npm ci --prefix apps/web
npm --prefix apps/server run build
npm --prefix apps/server test
# Basic checks against the configured BASE_URL (default localhost:8080)
bash scripts/smoke-test.sh
# Full isolated acceptance run
docker compose --env-file apps/server/dist/.env -p campuscheck up -d --build --wait
node apps/server/tests/smoke.mjs http://127.0.0.1:18080 --fixtures
docker compose --env-file apps/server/dist/.env -p campuscheck exec -T postgres psql -U arcade -d campus_arcade < apps/server/tests/plans.sql
docker compose --env-file apps/server/dist/.env -p campuscheck down
```

The suite checks email rejection, JWT rotation and reuse, anonymous author filtering, votes, privacy, requests, member removal, realtime chat, socket rejection, origin enforcement, room handoff, quick matchmaking, result replay and rankings. Fixture mode also checks privileged access, automatic confession hiding, official replies, Campus Elite and rate limits. Review the six EXPLAIN plans with representative traffic before capacity planning.
