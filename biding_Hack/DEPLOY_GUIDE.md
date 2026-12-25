# Least-Cost, High-Performance Deployment Guide (Abhinava × ISTE VITB)

For **50–70 teams (~200–280 concurrent WebSocket connections)**, a **single ARM/x86 Docker VM with local MongoDB 7 + Caddy auto-HTTPS** delivers **sub-30ms latency to Bhimavaram**, **<1ms internal DB latency**, zero cold starts, and costs **\$0–\$2 for the entire hackathon week**.

## Best Hosting Options Ranked by Cost / Performance

| Option | Specs | Region | Est. Cost (Event Week) | Why Pick It |
|--------|-------|--------|------------------------|-------------|
| **1. Oracle Cloud Always Free ARM** | 2–4 OCPU, 12–24 GB RAM | Hyderabad (`ap-hyderabad-1`) / Mumbai | **\$0** | Fastest & permanently free if you already have an account. |
| **2. AWS EC2 `t4g.small` (Graviton ARM)** *(Best Paid)* | 2 vCPU, 2 GB RAM | **Hyderabad (`ap-south-2`)** or Mumbai (`ap-south-1`) | **~\$0.60–\$1.50** (for 3 days) or **\$0** w/ student credits | Lowest ping to VITB, predictable burstless WebSockets, delete instance after event! |
| **3. AWS Lightsail 2 GB** | 2 vCPU, 2 GB RAM | Mumbai (`ap-south-1`) | **~\$1.50** (3 days) / \$12/mo | Simplest AWS UI with bundled transfer & static IP. |

> **Avoid for live event day:** Free tiers that *sleep after inactivity* (Render/Railway free) or serverless platforms that don't hold persistent Socket.IO WebSockets (Vercel serverless functions).

---

## Step-by-Step Deploy (Ubuntu 22.04 / 24.04 VM)

### 1. Open Firewall Ports
Allow inbound TCP **`22` (SSH)**, **`80` (HTTP)**, and **`443` (HTTPS)** (plus UDP `443` for HTTP/3). Keep `5000` and `27017` **closed**!

### 2. Point Your Subdomain DNS
Add an **`A` record** pointing `bid.iste.vishnu.edu.in` → your VM's public IPv4 address.

### 3. Install Docker & Clone Repo
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER && newgrp docker

git clone <YOUR_REPO_URL> hackbid
cd hackbid/biding_Hack
```

### 4. Create `.env` (Never Commit!)
```bash
cat > .env <<EOF
DOMAIN=bid.iste.vishnu.edu.in
JWT_SECRET=$(openssl rand -hex 32)
MASTER_PASSCODE=<STRONG_SUPER_ADMIN_PASSCODE>
AUCTIONEER_PASSCODE=<STRONG_AUCTIONEER_PASSCODE>
DISPLAY_PASSCODE=<STRONG_STAGE_PASSCODE>
DEFAULT_TEAM_COUNT=70
DEFAULT_TOTAL_BUDGET=10000
DEFAULT_BASE_BID=500
EOF
```

### 5. Launch Production Stack (Auto-HTTPS via Caddy)
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```
Wait ~20 seconds, then check health:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
curl https://bid.iste.vishnu.edu.in/api/health/ready
```

### 6. Seed Accounts & Verify
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec server npm run seed
```
Then open `https://bid.iste.vishnu.edu.in`:
- Log in as `MASTER` → **Teams & Purses** → Register/verify real Abhinava teams (or upload CSV with `verified=false` and check them in one-by-one at the desk!).
- Go to **Queue & Ingestion** → Upload your problem statement PDF/CSV.
- Go to **Rules & Bid Slabs** → Confirm `10,000` purse, `500` base, slabs `+50 / +100 / +250 / +500 / +1,000`, and click **Lock Rules**.
- Open `https://bid.iste.vishnu.edu.in/stage` on the auditorium projector using the `STAGE` account!

### 7. Post-Event Backup & Cleanup (Save Money!)
1. In Admin **Logs & Exports**, download **Final Allocations CSV** + **Full Bid History CSV**.
2. Back up MongoDB dump:
   ```bash
   docker compose exec mongo mongodump --archive=/tmp/abhinava.gz --gzip
   docker compose cp mongo:/tmp/abhinava.gz ./abhinava-backup.gz
   ```
3. Terminate the EC2/Lightsail instance so billing stops immediately.
