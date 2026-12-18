import http from 'http';
import app, { ensureInitialized } from './app';
import { initSocketServer } from './services/socketService';
import { DeletionJobService } from './services/deletionJobService';

const PORT = Number(process.env.PORT || 8080);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error(`Invalid backend PORT: ${process.env.PORT}`);
}
const HOST = process.env.HOST || '127.0.0.1';

const initializeServer = async () => {
  try {
    await ensureInitialized();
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
  } catch (error) {
    console.error('Failed to initialize server:', error);
  }
};

initializeServer();
