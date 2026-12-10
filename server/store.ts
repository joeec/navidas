import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  cleanDisplayName,
  computePinLookupHash,
  generatePin,
  hashSecret,
  normalizeName,
  signAdminToken,
  verifyAdminToken,
  verifySecret,
} from './crypto.js';
import { generateSecretSantaAssignments } from './draw.js';
import type {
  AdminParticipantView,
  AdminStateResponse,
  AttemptRecord,
  GeneratedPinItem,
  Participant,
  PublicStatusResponse,
  RevealResponse,
  StoreData,
} from './types.js';

const MAX_FAILED_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export class AppError extends Error {
  statusCode: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(statusCode: number, code: string, message: string, retryAfterSeconds?: number) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function createInitialStore(): StoreData {
  return {
    version: 1,
    adminPasswordHash: process.env.ADMIN_PASSWORD ? hashSecret(process.env.ADMIN_PASSWORD) : null,
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    pinPepper: crypto.randomBytes(32).toString('hex'),
    eventTitle: 'Angelito Secreto',
    status: 'draft',
    publicLookupEnabled: true,
    drawnAt: null,
    closedAt: null,
    participants: [],
    assignments: [],
    rateLimits: {},
  };
}

export class JsonStore {
  private readonly filePath: string;
  private data: StoreData | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  private async ensureLoaded(): Promise<StoreData> {
    if (this.data) return this.data;

    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      this.data = {
        ...createInitialStore(),
        ...parsed,
        participants: Array.isArray(parsed.participants)
          ? parsed.participants.map((p) => ({
              ...p,
              pinLookupHash: p.pinLookupHash ?? null,
            }))
          : [],
        assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
        rateLimits: parsed.rateLimits && typeof parsed.rateLimits === 'object' ? parsed.rateLimits : {},
      };
      let dirty = false;
      if (!parsed.pinPepper) {
        dirty = true;
      }
      if (process.env.ADMIN_PASSWORD && !this.data.adminPasswordHash) {
        this.data.adminPasswordHash = hashSecret(process.env.ADMIN_PASSWORD);
        dirty = true;
      }
      if (dirty) {
        await this.persist();
      }
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        this.data = createInitialStore();
        await this.persist();
      } else {
        throw err;
      }
    }

    return this.data;
  }

  private async persist(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 2);
    const tmpPath = `${this.filePath}.tmp`;
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      await fs.writeFile(tmpPath, snapshot, 'utf8');
      await fs.rename(tmpPath, this.filePath);
    });
    await this.writeQueue;
  }

  private cleanupExpiredRateLimits(data: StoreData, now: number): void {
    for (const [key, record] of Object.entries(data.rateLimits)) {
      const expiredLock = record.lockedUntil !== null && record.lockedUntil <= now;
      const expiredWindow = now - record.firstAttemptAt > ATTEMPT_WINDOW_MS && record.lockedUntil === null;
      if (expiredLock || expiredWindow) {
        delete data.rateLimits[key];
      }
    }
  }

  private checkRateLimit(data: StoreData, keys: string[], now: number): void {
    this.cleanupExpiredRateLimits(data, now);
    let maxRemainingMs = 0;
    for (const key of keys) {
      const record = data.rateLimits[key];
      if (record?.lockedUntil && record.lockedUntil > now) {
        maxRemainingMs = Math.max(maxRemainingMs, record.lockedUntil - now);
      }
    }
    if (maxRemainingMs > 0) {
      const retryAfterSeconds = Math.ceil(maxRemainingMs / 1000);
      const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
      throw new AppError(
        429,
        'RATE_LIMITED',
        `Demasiados intentos fallidos. Por seguridad, espera ${minutes} minuto${minutes === 1 ? '' : 's'} antes de volver a intentarlo.`,
        retryAfterSeconds
      );
    }
  }

  private recordFailure(data: StoreData, keys: string[], now: number): number {
    let remainingAttempts = MAX_FAILED_ATTEMPTS;

    for (const key of keys) {
      const existing = data.rateLimits[key];
      let next: AttemptRecord;
      if (!existing || now - existing.firstAttemptAt > ATTEMPT_WINDOW_MS) {
        next = { count: 1, firstAttemptAt: now, lockedUntil: null };
      } else {
        const count = existing.count + 1;
        next = {
          count,
          firstAttemptAt: existing.firstAttemptAt,
          lockedUntil: count >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_DURATION_MS : null,
        };
      }
      data.rateLimits[key] = next;
      remainingAttempts = Math.min(remainingAttempts, Math.max(0, MAX_FAILED_ATTEMPTS - next.count));
    }

    return remainingAttempts;
  }

  private clearRateLimits(data: StoreData, keys: string[]): void {
    for (const key of keys) {
      delete data.rateLimits[key];
    }
  }

  async getPublicStatus(): Promise<PublicStatusResponse> {
    const data = await this.ensureLoaded();
    return {
      eventTitle: data.eventTitle,
      isDrawn: data.status !== 'draft' && data.assignments.length > 0,
      publicLookupEnabled: data.publicLookupEnabled,
      isClosed: data.status === 'closed',
    };
  }

  async revealAssignment(rawPin: string, clientIp: string): Promise<RevealResponse> {
    const data = await this.ensureLoaded();
    const now = Date.now();
    const pin = rawPin.trim();

    if (!pin) {
      throw new AppError(400, 'INVALID_INPUT', 'Ingresa el PIN personal que te proporcionaron.');
    }

    if (data.status === 'closed') {
      throw new AppError(
        403,
        'DRAW_CLOSED',
        'Este sorteo fue cerrado definitivamente por el administrador.'
      );
    }

    if (data.status === 'draft' || data.assignments.length === 0) {
      throw new AppError(
        409,
        'DRAW_NOT_READY',
        'El sorteo aún no se ha realizado. Consulta más tarde con el administrador.'
      );
    }

    if (!data.publicLookupEnabled) {
      throw new AppError(
        403,
        'PUBLIC_LOOKUP_DISABLED',
        'La consulta pública está desactivada temporalmente por el administrador.'
      );
    }

    const limitKeys = [`reveal:ip:${clientIp}`];
    this.checkRateLimit(data, limitKeys, now);

    const lookupHash = computePinLookupHash(pin, data.pinPepper);
    let participant = data.participants.find(
      (p) => p.pinLookupHash === lookupHash && Boolean(p.pinHash)
    );

    if (!participant) {
      participant = data.participants.find(
        (p) => !p.pinLookupHash && Boolean(p.pinHash) && verifySecret(pin, p.pinHash!)
      );
      if (participant) {
        participant.pinLookupHash = lookupHash;
      }
    }

    const isValid =
      Boolean(participant) &&
      Boolean(participant?.pinHash) &&
      verifySecret(pin, participant!.pinHash!);

    if (!isValid || !participant) {
      const remaining = this.recordFailure(data, limitKeys, now);
      await this.persist();
      if (remaining === 0) {
        throw new AppError(
          429,
          'RATE_LIMITED',
          'Demasiados intentos fallidos. Por seguridad, la consulta se bloqueó durante 15 minutos.',
          Math.ceil(LOCKOUT_DURATION_MS / 1000)
        );
      }
      throw new AppError(
        401,
        'INVALID_CREDENTIALS',
        `PIN incorrecto. Verifica el PIN con el administrador (${remaining} intento${remaining === 1 ? '' : 's'} restante${remaining === 1 ? '' : 's'}).`
      );
    }

    const assignment = data.assignments.find((a) => a.giverId === participant.id);
    if (!assignment) {
      throw new AppError(
        404,
        'ASSIGNMENT_NOT_FOUND',
        'No se encontró una asignación para tu usuario. Contacta al administrador.'
      );
    }

    const receiver = data.participants.find((p) => p.id === assignment.receiverId);
    if (!receiver) {
      throw new AppError(
        500,
        'RECIPIENT_MISSING',
        'Ocurrió un error al recuperar tu asignación. Contacta al administrador.'
      );
    }

    this.clearRateLimits(data, limitKeys);

    const isoNow = new Date(now).toISOString();
    if (!participant.firstConsultedAt) {
      participant.firstConsultedAt = isoNow;
    }
    participant.lastConsultedAt = isoNow;
    participant.consultCount += 1;

    await this.persist();

    return {
      participantName: participant.name,
      recipientName: receiver.name,
      firstConsultedAt: participant.firstConsultedAt,
      consultCount: participant.consultCount,
    };
  }

  async getAdminAuthStatus(token: string | null): Promise<{ configured: boolean; authenticated: boolean }> {
    const data = await this.ensureLoaded();
    const configured = Boolean(data.adminPasswordHash);
    const authenticated = Boolean(token && verifyAdminToken(token, data.sessionSecret));
    return { configured, authenticated };
  }

  async setupAdminPassword(password: string): Promise<string> {
    const data = await this.ensureLoaded();
    if (data.adminPasswordHash) {
      throw new AppError(409, 'ALREADY_CONFIGURED', 'La clave de administrador ya está configurada.');
    }
    const clean = password.trim();
    if (clean.length < 4) {
      throw new AppError(400, 'WEAK_PASSWORD', 'La clave debe tener al menos 4 caracteres.');
    }
    data.adminPasswordHash = hashSecret(clean);
    await this.persist();
    return signAdminToken(data.sessionSecret);
  }

  async loginAdmin(password: string, clientIp: string): Promise<string> {
    const data = await this.ensureLoaded();
    if (!data.adminPasswordHash) {
      throw new AppError(400, 'NOT_CONFIGURED', 'Configura primero una clave de administrador.');
    }

    const now = Date.now();
    const limitKeys = [`admin:ip:${clientIp}`];
    this.checkRateLimit(data, limitKeys, now);

    if (!verifySecret(password.trim(), data.adminPasswordHash)) {
      const remaining = this.recordFailure(data, limitKeys, now);
      await this.persist();
      if (remaining === 0) {
        throw new AppError(
          429,
          'RATE_LIMITED',
          'Demasiados intentos fallidos. Espera 15 minutos antes de intentar de nuevo.'
        );
      }
      throw new AppError(401, 'INVALID_ADMIN_PASSWORD', 'Clave de administrador incorrecta.');
    }

    this.clearRateLimits(data, limitKeys);
    await this.persist();
    return signAdminToken(data.sessionSecret);
  }

  async requireAdmin(token: string | null): Promise<void> {
    const data = await this.ensureLoaded();
    if (!token || !verifyAdminToken(token, data.sessionSecret)) {
      throw new AppError(401, 'UNAUTHORIZED', 'Sesión de administrador requerida o expirada.');
    }
  }

  async getAdminState(): Promise<AdminStateResponse> {
    const data = await this.ensureLoaded();
    const now = Date.now();
    this.cleanupExpiredRateLimits(data, now);

    const byId = new Map(data.participants.map((p) => [p.id, p]));

    const participants: AdminParticipantView[] = data.participants.map((p) => {
      const lockRecord = data.rateLimits[`reveal:name:${p.normalizedName}`];
      const isLocked = Boolean(lockRecord?.lockedUntil && lockRecord.lockedUntil > now);
      return {
        id: p.id,
        name: p.name,
        hasPin: Boolean(p.pinHash),
        pinUpdatedAt: p.pinUpdatedAt,
        excludedIds: p.excludedIds,
        createdAt: p.createdAt,
        firstConsultedAt: p.firstConsultedAt,
        lastConsultedAt: p.lastConsultedAt,
        consultCount: p.consultCount,
        isLocked,
        lockedUntil: isLocked ? lockRecord!.lockedUntil : null,
      };
    });

    const assignments = data.assignments
      .map((a) => {
        const giver = byId.get(a.giverId);
        const receiver = byId.get(a.receiverId);
        if (!giver || !receiver) return null;
        return {
          giverId: giver.id,
          giverName: giver.name,
          receiverId: receiver.id,
          receiverName: receiver.name,
          hasConsulted: giver.consultCount > 0,
          firstConsultedAt: giver.firstConsultedAt,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const consulted = participants.filter((p) => p.consultCount > 0).length;
    const lockedAttempts = Object.entries(data.rateLimits).filter(
      ([key, record]) => key.startsWith('reveal:') && record.lockedUntil && record.lockedUntil > now
    ).length;

    return {
      eventTitle: data.eventTitle,
      status: data.status,
      publicLookupEnabled: data.publicLookupEnabled,
      drawnAt: data.drawnAt,
      closedAt: data.closedAt,
      participants,
      assignments,
      stats: {
        totalParticipants: participants.length,
        withPin: participants.filter((p) => p.hasPin).length,
        consulted,
        pending: participants.length - consulted,
        lockedAttempts,
      },
    };
  }

  async addParticipants(rawNames: string[]): Promise<{ added: AdminParticipantView[]; skipped: string[] }> {
    const data = await this.ensureLoaded();
    if (data.status === 'closed') {
      throw new AppError(403, 'DRAW_CLOSED', 'El sorteo está cerrado definitivamente.');
    }
    if (data.status === 'active') {
      throw new AppError(
        409,
        'DRAW_ACTIVE',
        'El sorteo ya está activo. Vuelve a modo borrador o reinicia el sorteo para agregar participantes.'
      );
    }

    const existingNormalized = new Set(data.participants.map((p) => p.normalizedName));
    const added: Participant[] = [];
    const skipped: string[] = [];
    const isoNow = new Date().toISOString();

    for (const raw of rawNames) {
      const name = cleanDisplayName(raw);
      if (!name) continue;
      const normalized = normalizeName(name);
      if (existingNormalized.has(normalized)) {
        skipped.push(name);
        continue;
      }
      existingNormalized.add(normalized);
      const participant: Participant = {
        id: crypto.randomUUID(),
        name,
        normalizedName: normalized,
        pinHash: null,
        pinLookupHash: null,
        pinUpdatedAt: null,
        excludedIds: [],
        createdAt: isoNow,
        firstConsultedAt: null,
        lastConsultedAt: null,
        consultCount: 0,
      };
      data.participants.push(participant);
      added.push(participant);
    }

    if (added.length === 0 && skipped.length === 0) {
      throw new AppError(400, 'EMPTY_NAMES', 'Ingresa al menos un nombre válido.');
    }

    await this.persist();

    return {
      added: added.map((p) => ({
        id: p.id,
        name: p.name,
        hasPin: false,
        pinUpdatedAt: null,
        excludedIds: [],
        createdAt: p.createdAt,
        firstConsultedAt: null,
        lastConsultedAt: null,
        consultCount: 0,
        isLocked: false,
        lockedUntil: null,
      })),
      skipped,
    };
  }

  async updateParticipant(
    id: string,
    updates: { name?: string; excludedIds?: string[] }
  ): Promise<void> {
    const data = await this.ensureLoaded();
    if (data.status === 'closed') {
      throw new AppError(403, 'DRAW_CLOSED', 'El sorteo está cerrado definitivamente.');
    }

    const participant = data.participants.find((p) => p.id === id);
    if (!participant) {
      throw new AppError(404, 'NOT_FOUND', 'Participante no encontrado.');
    }

    if (updates.name !== undefined) {
      const cleaned = cleanDisplayName(updates.name);
      if (!cleaned) {
        throw new AppError(400, 'INVALID_NAME', 'El nombre no puede estar vacío.');
      }
      const normalized = normalizeName(cleaned);
      const duplicate = data.participants.find(
        (p) => p.id !== id && p.normalizedName === normalized
      );
      if (duplicate) {
        throw new AppError(409, 'DUPLICATE_NAME', `Ya existe otro participante llamado "${duplicate.name}".`);
      }
      if (data.rateLimits[`reveal:name:${participant.normalizedName}`]) {
        delete data.rateLimits[`reveal:name:${participant.normalizedName}`];
      }
      participant.name = cleaned;
      participant.normalizedName = normalized;
    }

    if (updates.excludedIds !== undefined) {
      if (data.status === 'active') {
        throw new AppError(
          409,
          'DRAW_ACTIVE',
          'Vuelve a modo borrador o regenera el sorteo para cambiar exclusiones.'
        );
      }
      const validIds = new Set(data.participants.map((p) => p.id));
      participant.excludedIds = Array.from(
        new Set(updates.excludedIds.filter((eid) => eid !== id && validIds.has(eid)))
      );
    }

    await this.persist();
  }

  async deleteParticipant(id: string): Promise<void> {
    const data = await this.ensureLoaded();
    if (data.status === 'closed') {
      throw new AppError(403, 'DRAW_CLOSED', 'El sorteo está cerrado definitivamente.');
    }
    if (data.status === 'active') {
      throw new AppError(
        409,
        'DRAW_ACTIVE',
        'Vuelve a modo borrador para eliminar participantes.'
      );
    }

    const index = data.participants.findIndex((p) => p.id === id);
    if (index === -1) {
      throw new AppError(404, 'NOT_FOUND', 'Participante no encontrado.');
    }

    const [removed] = data.participants.splice(index, 1);
    for (const p of data.participants) {
      p.excludedIds = p.excludedIds.filter((eid) => eid !== id);
    }
    delete data.rateLimits[`reveal:name:${removed.normalizedName}`];
    await this.persist();
  }

  async generateDraw(): Promise<void> {
    const data = await this.ensureLoaded();
    if (data.status === 'closed') {
      throw new AppError(403, 'DRAW_CLOSED', 'El sorteo está cerrado definitivamente.');
    }

    const assignments = generateSecretSantaAssignments(data.participants);
    const isoNow = new Date().toISOString();

    data.assignments = assignments;
    data.status = 'active';
    data.drawnAt = isoNow;

    for (const p of data.participants) {
      p.firstConsultedAt = null;
      p.lastConsultedAt = null;
      p.consultCount = 0;
    }

    await this.persist();
  }

  async reopenDraft(): Promise<void> {
    const data = await this.ensureLoaded();
    if (data.status === 'closed') {
      throw new AppError(403, 'DRAW_CLOSED', 'El sorteo está cerrado definitivamente.');
    }

    data.status = 'draft';
    data.assignments = [];
    data.drawnAt = null;
    for (const p of data.participants) {
      p.firstConsultedAt = null;
      p.lastConsultedAt = null;
      p.consultCount = 0;
    }

    await this.persist();
  }

  async generatePins(options: {
    participantId?: string;
    onlyMissing?: boolean;
    length?: 4 | 6;
  }): Promise<GeneratedPinItem[]> {
    const data = await this.ensureLoaded();
    if (data.status === 'closed') {
      throw new AppError(403, 'DRAW_CLOSED', 'El sorteo está cerrado definitivamente.');
    }

    const pinLength: 4 | 6 = options.length === 4 ? 4 : 6;
    let targets: Participant[];

    if (options.participantId) {
      const target = data.participants.find((p) => p.id === options.participantId);
      if (!target) {
        throw new AppError(404, 'NOT_FOUND', 'Participante no encontrado.');
      }
      targets = [target];
    } else if (options.onlyMissing) {
      targets = data.participants.filter((p) => !p.pinHash);
    } else {
      targets = data.participants;
    }

    if (targets.length === 0) {
      return [];
    }

    const targetIds = new Set(targets.map((t) => t.id));
    const usedLookupHashes = new Set<string>(
      data.participants
        .filter((p) => !targetIds.has(p.id) && Boolean(p.pinLookupHash))
        .map((p) => p.pinLookupHash!)
    );

    const isoNow = new Date().toISOString();
    const generated: GeneratedPinItem[] = [];

    for (const p of targets) {
      let pin = '';
      let lookupHash = '';
      let attempts = 0;

      do {
        pin = generatePin(pinLength);
        lookupHash = computePinLookupHash(pin, data.pinPepper);
        attempts += 1;
        if (attempts > 200) {
          throw new AppError(
            500,
            'PIN_GENERATION_EXHAUSTED',
            'No se pudo generar un PIN único. Intenta usar 6 dígitos.'
          );
        }
      } while (usedLookupHashes.has(lookupHash));

      usedLookupHashes.add(lookupHash);
      p.pinHash = hashSecret(pin);
      p.pinLookupHash = lookupHash;
      p.pinUpdatedAt = isoNow;
      delete data.rateLimits[`reveal:name:${p.normalizedName}`];
      generated.push({ id: p.id, name: p.name, pin });
    }

    await this.persist();
    return generated;
  }

  async unlockAllRateLimits(): Promise<void> {
    const data = await this.ensureLoaded();
    for (const key of Object.keys(data.rateLimits)) {
      if (key.startsWith('reveal:')) {
        delete data.rateLimits[key];
      }
    }
    await this.persist();
  }

  async unlockParticipant(id: string): Promise<void> {
    const data = await this.ensureLoaded();
    const participant = data.participants.find((p) => p.id === id);
    if (!participant) {
      throw new AppError(404, 'NOT_FOUND', 'Participante no encontrado.');
    }
    delete data.rateLimits[`reveal:name:${participant.normalizedName}`];
    for (const key of Object.keys(data.rateLimits)) {
      if (key.startsWith('reveal:ip:')) {
        delete data.rateLimits[key];
      }
    }
    await this.persist();
  }

  async updateSettings(updates: { publicLookupEnabled?: boolean; eventTitle?: string }): Promise<void> {
    const data = await this.ensureLoaded();
    if (data.status === 'closed' && updates.publicLookupEnabled === true) {
      throw new AppError(403, 'DRAW_CLOSED', 'No se puede reactivar un sorteo cerrado definitivamente.');
    }
    if (typeof updates.publicLookupEnabled === 'boolean') {
      data.publicLookupEnabled = updates.publicLookupEnabled;
    }
    if (typeof updates.eventTitle === 'string') {
      const trimmed = cleanDisplayName(updates.eventTitle);
      if (trimmed) {
        data.eventTitle = trimmed;
      }
    }
    await this.persist();
  }

  async closeDrawPermanently(): Promise<void> {
    const data = await this.ensureLoaded();
    if (data.status === 'draft' || data.assignments.length === 0) {
      throw new AppError(400, 'DRAW_NOT_READY', 'No puedes cerrar definitivamente un sorteo que aún no se ha realizado.');
    }
    data.status = 'closed';
    data.publicLookupEnabled = false;
    data.closedAt = new Date().toISOString();
    await this.persist();
  }

  async resetAll(keepParticipants: boolean): Promise<void> {
    const data = await this.ensureLoaded();
    data.status = 'draft';
    data.publicLookupEnabled = true;
    data.drawnAt = null;
    data.closedAt = null;
    data.assignments = [];
    data.rateLimits = {};

    if (keepParticipants) {
      for (const p of data.participants) {
        p.firstConsultedAt = null;
        p.lastConsultedAt = null;
        p.consultCount = 0;
      }
    } else {
      data.participants = [];
    }

    await this.persist();
  }
}
