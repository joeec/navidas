import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app.js';
import { JsonStore } from '../store.js';

let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let baseUrl = '';
let tempDir = '';
let storePath = '';
let adminCookie = '';

async function apiFetch(
  pathname: string,
  options: RequestInit & { useAdmin?: boolean } = {}
): Promise<{ status: number; data: Record<string, unknown>; setCookie?: string }> {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (options.useAdmin && adminCookie) {
    headers.set('Cookie', adminCookie);
  }
  const res = await fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const setCookie = res.headers.get('set-cookie') ?? undefined;
  return { status: res.status, data, setCookie };
}

before(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'angelito-test-'));
  storePath = path.join(tempDir, 'store.json');
  const store = new JsonStore(storePath);
  const app = createApp(store);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (tempDir) {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

describe('Angelito Secreto security and core workflow', () => {
  it('blocks unauthenticated access to admin state', async () => {
    const res = await apiFetch('/api/admin/state');
    assert.equal(res.status, 401);
  });

  it('sets up admin password, adds participants with exclusions, draws, and hashes PINs', async () => {
    const setup = await apiFetch('/api/admin/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password: 'admin-secret-123' }),
    });
    assert.equal(setup.status, 200);
    assert.ok(setup.setCookie);
    adminCookie = setup.setCookie.split(';')[0];

    const add = await apiFetch('/api/admin/participants', {
      method: 'POST',
      useAdmin: true,
      body: JSON.stringify({ names: ['María López', 'Carlos Pérez', 'Ana Gómez', 'Luis Díaz'] }),
    });
    assert.equal(add.status, 201);

    const stateBefore = await apiFetch('/api/admin/state', { useAdmin: true });
    const participants = stateBefore.data.participants as Array<{ id: string; name: string }>;
    assert.equal(participants.length, 4);

    // Exclude María from gifting to Carlos
    const maria = participants.find((p) => p.name === 'María López')!;
    const carlos = participants.find((p) => p.name === 'Carlos Pérez')!;
    const patch = await apiFetch(`/api/admin/participants/${maria.id}`, {
      method: 'PATCH',
      useAdmin: true,
      body: JSON.stringify({ excludedIds: [carlos.id] }),
    });
    assert.equal(patch.status, 200);

    // Public reveal before draw should return 409
    const preDraw = await apiFetch('/api/reveal', {
      method: 'POST',
      body: JSON.stringify({ pin: '123456' }),
    });
    assert.equal(preDraw.status, 409);

    // Generate draw
    const draw = await apiFetch('/api/admin/draw', { method: 'POST', useAdmin: true });
    assert.equal(draw.status, 200);

    // Generate PINs (unique 6-digit by default)
    const pinsRes = await apiFetch('/api/admin/pins/generate', {
      method: 'POST',
      useAdmin: true,
      body: JSON.stringify({ length: 6 }),
    });
    assert.equal(pinsRes.status, 200);
    const generated = pinsRes.data.generated as Array<{ id: string; name: string; pin: string }>;
    assert.equal(generated.length, 4);
    assert.equal(new Set(generated.map((g) => g.pin)).size, 4);

    // Verify plaintext PINs are NOT stored in store.json
    const rawStore = await fs.readFile(storePath, 'utf8');
    for (const item of generated) {
      assert.equal(rawStore.includes(`"${item.pin}"`), false);
    }

    // Verify draw respected exclusions and no self-gifting
    const stateAfter = await apiFetch('/api/admin/state', { useAdmin: true });
    const assignments = stateAfter.data.assignments as Array<{
      giverId: string;
      giverName: string;
      receiverId: string;
      receiverName: string;
    }>;
    assert.equal(assignments.length, 4);
    for (const a of assignments) {
      assert.notEqual(a.giverId, a.receiverId);
      if (a.giverId === maria.id) {
        assert.notEqual(a.receiverId, carlos.id);
      }
    }

    // Verify public reveal works with PIN only and returns ONLY own assignment
    const mariaPin = generated.find((g) => g.name === 'María López')!.pin;
    const reveal1 = await apiFetch('/api/reveal', {
      method: 'POST',
      body: JSON.stringify({ pin: ` ${mariaPin} ` }),
    });
    assert.equal(reveal1.status, 200);
    assert.equal(reveal1.data.participantName, 'María López');
    assert.deepEqual(Object.keys(reveal1.data).sort(), [
      'consultCount',
      'firstConsultedAt',
      'participantName',
      'recipientName',
    ]);
    assert.equal(reveal1.data.consultCount, 1);

    // Second reveal returns exact same recipient and increments consultCount
    const reveal2 = await apiFetch('/api/reveal', {
      method: 'POST',
      body: JSON.stringify({ pin: mariaPin }),
    });
    assert.equal(reveal2.status, 200);
    assert.equal(reveal2.data.recipientName, reveal1.data.recipientName);
    assert.equal(reveal2.data.consultCount, 2);
  });

  it('rate-limits wrong PIN attempts and supports temporary pause and permanent close', async () => {
    // Attempt 5 wrong PINs
    for (let i = 0; i < 4; i++) {
      const fail = await apiFetch('/api/reveal', {
        method: 'POST',
        body: JSON.stringify({ pin: '000000' }),
      });
      assert.equal(fail.status, 401);
    }
    const locked = await apiFetch('/api/reveal', {
      method: 'POST',
      body: JSON.stringify({ pin: '000000' }),
    });
    assert.equal(locked.status, 429);

    // Admin unlocks rate limits
    const state = await apiFetch('/api/admin/state', { useAdmin: true });
    assert.equal((state.data.stats as { lockedAttempts: number }).lockedAttempts, 1);

    const unlock = await apiFetch('/api/admin/unlock-all', {
      method: 'POST',
      useAdmin: true,
    });
    assert.equal(unlock.status, 200);

    // Pause public lookup
    const pause = await apiFetch('/api/admin/settings', {
      method: 'PATCH',
      useAdmin: true,
      body: JSON.stringify({ publicLookupEnabled: false }),
    });
    assert.equal(pause.status, 200);

    const pausedReveal = await apiFetch('/api/reveal', {
      method: 'POST',
      body: JSON.stringify({ pin: '000000' }),
    });
    assert.equal(pausedReveal.status, 403);
    assert.equal(pausedReveal.data.code, 'PUBLIC_LOOKUP_DISABLED');

    // Close permanently
    const close = await apiFetch('/api/admin/close', { method: 'POST', useAdmin: true });
    assert.equal(close.status, 200);

    const closedReveal = await apiFetch('/api/reveal', {
      method: 'POST',
      body: JSON.stringify({ pin: '000000' }),
    });
    assert.equal(closedReveal.status, 403);
    assert.equal(closedReveal.data.code, 'DRAW_CLOSED');
  });
});
