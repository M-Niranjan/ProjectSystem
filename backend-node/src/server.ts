import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import http from 'http';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { sequelize, connectDB } from './config/database';

import authRoutes from './routes/authRoutes';
import userRoutes from './routes/userRoutes';
import projectRoutes from './routes/projectRoutes';
import taskRoutes from './routes/taskRoutes';
import teamRoutes from './routes/teamRoutes';
import messageRoutes from './routes/messageRoutes';
import chatRoutes from './routes/chatRoutes';
import notificationRoutes from './routes/notificationRoutes';
import reportRoutes from './routes/reportRoutes';
import adminRoutes from './routes/adminRoutes';
import attachmentRoutes from './routes/attachmentRoutes';
import organizationRoutes from './routes/organizationRoutes';
import { errorHandler } from './middleware/errorHandler';
import { FirebaseAdminService } from './config/firebaseAdmin';
import { initSocketServer } from './services/socketService';
import { isOriginAllowed } from './config/cors';
import { securityHeaders, createRateLimiter } from './middleware/security';
import { verifyAuthToken } from './middleware/auth';
import { verifyUploadSignature } from './utils/signedUrls';

import { seedInitialAdmin } from './scripts/seedAdmin';
import { DeletionJobService } from './services/deletionJobService';
import { ensureCommunicationSchema } from './migrations/ensureCommunicationSchema';

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 8080);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error(`Invalid backend PORT: ${process.env.PORT}`);
}
const HOST = process.env.HOST || '127.0.0.1';

// Security headers & CORS restricted to approved origins
app.use(securityHeaders);
app.use(
  cors({
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'X-Organization-Id', 'x-organization-id'],
    maxAge: 600,
  })
);

const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 240,
  keyPrefix: 'api',
  message: 'API rate limit exceeded. Please slow down.',
});
app.use('/api', apiRateLimiter);

app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));

// Serve uploaded files strictly to authenticated users (Authorization header) or short-lived file-scoped HMAC signed URLs
const uploadsDir = path.resolve(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

app.get('/uploads/:filename', async (req, res) => {
  try {
    const rawParam = decodeURIComponent(req.params.filename || '');
    const safeName = path.basename(rawParam);
    if (!safeName || safeName === '.' || safeName === '..' || rawParam !== safeName) {
      return res.status(400).json({ message: 'Invalid filename' });
    }

    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const sigQuery = typeof req.query.sig === 'string' ? req.query.sig.trim() : '';
    const expQuery = typeof req.query.exp === 'string' ? req.query.exp.trim() : '';
    const orgQuery = typeof req.query.org === 'string' ? req.query.org.trim() : 'org_default';

    let isAuthorized = false;
    if (sigQuery && expQuery && verifyUploadSignature(safeName, orgQuery, expQuery, sigQuery)) {
      isAuthorized = true;
    } else if (bearerToken) {
      const verified = await verifyAuthToken(bearerToken);
      if (verified) {
        const userOrg = verified.user?.organizationId || 'org_default';
        if (!req.query.org || String(req.query.org).trim() === userOrg || verified.user?.platformAdmin) {
          isAuthorized = true;
        }
      }
    }

    if (!isAuthorized) {
      return res.status(401).json({ message: 'Valid authorization or signed file URL required to access uploaded files.' });
    }

    const resolvedUploadsDir = path.resolve(uploadsDir);
    const directPath = path.resolve(resolvedUploadsDir, safeName);
    if (!directPath.startsWith(resolvedUploadsDir + path.sep)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    const ext = path.extname(safeName).toLowerCase();
    if (['.html', '.htm', '.svg', '.js', '.mjs', '.xml'].includes(ext)) {
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }

    if (fs.existsSync(directPath) && fs.statSync(directPath).isFile()) {
      return res.sendFile(directPath);
    }
    return res.status(404).json({ message: 'File not found' });
  } catch (err) {
    console.error('Error resolving upload file:', err);
    return res.status(500).json({ message: 'Failed to serve file' });
  }
});

// Register API routes matching exact Java Spring Boot path mappings
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/team', teamRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/logs', adminRoutes);
app.use('/api/attachments', attachmentRoutes);
app.use('/api/organizations', organizationRoutes);

// Health check endpoints
app.get('/', (_req, res) => {
  res.json({ message: 'Project Management Node.js API Backend is active and running', status: 'OK' });
});
app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Centralized error handler
app.use(errorHandler);

// Database sync
const initializeServer = async () => {
  try {
    await connectDB();
    await ensureCommunicationSchema(sequelize);

    // Ensure all remaining model columns exist non-destructively in SQLite tables before index sync
    try {
      const models = sequelize.models;
      for (const [_, model] of Object.entries(models)) {
        if ((model as any).tableName) {
          const tableName = (model as any).tableName;
          const [tables] = await sequelize.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${tableName}';`);
          if (!Array.isArray(tables) || tables.length === 0) continue;
          const [cols] = await sequelize.query(`PRAGMA table_info(${tableName});`);
          const existing = (cols as any[]).map((c: any) => c.name);
          const modelCols = Object.keys((model as any).rawAttributes);
          for (const col of modelCols) {
            if (!existing.includes(col)) {
              try {
                const colDef = col === 'tokenVersion'
                  ? 'INTEGER NOT NULL DEFAULT 0'
                  : col === 'organizationId'
                  ? "TEXT NOT NULL DEFAULT 'org_default'"
                  : 'TEXT';
                await sequelize.query(`ALTER TABLE ${tableName} ADD COLUMN ${col} ${colDef};`);
                console.log(`Non-destructive schema sync: Added missing column ${col} to table ${tableName}`);
              } catch (_alterErr) {}
            }
          }
        }
      }
    } catch (_syncErr) {}

    await sequelize.sync();
    console.info('Database schema initialized successfully.');

    await seedInitialAdmin();
    console.log('Database synced cleanly and initial Admin provisioned.');
    await DeletionJobService.resumePendingJobs();

    const httpServer = http.createServer(app);
    initSocketServer(httpServer);

    httpServer.on('error', (err: any) => {
      if (err?.code === 'EADDRINUSE') {
        console.error(`Port ${PORT} is already in use (EADDRINUSE). Stop the existing backend instance before starting a new one.`);
        process.exit(1);
      }
      console.error('HTTP server error:', err);
    });

    httpServer.listen(PORT, HOST, () => {
      console.info(`Node.js Express + Socket.IO Server running on http://${HOST}:${PORT}`);
    });

    // Run default organization Firestore check asynchronously so slow/offline Firestore never blocks server startup
    FirebaseAdminService.ensureDefaultOrganization().catch((orgErr) => {
      console.warn('Notice: Default organization Firestore check skipped:', (orgErr as any)?.message || orgErr);
    });
  } catch (error) {
    console.error('Failed to initialize server:', error);
  }
};

initializeServer();
