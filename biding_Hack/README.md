# Abhinava × HackBid

For full documentation, architecture diagrams, IPL bid slabs, CI/CD workflows, and AWS deployment instructions, see the **[root README.md](../README.md)** and **[DEPLOY_GUIDE.md](./DEPLOY_GUIDE.md)**.

## Quick Docker Start
```bash
docker compose up -d --build
docker compose exec server npm run seed
```
- App: `http://localhost:8080`
- Stage View: `http://localhost:8080/stage`
- Readiness: `http://localhost:8080/api/health/ready`
