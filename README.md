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
- **Auction Arena (Participants & Admins):** https://65-2-37-145.sslip.io
- **Auditorium Projector View:** https://65-2-37-145.sslip.io/stage
- **API Readiness Probe:** https://65-2-37-145.sslip.io/api/health/ready

---

## Overview

During **Abhinava**, every participating team claims its hackathon problem statement through a **live, real-time auction**. Instead of static Google Forms or manual spreadsheets, **HackBid** delivers a fast, fair, auditorium-ready bidding arena engineered for **50–70+ teams (~200–280 concurrent participants)**.

- **Single-round auction:** Verified teams bid across queued statements and can **win a maximum of 2** problem statements.
- **IPL-style tiered bid slabs:** Increments automatically escalate with the price so bidding stays sharp and fast.
- **Auctioneer confirmation desk:** When the `15s` timer hits zero, bidding freezes in `AWAITING_CONFIRMATION` until the auctioneer clicks **Confirm Sold**, **Resume (+10s)**, **Undo bid**, or **Mark unsold**.
- **Gavel hammer-drop celebration:** Confirming a sale triggers a synchronized animated hammer drop on the **projector (`/stage`)**, **participant arena**, and **winning team's dashboard**.

---

## Table of Contents

- [Key Features](#key-features)
- [IPL-Style Bid Increment Slabs](#ipl-style-bid-increment-slabs)
- [Architecture](#architecture)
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
- **Undo Last Bid & Re-open Closed Lot** with instant atomic purse refunds and full audit logging.

### Organizer Studio (Admin Dashboard)
- **Team Registration & Verification Desk:** Register teams directly at check-in, auto-generate passcodes (with one-click copy & CSV export), toggle **Verified / Pending**, reset lost passcodes, or bulk import via CSV. Unverified teams are blocked from both **login** and **bidding**.
- **PDF & CSV Problem Ingestion:** Preview, edit inline, tag by domain, set custom per-lot base bids, and reorder the queue.
- **Visual Slab Editor & Simulator:** Switch between presets or customize every slab and preview the exact bid sequence before locking rules.
- **Role-Based Access Control:** `SUPER_ADMIN` (`MASTER`), `AUCTIONEER`, `DISPLAY` (`STAGE`), and `PARTICIPANT`.
- **Live Ops Telemetry & Safe Exports:** Track online teams, verified counts, bidder eligibility, audit logs, and download **Excel formula-safe** Final Allocations & Bid History CSVs.

### Participant Arena & Auditorium Stage View
- **Matte Broadcast UI:** High-contrast warm charcoal & brass design with **Space Grotesk + Inter + IBM Plex Mono** (`tabular-nums`).
- **Participant Console:** Unified purse strip with segmented progress bar, linear countdown bar, **`Space` / `B` keyboard shortcut** to bid, mobile sticky bid bar, searchable queue tab, sound cues, and automatic state re-sync on Wi-Fi reconnect.
- **Auditorium `/stage` View:** Read-only `16:9` projector display with `Going once / Going twice` urgency cues, live bid ticker, sound effects, and full-screen gavel **SOLD** animation.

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

**Verification invariant:** Unverified teams receive `403 TEAM_NOT_VERIFIED` on both `POST /api/auth/login` and bidding/passing actions, and are excluded from eligible-bidder auto-close counts.

---

## Testing & Load Testing

```bash
# Server unit tests (bid slabs, anti-snipe timer, CSV escaping/parsing)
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
    │       │   ├── BrandMark.jsx
    │       │   ├── ErrorBoundary.jsx
    │       │   └── admin/         # StageTab, QueueTab, TeamsTab, RulesSlabsTab, LogsTab
    │       ├── hooks/useServerCountdown.js
    │       └── lib/               # api.js, socket.js, slabs.js, sound.js
    └── server/
        ├── Dockerfile
        ├── tests/                 # Unit tests (bidSlabs, csv)
        └── src/
            ├── config/db.js
            ├── middleware/auth.js
            ├── models/            # AuctionConfig, Problem, Team, BidLog, AuditLog
            ├── routes/            # auth.js, auction.js, master.js
            ├── services/          # auctionTransactions.js, auctionBroadcaster.js
            ├── socket/index.js
            ├── scripts/           # seed.js, loadTest.js
            └── utils/             # bidSlabs.js, csv.js, pdfProblemParser.js
```

---

## Hackathon Game-Day Checklist

- [ ] **T-24h:** Clear test teams, register & verify real Abhinava teams with unique passcodes (do **not** use a shared password live).
- [ ] **T-2h:** Upload final problem statement PDF/CSV, verify `15s` timer & `20,000`-scale slabs, click **Lock rules**.
- [ ] **T-15m:** Open `/stage` on the auditorium projector (`STAGE` role) and run 1 throwaway warmup lot.
- [ ] **During event:** Download **Final Allocations CSV** every 10 lots as an offline snapshot.
- [ ] **T+15m:** Export both CSVs + MongoDB dump, then terminate cloud compute to stop billing.

---

<div align="center">
  <sub>Built with care for <strong>Abhinava</strong> · ISTE Student Chapter, Vishnu Institute of Technology, Bhimavaram</sub>
</div>
