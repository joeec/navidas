export type DrawStatus = 'draft' | 'active' | 'closed';

export interface PublicStatus {
  eventTitle: string;
  isDrawn: boolean;
  publicLookupEnabled: boolean;
  isClosed: boolean;
}

export interface RevealResult {
  participantName: string;
  recipientName: string;
  firstConsultedAt: string;
  consultCount: number;
}

export interface AdminAuthStatus {
  configured: boolean;
  authenticated: boolean;
}

export interface AdminParticipant {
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

export interface AdminAssignment {
  giverId: string;
  giverName: string;
  receiverId: string;
  receiverName: string;
  hasConsulted: boolean;
  firstConsultedAt: string | null;
}

export interface AdminState {
  eventTitle: string;
  status: DrawStatus;
  publicLookupEnabled: boolean;
  drawnAt: string | null;
  closedAt: string | null;
  participants: AdminParticipant[];
  assignments: AdminAssignment[];
  stats: {
    totalParticipants: number;
    withPin: number;
    consulted: number;
    pending: number;
    lockedAttempts: number;
  };
}

export interface GeneratedPin {
  id: string;
  name: string;
  pin: string;
}
