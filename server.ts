import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server as SocketIOServer } from 'socket.io';
import authRoutes from './src/server/authRoutes.ts';
import adminRoutes from './src/server/adminRoutes.ts';
import attendanceRoutes from './src/server/attendanceRoutes.ts';
import { setSocketServer } from './src/db/audit.ts';
import { resolveBearerToken } from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env['PORT']) || 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  const httpServer = http.createServer(app);

  // Real-time Socket.IO server attached to the same HTTP server (port 3000)
  const allowedAppOrigin = process.env['APP_URL']
    ? process.env['APP_URL'].replace(/\/$/, '')
    : null;
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/$/, '');
        if (
          (allowedAppOrigin && normalized === allowedAppOrigin) ||
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized) ||
          /^https:\/\/[a-z0-9-]+\.(run\.app|aistudio\.google\.com|googleusercontent\.com)$/.test(
            normalized
          )
        ) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed'));
      },
      credentials: false,
    },
  });

  io.use(async (socket, next) => {
    try {
      const token =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : '';
      if (!token) {
        next(new Error('Unauthorized'));
        return;
      }
      const user = await resolveBearerToken(token);
      if (!user) {
        next(new Error('Unauthorized'));
        return;
      }
      socket.data.user = user;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as { id: number; role: string } | undefined;
    if (user) {
      socket.join(`user:${user.id}`);
      socket.join(`role:${user.role}`);
    }
  });

  setSocketServer(io);

  // API Health
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      app: 'AttendEase',
      college: 'Sharadabai Pawar Arts, Commerce and Science College, Shardanagar',
    });
  });

  // Domain API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api', adminRoutes);
  app.use('/api', attendanceRoutes);

  // Safe JSON error handler for unexpected route errors
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('Unhandled server error:', err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;
      const message =
        err instanceof Error && status < 500
          ? err.message
          : 'An unexpected server error occurred.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  );

  // Vite middleware in development, static dist in production
  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`AttendEase server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AttendEase server:', err);
  process.exit(1);
});
