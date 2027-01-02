<div align="center">

# Abhinava × HackBid

**Real-Time IPL-Style Problem Statement Auction Platform**  
Built for **Abhinava** by the **ISTE Student Chapter, VIT Bhimavaram** ([iste.vishnu.edu.in](https://iste.vishnu.edu.in/))

[![CI](https://github.com/sivagnaneswarchittiprolu/Abhinava2k26-BiddingSite/actions/workflows/ci.yml/badge.svg)](https://github.com/sivagnaneswarchittiprolu/Abhinava2k26-BiddingSite/actions/workflows/ci.yml)
[![Live App](https://img.shields.io/badge/Live-65--2--37--145.sslip.io-E5A93C?logo=amazonaws&logoColor=white)](https://65-2-37-145.sslip.io)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=0E0F11)
![MongoDB](https://img.shields.io/badge/MongoDB-7%20Replica%20Set-47A248?logo=mongodb&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4.8-010101?logo=socket.io&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

</div>

### Live Deployment
- **Auction Arena (Participants & Admins):** https://iste.vishnu.edu.in/bidding
- **Auditorium Projector View:** https://iste.vishnu.edu.in/bidding/stage
- **API Readiness Probe:** https://iste.vishnu.edu.in/bidding/api/health/ready

---

## Overview

During **Abhinava**, every participating team claims its hackathon problem statement through a **live, real-time auction**. Instead of static Google Forms or manual spreadsheets, **HackBid** delivers a fast, fair, auditorium-ready bidding arena engineered for **50–70+ teams (~200–280 concurrent participants)**.

- **Single-round auction:** Verified teams start with **`20,000` credits** and must **win at least 2** problem statements (**max 3**, with **min 1 Gold / max 2 Gold**).
- **Structured Active Pool & Reserve Vault:** `315` problem statements synced from the official Google Sheet (`179+ Active Pool` including `15` expanded AI lots + `Reserve Vault` hidden until admin-approved via team request).
- **Inverted base prices:** Harder statements open cheaper (**Gold `500`**, **Silver `1,000`**, **Bronze `1,500`**) so teams can weigh challenge vs. backup cost.
- **Hidden full briefs until won:** During bidding, only the **PS ID, Display Name, Set, Difficulty, Domain, and Base Price** are shown. The full **real-world scenario, research gap, and evaluation baseline** unlock privately on the winning team's **Won** tab.
- **IPL-style tiered bid slabs:** Increments automatically escalate across 6 smooth tiers from `+50` up to `+1,000`.
- **Auctioneer confirmation desk:** When the `15s` timer hits zero, bidding freezes in `AWAITING_CONFIRMATION` until the auctioneer clicks **Confirm Sold**, **Resume (+10s)**, **Undo bid**, or **Mark unsold**.
- **Gavel hammer-drop celebration:** Confirming a sale triggers a synchronized animated hammer drop on the **projector (`/stage`)**, **participant arena**, and **winning team's dashboard**.

---

## Table of Contents

- [Key Features](#key-features)
- [How to Bid (Participant Guide)](#how-to-bid-participant-guide)
- [IPL-Style Bid Increment Slabs](#ipl-style-bid-increment-slabs)
- [Architecture](#architecture)
- [Network Security & Hardening](#network-security--hardening)
- [Quick Start (Local Development)](#quick-start-local-development)
- [Run with Docker Compose](#run-with-docker-compose)
- [Roles & Verification Flow](#roles--verification-flow)
- [Testing & Load Testing](#testing--load-testing)
- [CI/CD & Production Deployment (AWS)](#cicd--production-deployment-aws)
- [Repository Structure](#repository-structure)
- [Hackathon Game-Day Checklist](#hackathon-game-day-checklist)

---

## Key Features

### Auction Engine
- **Atomic MongoDB transactions** protect team purses (`totalBudget`, `spentBudget`, `lockedBudget`) against race conditions and double-charging.
- **15-second lot timer** with **IPL anti-snipe extension** (`8s` floor reset) so contested lots stay exciting without dragging on.
- **Auctioneer confirmation gate** (`AWAITING_CONFIRMATION`) before any lot is finalized as `SOLD`.
- **Auto-Pilot mode** with DB-persisted inter-lot cooldown countdown (`nextLotAt`) and **early auto-close** when all eligible bidders pass or run short on purse.
- **Accelerated Round:** Re-queue all `UNSOLD` lots with an optional percentage discount on their base bid.
- **Undo Last Bid & Re-open Closed Lot (`Reopen`):** Atomic purse refunds, removal from the team's `Won` tab, and full audit logging (`MASTER` role).

### Organizer Studio (Admin Dashboard)
- **Team Registration & Verification Desk:** Register teams directly at check-in, auto-generate passcodes (with one-click copy & CSV export), toggle **Verified / Pending**, reset lost passcodes, or bulk import via CSV. Unverified teams are blocked from both **login** and **bidding**.
- **Google Sheet, PDF & CSV Problem Ingestion:** Sync structured problem statements directly from the official Google Sheet (auto-splitting `ACTIVE` vs. `RESERVE` pools), or import/edit via PDF & CSV with inline domain tags, difficulty levels, inverted base prices, and queue ordering.
- **Reserve Vault Moderation:** Approve or reject team requests for Reserve Vault statements; only approved items move into the live bidding queue (reserve items are stripped from public & `/stage` broadcasts).
- **Visual Slab Editor & Simulator:** Switch between presets or customize every slab and preview the exact bid sequence before locking rules.
- **Role-Based Access Control:** `SUPER_ADMIN` (`MASTER`), `AUCTIONEER`, `DISPLAY` (`STAGE`), and `PARTICIPANT`.
- **Live Ops Telemetry & Safe Exports:** Track online teams, verified counts, bidder eligibility, audit logs, and download **Excel formula-safe** Final Allocations & Bid History CSVs.
- **Privacy & Security Hardening:**
  - **HMAC-SHA256 bidder masking** (`BID-XXXXXX` / `Bidder XXXXXX`) on participant APIs & WebSockets so rival team names, IDs, and pass lists are never exposed (each team sees **"You"** for its own bids/wins; admins & `/stage` retain real names).
  - **Role-scoped Socket.IO broadcasts** ensure locked problem briefs, `sheetUrl`, `onlineTeamIds`, `ignoredTeams`, and raw MongoDB `_id`s are never sent to participants (and no Google Sheet ID is bundled in client JS).
  - **Anti-enumeration & edge hardening:** Uniform `400` error + `10/min/team` rate limit on Reserve Vault requests; Nginx blocks dotfiles and `.map`/`.env`/`.pem`/`.key`/`.sql`/`.bak`/`.log`/`.csv` with `404` (`server_tokens off;`); Caddy strips `Server` and deduplicates security headers; minimal `{"ok":true}` health probes.

### Participant Arena & Auditorium Stage View
- **Matte Broadcast UI:** High-contrast warm charcoal & brass design with **Space Grotesk + Inter + IBM Plex Mono** (`tabular-nums`).
- **Participant Console:** Unified purse strip with segmented progress bar, mandatory pick & reserve guard indicators, linear countdown bar, **`Space` / `B` keyboard shortcut** to bid, mobile sticky bid bar, four side tabs (**Bids**, **Queue**, **Won**, **Request**), sound cues, and automatic state re-sync on Wi-Fi reconnect.
- **Auditorium `/stage` View:** Read-only `16:9` projector display with `Going once / Going twice` urgency cues, live bid ticker, sound effects, and full-screen gavel **SOLD** animation (never leaks Reserve Vault items or locked problem briefs).

---

## How to Bid (Participant Guide)

1. **Log in (email or Team ID · strict 1-team / 1-device rule):** Open https://iste.vishnu.edu.in/bidding and sign in with your verified **Team Leader Email** (lowercase/case-insensitive, `autoCapitalize` off) or **Team ID** and your **Password (Team Name)**. Only **one active login per team** and **one login per device** are allowed — teammates trying to log in elsewhere see a friendly message. If your phone dies or you closed the tab without logging out, visit the ISTE desk to reset your session. Unverified teams must check in at the organizer desk first.
2. **Track your purse & quota:** Your top bar shows your **`20,000`-credit** starting purse split into **Available**, **Locked** (highest live bid), and **Spent**, plus your ownership targets (**2 mandatory / 3 max**, **1 Gold min / 2 Gold max**).
3. **Preview what's live & coming up:** Open the **Queue** tab to search upcoming **Active Pool** statements by ID, name, set, domain, or difficulty (`Gold`, `Silver`, `Bronze`). Only metadata is shown during bidding—full **real-world scenarios, research gaps, and evaluation baselines** unlock on your **Won** tab right after you win.
4. **Place a bid:** When a lot is live, click **Open bid · \<amount\>** (first bid) or **Place bid · \<amount\>**, or press **`Space` / `B`**. Increments scale automatically by the current bid slab. Bids within the last `8s` reset the `15s` timer back to `8s` (anti-snipe protection).
5. **Pass (optional):** If you don't want a lot, click **Pass → Confirm pass** to sit out as a spectator until the next lot. You cannot pass while holding the highest bid.
6. **Watch the final gavel:** When the timer reaches `0s`, bidding pauses in **Pending auctioneer confirmation**. A win is finalized only after the auctioneer confirms the sale and the **SOLD** gavel drops.
7. **Unlock your problem brief:** On winning, the app switches to your **Won** tab and immediately unlocks the full **real-world scenario, research gap, and evaluation baseline**.
8. **Request a Reserve Vault statement:** If you want a statement from the official reference sheet that isn't in the Active Pool, open the **Request** tab, enter its **PS ID** and a short reason, and submit. It enters bidding **only if** an admin approves it.

### Rules to Keep in Mind
- **Inverted base prices:** **Gold `500`** (hardest) · **Silver `1,000`** (moderate) · **Bronze `1,500`** (easiest backup).
- **Mandatory reserve guard (tier-aware):** When bidding on **Gold** first, the app reserves **`1,500` credits** (Bronze base — max cap `18,500`, stopping at `17,550` on the `+1,000` slab) so you can still bid on Gold, Silver, or Bronze for your 2nd pick. When bidding on **Silver or Bronze** first (or while you still owe a mandatory Gold), it reserves **`500` credits** (Gold base — max cap `19,500`).
- **Hard caps:** You cannot bid on a 4th statement, a 3rd Gold statement, or a non-Gold statement in your final slot if you still hold `0` Gold.
- **Cooldown:** A short `350ms` cooldown applies per team between bids to prevent accidental double-taps.

---

## IPL-Style Bid Increment Slabs

Default configuration: **20,000-credit purse · Inverted Base Prices (Gold `500` / Silver `1,000` / Bronze `1,500`) · 15s timer · 8s anti-snipe floor · Win 2–3 PS (min 1 Gold, max 2 Gold)**

| Current Bid Range | Next Increment | Example Sequence |
|-------------------|----------------|------------------|
| **500 – 999** | **+50** | `500 → 550 → … → 950 → 1,000` |
| **1,000 – 2,499** | **+100** | `1,000 → 1,100 → … → 2,400 → 2,500` |
| **2,500 – 4,999** | **+200** | `2,500 → 2,700 → … → 4,800 → 5,000` |
| **5,000 – 9,999** | **+400** | `5,000 → 5,400 → … → 9,600 → 10,000` |
| **10,000 – 14,999** | **+750** | `10,000 → 10,750 → … → 14,500 → 15,000` |
| **15,000+** | **+1,000** | `15,000 → 16,000 → 17,000 → …` |

> Slabs are fully configurable in **Rules & slabs** (including a Compact `1,000`-credit preset).

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients["50-70 Teams + Projector + Admins"]
        P["Participant Console (React)"]
        M["Organizer Studio (React)"]
        D["Stage View /stage (React)"]
    end
    subgraph Proxy["Edge Proxy"]
        C["Caddy (Auto HTTPS + HTTP/3 + WS)"]
        N["Nginx (SPA Static Assets)"]
    end
    subgraph Backend["Application Tier"]
        S["Node.js + Express + Socket.IO"]
        R[("Redis (Optional Scaling Overlay)")]
    end
    DB[("MongoDB 7 Replica Set rs0")]

    P & M & D <-->|HTTPS / WSS| C
    C --> N
    C <--> S
    S <--> DB
    S -.->|multi-replica| R
```

---

## Network Security & Hardening

Defense-in-depth across every network boundary — from the AWS firewall down to individual WebSocket rooms:

```mermaid
flowchart LR
    I["Public Internet<br/>(HTTPS / WSS / HTTP/3)"] -->|TCP 80, TCP/UDP 443 ONLY| SG["AWS Security Group<br/>(TCP 22 CLOSED · 27017 CLOSED · 5000 CLOSED)"]
    SG --> C["Caddy Edge Proxy<br/>(TLS + Let's Encrypt · strips Server)"]
    subgraph Net["Private Docker Bridge Network (No Public Ports)"]
        N["Nginx (server_tokens off)<br/>404 on /.env, /.git, *.map, *.csv"]
        S["Node.js / Express / Socket.IO<br/>(non-root appuser · trust proxy=1)"]
        M[("MongoDB 7 (rs0)<br/>Internal only · no public port")]
    end
    C -->|/api/* & /socket.io/*| S
    C -->|SPA assets| N
    S -->|ACID tx| M
```

| Layer | Control Implemented | File / Location |
| :--- | :--- | :--- |
| **Cloud Firewall (AWS SG)** | Only `tcp/80`, `tcp/443`, and `udp/443` (HTTP/3) open publicly. **MongoDB (`27017`), Node (`5000`), and Nginx (`80`) have zero public ports** (`ports: !reset []`). | [docker-compose.prod.yml](biding_Hack/docker-compose.prod.yml) |
| **SSH & Host Access** | `tcp/22` stays **closed** by default; temporary deploys use short-lived **60s EC2 Instance Connect** keys + `aws sso login` and revoke the rule immediately after. `IMDSv2` enforced (hop limit `2`) + encrypted `gp3` EBS volume. | AWS EC2 / Ops workflow |
| **Transport Encryption (TLS)** | Automatic **HTTPS / WSS** via Caddy + Let's Encrypt (with HSTS `max-age=31536000`). Official domain `https://iste.vishnu.edu.in/bidding` uses a clean **`302` redirect** (no iframe/proxy weakening cookies or WebSockets). | [Caddyfile](biding_Hack/Caddyfile) |
| **Edge & Proxy Hardening** | Caddy deduplicates headers and strips upstream `Server` *(note: Caddy appends its own `Via: 1.1 Caddy`)*. Nginx sets `server_tokens off;` and returns **`404`** for dotfiles (`/.env`, `/.git`), `*.map`, `*.env`, `*.pem`, `*.key`, `*.sql`, `*.bak`, `*.log`, and `*.csv`. | [Caddyfile](biding_Hack/Caddyfile), [client/nginx.conf](biding_Hack/client/nginx.conf) |
| **HTTP Security Headers & CORS** | `helmet()` enables CSP, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and disables `X-Powered-By`. CORS strictly allow-lists `CLIENT_ORIGIN` (`https://${DOMAIN}`) and returns a generic `'Origin not allowed.'` error on rejection. | [server/src/index.js](biding_Hack/server/src/index.js) |
| **Rate Limiting & Anti-Spam** | Campus-Wi-Fi-safe failed-attempt login limits (`250/min/IP` + `12/min/(IP + Team ID)` with `skipSuccessfulRequests: true`), `10/min/team` on `/api/auction/reserve-request`, and **`350ms` per-team WebSocket bid cooldown**. | [auth.js](biding_Hack/server/src/routes/auth.js), [auction.js](biding_Hack/server/src/routes/auction.js), [socket/index.js](biding_Hack/server/src/socket/index.js) |
| **Session & Device Security** | Fail-fast `JWT_SECRET` in production; JWT-verified Socket.IO handshakes; `bcrypt`-hashed passcodes (never returned); `HttpOnly; Secure; SameSite=Lax` device cookie + MongoDB partial unique index enforcing **1 login/team & 1 login/device**. | [middleware/auth.js](biding_Hack/server/src/middleware/auth.js), [models/Team.js](biding_Hack/server/src/models/Team.js) |
| **Zero Data Leakage** | Role-scoped WebSocket rooms (`role:PARTICIPANT` vs `role:ADMIN`/`DISPLAY`), **HMAC-SHA256 bidder masking** (`BID-XXXXXX`), allow-listed `sanitizePublicConfig()` & `sanitizePublicLot()` (strips `sheetUrl`, `onlineTeamIds`, `ignoredTeams`, raw `_id`, and locked briefs), uniform `400` anti-enumeration error on Reserve Vault requests, generic `5xx` error responses, minimal `{"ok":true}` health probes, and zero Sheet IDs in the client JS bundle. | [utils/privacy.js](biding_Hack/server/src/utils/privacy.js), [auctionBroadcaster.js](biding_Hack/server/src/services/auctionBroadcaster.js) |
| **Container Isolation** | Server runs as **non-root `appuser`** inside Alpine Linux with per-container RAM caps (`mongo: 900M`, `server: 512M`, `client: 128M`). | [server/Dockerfile](biding_Hack/server/Dockerfile), [docker-compose.prod.yml](biding_Hack/docker-compose.prod.yml) |

### Quick Security Smoke Checks
```bash
# Health probe returns minimal payload (no DB/service metadata)
curl -s https://65-2-37-145.sslip.io/api/health/ready
# Expected: {"ok":true}

# Sensitive paths & source maps return 404 (not 200 index.html)
for p in /.env /.git/config /assets/test.js.map; do
  echo "$p -> $(curl -s -o /dev/null -w '%{http_code}' https://65-2-37-145.sslip.io$p)"
done

# Unauthenticated API endpoints return 401
curl -s -o /dev/null -w '%{http_code}\n' https://65-2-37-145.sslip.io/api/master/state
curl -s -o /dev/null -w '%{http_code}\n' https://65-2-37-145.sslip.io/api/auction/state
```

### Reporting Security Notes
If you discover a vulnerability or leakage, please report it privately to the **ISTE VITB** organizing team rather than opening a public issue containing exploit details or credentials.

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js 20+**
- **MongoDB 7+** running as a **Replica Set** (`rs0`) for multi-document ACID transactions

### 1. Server
```bash
cd biding_Hack/server
cp .env.example .env      # Set JWT_SECRET, MONGODB_URI, and passcodes
npm install
npm test                  # Run slab & CSV unit tests
npm run seed              # Writes gitignored seed-credentials.csv
npm run dev
```

### 2. Client
```bash
cd biding_Hack/client
npm install
npm run dev
```
Open `http://localhost:5173` (or `http://localhost:5173/stage` for the projector view).

> **Tip (testing only):** Set `SHARED_TEAM_PASSCODE=YOURPASS` when running `npm run seed` to assign the same password to all seeded test teams. Leave it unset for real event day so every team receives a unique random passcode.

---

## Run with Docker Compose

Zero local MongoDB setup required — Compose automatically starts MongoDB 7 as replica set `rs0`.

```bash
cd biding_Hack
docker compose up -d --build
```

Seed accounts inside the running container:
```bash
docker compose exec server npm run seed
```

- **App:** `http://localhost:8080`
- **Stage Projector:** `http://localhost:8080/stage`
- **Readiness Probe:** `http://localhost:8080/api/health/ready`

To test horizontal multi-replica scaling with Redis:
```bash
docker compose -f docker-compose.yml -f docker-compose.scale.yml up -d --build
```

---

## Roles & Verification Flow

| Role | Default ID | Permissions |
|------|------------|-------------|
| `SUPER_ADMIN` | `MASTER` | Full control: rules, slabs, queue, team CRUD, verification, exports |
| `AUCTIONEER` | `AUCTIONEER` | Stage controls, confirmation gavel, undo bid, team registration/check-in |
| `DISPLAY` | `STAGE` | Read-only `/stage` auditorium broadcast view |
| `PARTICIPANT` | `TEAM_XXX` | Bid/pass on live lots once verified (`isVerified: true`) |

- **Email or Team ID logins:** Participant usernames accept either Team Leader emails (stored uppercase, matched case-insensitively with natural lowercase input in the UI) or `TEAM_XXX` IDs.
- **Verification & single-session rules:** Unverified teams receive `403 TEAM_NOT_VERIFIED`. Participant accounts enforce **one active login per team** (`409 TEAM_ALREADY_LOGGED_IN`) and **one active login per device** (`409 DEVICE_ALREADY_LOGGED_IN`, backed by an `HttpOnly` device cookie + client device ID + MongoDB partial unique index). Organizers can force-logout a stuck team anytime via the **Reset session** button in the **Teams** tab (also triggered automatically on passcode reset, unverify, or delete). Admin/Auctioneer/Stage accounts stay flexible for backup laptops and the projector.
- **Campus-Wi-Fi-safe rate limiting:** Login rate limiting counts **failed attempts only** (`250/min/IP` network safety net + `12/min/(IP + Team ID)` brute-force guard), so 50–70 teams can sign in together on shared campus Wi-Fi without hitting `429`. Bids still keep a `350ms` per-team WebSocket cooldown.

---

## Testing & Load Testing

```bash
# Server unit tests (bid slabs, anti-snipe timer, CSV escaping/parsing, ownership rules & sheet parser)
cd biding_Hack/server
npm test

# Syntax verification across all server modules
find src -name '*.js' -print0 | xargs -0 -n1 node --check

# Synthetic 70-team WebSocket load test (uses socket.io-client from client/)
NODE_PATH=../client/node_modules BASE_URL=http://localhost:8080 CREDS_CSV=./seed-credentials.csv npm run loadtest
```

---

## CI/CD & Production Deployment (AWS)

### GitHub Actions Workflows
- **[.github/workflows/ci.yml](.github/workflows/ci.yml)** — Runs on every push and pull request to `main`:
  1. **Server:** `npm ci`, module syntax checks, unit tests.
  2. **Client:** `npm ci`, Vite production build.
  3. **Docker:** Validates `docker-compose.yml`, `docker-compose.prod.yml`, and `docker-compose.scale.yml`, then builds both container images with Buildx cache.
- **[.github/workflows/deploy.yml](.github/workflows/deploy.yml)** — Manual (`workflow_dispatch`) production rollout to EC2 (type `deploy` to confirm). Configure these repository secrets under **Settings → Secrets and variables → Actions**:
  - `EC2_HOST` — Server public IP or hostname
  - `EC2_USER` — SSH user (e.g., `ubuntu`)
  - `EC2_SSH_KEY` — Private SSH key matching the instance

### Least-Cost AWS Deployment Guide
See **[biding_Hack/DEPLOY_GUIDE.md](biding_Hack/DEPLOY_GUIDE.md)** for the full single-VM setup (`t4g.small` Graviton ARM64 in `ap-south-1` / `ap-south-2` + Caddy auto-HTTPS + local MongoDB 7 replica set tuned for 2 GB RAM — **~$0.60–$1.50** for a 3-day event window).

### Capacity Snapshot (`t4g.small` · 2 vCPU · 2 GB RAM)
- **Abhinava target (50–70 teams / 200–280 devices):** Effortless (`<100ms` bid updates).
- **Comfortable single-node ceiling:** ~500–800 concurrent devices.
- **Beyond 800 devices:** Upgrade to `t4g.medium` and enable the `docker-compose.scale.yml` Redis adapter overlay.

---

## Repository Structure

```text
hackbid/
├── .github/workflows/
│   ├── ci.yml                     # Automated tests, build & Docker validation
│   └── deploy.yml                 # Manual EC2 production rollout
├── .gitignore
├── README.md
└── biding_Hack/
    ├── Caddyfile                  # Auto-HTTPS reverse proxy & WebSocket routing
    ├── DEPLOY_GUIDE.md            # Least-cost AWS deployment walkthrough
    ├── docker-compose.yml         # Local full-stack (mongo rs0 + server + client)
    ├── docker-compose.prod.yml    # Production overlay (Caddy + memory caps)
    ├── docker-compose.scale.yml   # Optional Redis adapter overlay
    ├── client/
    │   ├── Dockerfile & nginx.conf
    │   └── src/
    │       ├── components/
    │       │   ├── LoginScreen.jsx
    │       │   ├── ParticipantConsole.jsx
    │       │   ├── MasterDashboard.jsx
    │       │   ├── StageView.jsx
    │       │   ├── SoldHammerOverlay.jsx
    │       │   ├── DifficultyBadge.jsx
    │       │   ├── BrandMark.jsx
    │       │   ├── ErrorBoundary.jsx
    │       │   └── admin/         # StageTab, QueueTab, TeamsTab, RulesSlabsTab, LogsTab
    │       ├── hooks/useServerCountdown.js
    │       └── lib/               # api.js, socket.js, slabs.js, ownership.js, sound.js
    └── server/
        ├── Dockerfile
        ├── tests/                 # Unit tests (bidSlabs, csv, ownershipAndSheet)
        └── src/
            ├── config/db.js
            ├── middleware/auth.js
            ├── models/            # AuctionConfig, Problem, Team, BidLog, AuditLog, ReserveRequest
            ├── routes/            # auth.js, auction.js, master.js
            ├── services/          # auctionTransactions.js, auctionBroadcaster.js
            ├── socket/index.js
            ├── scripts/           # seed.js, syncSheet.js, loadTest.js
            └── utils/             # bidSlabs.js, ownershipRules.js, googleSheetParser.js, privacy.js, csv.js, pdfProblemParser.js
```

---

## Hackathon Game-Day Checklist

- [ ] **T-24h:** Clear test teams, register & verify real Abhinava teams with unique passcodes (do **not** use a shared password live).
- [ ] **T-2h:** Sync final problem statements from Google Sheet (or upload PDF/CSV — non-destructive for `SOLD`/`LIVE`/`UNSOLD` lots), verify Active Pool vs. Reserve Vault counts, `15s` timer, `20,000`-credit purse & 6-tier slabs, click **Lock rules**.
- [ ] **T-15m:** Open `/stage` on the auditorium projector (`STAGE` role) and run 1 throwaway warmup lot.
- [ ] **During event:** Download **Final Allocations CSV** every 10 lots as an offline snapshot.
- [ ] **T+15m:** Export both CSVs + MongoDB dump, then terminate cloud compute to stop billing.

---

<div align="center">
  <sub>Built with care for <strong>Abhinava</strong> · ISTE Student Chapter, Vishnu Institute of Technology, Bhimavaram</sub>
</div>
