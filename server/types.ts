export type DrawStatus = 'draft' | 'active' | 'closed';

export interface Participant {
  id: string;
  name: string;
  normalizedName: string;
  pinHash: string | null;
  pinLookupHash: string | null;
  pinUpdatedAt: string | null;
  excludedIds: string[];
  createdAt: string;
  firstConsultedAt: string | null;
  lastConsultedAt: string | null;
  consultCount: number;
}

export interface Assignment {
  giverId: string;
  receiverId: string;
}

export interface AttemptRecord {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number | null;
}

export interface StoreData {
  version: 1;
  adminPasswordHash: string | null;
  sessionSecret: string;
  pinPepper: string;
  eventTitle: string;
  status: DrawStatus;
  publicLookupEnabled: boolean;
  drawnAt: string | null;
  closedAt: string | null;
  participants: Participant[];
  assignments: Assignment[];
  rateLimits: Record<string, AttemptRecord>;
}

export interface PublicStatusResponse {
  eventTitle: string;
  isDrawn: boolean;
  publicLookupEnabled: boolean;
  isClosed: boolean;
}

export interface RevealResponse {
  participantName: string;
  recipientName: string;
  firstConsultedAt: string;
  consultCount: number;
}

export interface AdminParticipantView {
  id: string;
  name: string;
  hasPin: boolean;
  pinUpdatedAt: string | null;
  excludedIds: string[];
  createdAt: string;
  firstConsultedAt: string | null;
  lastConsultedAt: string | null;
  consultCount: number;
  isLocked: boolean;
  lockedUntil: number | null;
}

export interface AdminAssignmentView {
  giverId: string;
  giverName: string;
  receiverId: string;
  receiverName: string;
  hasConsulted: boolean;
  firstConsultedAt: string | null;
}

export interface AdminStateResponse {
  eventTitle: string;
  status: DrawStatus;
  publicLookupEnabled: boolean;
  drawnAt: string | null;
  closedAt: string | null;
  participants: AdminParticipantView[];
  assignments: AdminAssignmentView[];
  stats: {
    totalParticipants: number;
    withPin: number;
    consulted: number;
    pending: number;
    lockedAttempts: number;
  };
}

export interface GeneratedPinItem {
  id: string;
  name: string;
  pin: string;
}
