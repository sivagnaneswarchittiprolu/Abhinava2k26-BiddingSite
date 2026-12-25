import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { connectDB, pingDB } from './config/db.js';
import authRoutes from './routes/auth.js';
import masterRoutes from './routes/master.js';
import auctionRoutes from './routes/auction.js';
import { initSocketServer } from './socket/index.js';

const PORT = Number(process.env.PORT || 5000);
const RAW_ORIGINS = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const ALLOWED_ORIGINS = RAW_ORIGINS.split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, '');
    if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(normalized)) {
      return callback(null, true);
    }
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
};

const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/abhinava_hackbid?replicaSet=rs0';

const app = express();
app.set('trust proxy', 1);
const httpServer = http.createServer(app);

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(express.json({ limit: '5mb' }));

// Liveness & readiness probes
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'abhinava-hackbid', timestamp: Date.now() });
});

app.get('/api/health/ready', async (_req, res) => {
  const dbOk = await pingDB();
  res.status(dbOk ? 200 : 503).json({
    ok: dbOk,
    db: dbOk ? 'connected' : 'disconnected',
    timestamp: Date.now(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/master', masterRoutes);
app.use('/api/auction', auctionRoutes);

// Global error handler (preserves real HTTP status codes)
app.use((err, _req, res, _next) => {
  console.error('[SERVER] Unhandled error:', err);
  const status = err.statusCode || err.status || (err.name === 'MulterError' ? 400 : 500);
  res.status(status).json({ error: err.message || 'Internal server error.' });
});

let ioInstance = null;

async function shutdown(signal) {
  console.log(`[SERVER] Received ${signal}. Shutting down gracefully...`);
  try {
    if (ioInstance?.cleanup) await ioInstance.cleanup();
    await new Promise((resolve) => httpServer.close(resolve));
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('[SERVER] Error during shutdown:', err);
    process.exit(1);
  }
}

async function bootstrap() {
  await connectDB(MONGODB_URI);
  ioInstance = await initSocketServer(httpServer, corsOptions);
  app.set('io', ioInstance);

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  httpServer.listen(PORT, () => {
    console.log(`[SERVER] Abhinava HackBid Server running on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('[SERVER] Fatal startup error:', err);
  process.exit(1);
});
