import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, JsonStore } from './store.js';

const ADMIN_COOKIE_NAME = 'angelito_admin_token';

function extractAdminToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === ADMIN_COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

function setAdminCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`
  );
}

function clearAdminCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'local';
}

export function createApp(store: JsonStore, distDir?: string) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const asyncHandler =
    (fn: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => {
      Promise.resolve(fn(req, res)).catch(next);
    };

  const requireAdmin = asyncHandler(async (req, _res) => {
    await store.requireAdmin(extractAdminToken(req));
  });

  function withAdmin(fn: (req: Request, res: Response) => Promise<void>) {
    return asyncHandler(async (req, res) => {
      await store.requireAdmin(extractAdminToken(req));
      await fn(req, res);
    });
  }

  // Keep requireAdmin referenced cleanly if needed or unused
  void requireAdmin;

  // --- Public routes (strictly limited data) ---
  app.get(
    '/api/public/status',
    asyncHandler(async (_req, res) => {
      const status = await store.getPublicStatus();
      res.json(status);
    })
  );

  app.post(
    '/api/reveal',
    asyncHandler(async (req, res) => {
      const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
      const result = await store.revealAssignment(pin, getClientIp(req));
      res.json(result);
    })
  );

  // --- Admin auth routes ---
  app.get(
    '/api/admin/auth/status',
    asyncHandler(async (req, res) => {
      const status = await store.getAdminAuthStatus(extractAdminToken(req));
      res.json(status);
    })
  );

  app.post(
    '/api/admin/auth/setup',
    asyncHandler(async (req, res) => {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const token = await store.setupAdminPassword(password);
      setAdminCookie(res, token);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/auth/login',
    asyncHandler(async (req, res) => {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const token = await store.loginAdmin(password, getClientIp(req));
      setAdminCookie(res, token);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/auth/logout',
    asyncHandler(async (_req, res) => {
      clearAdminCookie(res);
      res.json({ ok: true });
    })
  );

  // --- Protected Admin routes ---
  app.get(
    '/api/admin/state',
    withAdmin(async (_req, res) => {
      const state = await store.getAdminState();
      res.json(state);
    })
  );

  app.post(
    '/api/admin/participants',
    withAdmin(async (req, res) => {
      const names: string[] = Array.isArray(req.body?.names)
        ? req.body.names.filter((n: unknown): n is string => typeof n === 'string')
        : typeof req.body?.name === 'string'
          ? [req.body.name]
          : [];
      const result = await store.addParticipants(names);
      res.status(201).json(result);
    })
  );

  app.patch(
    '/api/admin/participants/:id',
    withAdmin(async (req, res) => {
      const id = String(req.params.id);
      const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
      const excludedIds = Array.isArray(req.body?.excludedIds)
        ? req.body.excludedIds.filter((v: unknown): v is string => typeof v === 'string')
        : undefined;
      await store.updateParticipant(id, { name, excludedIds });
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/participants/:id',
    withAdmin(async (req, res) => {
      await store.deleteParticipant(String(req.params.id));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/participants/:id/unlock',
    withAdmin(async (req, res) => {
      await store.unlockParticipant(String(req.params.id));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/unlock-all',
    withAdmin(async (_req, res) => {
      await store.unlockAllRateLimits();
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/draw',
    withAdmin(async (_req, res) => {
      await store.generateDraw();
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/reopen-draft',
    withAdmin(async (_req, res) => {
      await store.reopenDraft();
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/pins/generate',
    withAdmin(async (req, res) => {
      const participantId =
        typeof req.body?.participantId === 'string' ? req.body.participantId : undefined;
      const onlyMissing = Boolean(req.body?.onlyMissing);
      const length: 4 | 6 = req.body?.length === 4 ? 4 : 6;
      const generated = await store.generatePins({ participantId, onlyMissing, length });
      res.json({ generated });
    })
  );

  app.patch(
    '/api/admin/settings',
    withAdmin(async (req, res) => {
      const publicLookupEnabled =
        typeof req.body?.publicLookupEnabled === 'boolean'
          ? req.body.publicLookupEnabled
          : undefined;
      const eventTitle = typeof req.body?.eventTitle === 'string' ? req.body.eventTitle : undefined;
      await store.updateSettings({ publicLookupEnabled, eventTitle });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/close',
    withAdmin(async (_req, res) => {
      await store.closeDrawPermanently();
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/reset',
    withAdmin(async (req, res) => {
      const keepParticipants = req.body?.keepParticipants !== false;
      await store.resetAll(keepParticipants);
      res.json({ ok: true });
    })
  );

  if (distDir && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
        retryAfterSeconds: err.retryAfterSeconds,
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Error interno del servidor.';
    const status = message.includes('exclusiones') || message.includes('al menos') ? 400 : 500;
    res.status(status).json({ error: message });
  });

  return app;
}
