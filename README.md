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
