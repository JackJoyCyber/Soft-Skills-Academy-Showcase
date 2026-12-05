// Vercel entry point: every /api/* request is rewritten here (see vercel.json).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleNode } from '../server/http.js';
import { dispatch } from '../server/router.js';

export default function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  return handleNode(req, res, dispatch);
}
