import type { IncomingMessage, ServerResponse } from 'http';
import { app, ensureInitialized } from '../backend-node/dist/app';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  await ensureInitialized();
  return app(req as any, res as any);
}
