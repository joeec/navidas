import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  PauseCircle,
  Pencil,
  PlayCircle,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Shuffle,
  Trash2,
  Unlock,
  UserPlus,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { AdminAuthStatus, AdminParticipant, AdminState, GeneratedPin } from '../types';

interface AdminPageProps {
  onGoPublic: () => void;
}

type AdminSection = 'overview' | 'participants' | 'pins' | 'pairs' | 'settings';
type ConsultFilter = 'all' | 'consulted' | 'pending';

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AdminPage({ onGoPublic }: AdminPageProps) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [state, setState] = useState<AdminState | null>(null);
  const [loadingState, setLoadingState] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [section, setSection] = useState<AdminSection>('overview');
  const [consultFilter, setConsultFilter] = useState<ConsultFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [revealPairs, setRevealPairs] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Add participants
  const [singleName, setSingleName] = useState('');
  const [bulkNames, setBulkNames] = useState('');
  const [showBulkBox, setShowBulkBox] = useState(false);

  // Edit exclusions modal
  const [editingParticipant, setEditingParticipant] = useState<AdminParticipant | null>(null);
  const [editName, setEditName] = useState('');
  const [editExclusions, setEditExclusions] = useState<string[]>([]);

  // PIN management (kept only in memory during admin session)
  const [pinLength, setPinLength] = useState<4 | 6>(6);
  const [sessionPins, setSessionPins] = useState<Record<string, GeneratedPin>>({});
  const [copiedPinId, setCopiedPinId] = useState<string | null>(null);
  const [copiedAllPins, setCopiedAllPins] = useState(false);

  const publicUrl = useMemo(() => window.location.origin + '/', []);

  const loadAuth = useCallback(async () => {
    try {
      const status = await api.getAdminAuthStatus();
      setAuthStatus(status);
    } catch {
      setAuthError('No se pudo verificar el acceso de administrador.');
    }
  }, []);

  const loadState = useCallback(async () => {
    setLoadingState(true);
    try {
      const data = await api.getAdminState();
      setState(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
      } else if (err instanceof ApiError) {
        setActionError(err.message);
      }
    } finally {
      setLoadingState(false);
    }
  }, []);

  useEffect(() => {
    void loadAuth();
  }, [loadAuth]);

  useEffect(() => {
    if (authStatus?.authenticated) {
      void loadState();
    }
  }, [authStatus?.authenticated, loadState]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      if (authStatus && !authStatus.configured) {
        await api.setupAdmin(passwordInput);
      } else {
        await api.loginAdmin(passwordInput);
      }
      setPasswordInput('');
      setAuthStatus({ configured: true, authenticated: true });
    } catch (err) {
      setAuthError(err instanceof ApiError ? err.message : 'Error al iniciar sesión.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await api.logoutAdmin();
    setState(null);
    setSessionPins({});
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : null));
  }

  async function runAction(fn: () => Promise<unknown>, successMessage?: string) {
    setActionError(null);
    setActionSuccess(null);
    try {
      await fn();
      await loadState();
      if (successMessage) setActionSuccess(successMessage);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Ocurrió un error.');
    }
  }

  async function handleAddSingle(e: React.FormEvent) {
    e.preventDefault();
    if (!singleName.trim()) return;
    await runAction(async () => {
      const res = await api.addParticipants([singleName]);
      setSingleName('');
      if (res.skipped.length > 0) {
        throw new ApiError(409, `El nombre "${res.skipped[0]}" ya estaba registrado.`);
      }
    }, 'Familiar agregado.');
  }

  async function handleAddBulk(e: React.FormEvent) {
    e.preventDefault();
    const lines = bulkNames
      .split(/\r?\n|,/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    await runAction(async () => {
      const res = await api.addParticipants(lines);
      setBulkNames('');
      setShowBulkBox(false);
      if (res.skipped.length > 0) {
        setActionSuccess(
          `Se agregaron ${res.added.length} participante(s). Omitidos por duplicado: ${res.skipped.join(', ')}.`
        );
      } else {
        setActionSuccess(`Se agregaron ${res.added.length} participante(s).`);
      }
    });
  }

  function openEditModal(participant: AdminParticipant) {
    setEditingParticipant(participant);
    setEditName(participant.name);
    setEditExclusions(participant.excludedIds);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingParticipant) return;
    await runAction(async () => {
      await api.updateParticipant(editingParticipant.id, {
        name: editName,
        excludedIds: state?.status === 'draft' ? editExclusions : undefined,
      });
      setEditingParticipant(null);
    }, 'Participante actualizado.');
  }

  async function handleGeneratePins(options: {
    participantId?: string;
    onlyMissing?: boolean;
    goToPins?: boolean;
  }) {
    setActionError(null);
    setActionSuccess(null);
    try {
      const { generated } = await api.generatePins({
        participantId: options.participantId,
        onlyMissing: options.onlyMissing,
        length: pinLength,
      });
      if (generated.length === 0) {
        setActionSuccess('Todos los participantes ya tenían un PIN asignado.');
        return;
      }
      setSessionPins((prev) => {
        const next = { ...prev };
        for (const item of generated) {
          next[item.id] = item;
        }
        return next;
      });
      await loadState();
      if (options.goToPins !== false) {
        setSection('pins');
      }
      setActionSuccess(`Se generaron ${generated.length} PIN(s) únicos.`);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Error al generar PINs.');
    }
  }

  function getExportablePins(): GeneratedPin[] {
    if (!state) return Object.values(sessionPins);
    return state.participants
      .map((p) => sessionPins[p.id])
      .filter((item): item is GeneratedPin => Boolean(item));
  }

  function downloadFile(filename: string, content: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportCsv() {
    const rows = getExportablePins();
    if (rows.length === 0) return;
    const escapeCsv = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = [
      'Nombre,PIN,Enlace',
      ...rows.map((r) => `${escapeCsv(r.name)},${escapeCsv(r.pin)},${escapeCsv(publicUrl)}`),
    ].join('\n');
    downloadFile('angelito-pins-privados.csv', csv, 'text/csv;charset=utf-8;');
  }

  function handleExportTxt() {
    const rows = getExportablePins();
    if (rows.length === 0) return;
    const text = [
      'LISTA PRIVADA DE PINS - ANGELITO SECRETO',
      `Enlace para participantes: ${publicUrl}`,
      '----------------------------------------',
      ...rows.map((r) => `${r.name}  ->  PIN: ${r.pin}`),
    ].join('\n');
    downloadFile('angelito-pins-privados.txt', text, 'text/plain;charset=utf-8;');
  }

  async function handleCopyAllPins() {
    const rows = getExportablePins();
    if (rows.length === 0) return;
    const text = [
      `Angelito Secreto (${publicUrl})`,
      ...rows.map((r) => `- ${r.name}: ${r.pin}`),
    ].join('\n');
    await navigator.clipboard.writeText(text);
    setCopiedAllPins(true);
    window.setTimeout(() => setCopiedAllPins(false), 1800);
  }

  async function handleCopyInvite(item: GeneratedPin) {
    const msg = `Hola ${item.name}, ya puedes descubrir tu Angelito Secreto.\n1. Abre este enlace: ${publicUrl}\n2. Introduce tu PIN personal: ${item.pin}\nMantén el resultado en secreto.`;
    await navigator.clipboard.writeText(msg);
    setCopiedPinId(item.id);
    window.setTimeout(() => setCopiedPinId(null), 1800);
  }

  async function handleCopyPublicUrl() {
    await navigator.clipboard.writeText(publicUrl);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  }

  // --- Auth Gate ---
  if (!authStatus || !authStatus.authenticated) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm rounded-2xl border border-[#E6DFD5] bg-white p-7 shadow-sm">
          <button
            type="button"
            onClick={onGoPublic}
            className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-[#666B67] hover:text-[#1C2420]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver a la página pública
          </button>

          <div className="mb-6">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#FAF7F2] text-[#B42318]">
              <Lock className="h-5 w-5" />
            </div>
            <h1 className="text-xl font-bold text-[#1C2420]">Panel del Administrador</h1>
            <p className="mt-1 text-xs leading-relaxed text-[#666B67]">
              {authStatus && !authStatus.configured
                ? 'Crea una clave privada para administrar el sorteo.'
                : 'Ingresa tu clave de administrador.'}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4A4F4B]">
                {authStatus && !authStatus.configured
                  ? 'Nueva clave de administrador'
                  : 'Clave de administrador'}
              </label>
              <input
                type="password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Mínimo 4 caracteres"
                required
                autoFocus
                className="w-full rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#1C2420] placeholder:text-[#9A9E9A] focus:border-[#B42318] focus:bg-white focus:outline-none"
              />
            </div>

            {authError && (
              <div className="rounded-xl border border-[#F3C6C3] bg-[#FDF2F2] p-3 text-xs text-[#911B12]">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full rounded-xl bg-[#B42318] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#991B1B] disabled:opacity-60"
            >
              {authLoading
                ? 'Verificando...'
                : authStatus && !authStatus.configured
                  ? 'Crear clave y entrar'
                  : 'Entrar'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const participantsById = new Map((state?.participants ?? []).map((p) => [p.id, p]));
  const filteredParticipants =
    state?.participants.filter((p) => {
      if (consultFilter === 'consulted' && p.consultCount === 0) return false;
      if (consultFilter === 'pending' && p.consultCount > 0) return false;
      if (searchQuery.trim()) {
        return p.name.toLowerCase().includes(searchQuery.trim().toLowerCase());
      }
      return true;
    }) ?? [];

  const exportablePins = getExportablePins();
  const isClosed = state?.status === 'closed';
  const isDraft = state?.status === 'draft';
  const isActive = state?.status === 'active';

  const totalCount = state?.stats.totalParticipants ?? 0;
  const withPinCount = state?.stats.withPin ?? 0;
  const consultedCount = state?.stats.consulted ?? 0;
  const pendingCount = state?.stats.pending ?? 0;
  const progressPct = totalCount > 0 ? Math.round((consultedCount / totalCount) * 100) : 0;

  const navItems: Array<{
    id: AdminSection;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: string;
  }> = [
    { id: 'overview', label: 'Resumen', icon: LayoutDashboard },
    {
      id: 'participants',
      label: 'Participantes',
      icon: Users,
      badge: state ? String(totalCount) : undefined,
    },
    {
      id: 'pins',
      label: 'PINs y Envíos',
      icon: KeyRound,
      badge: state ? `${withPinCount}/${totalCount}` : undefined,
    },
    {
      id: 'pairs',
      label: 'Parejas',
      icon: Shuffle,
      badge: state && state.assignments.length > 0 ? String(state.assignments.length) : undefined,
    },
    { id: 'settings', label: 'Control', icon: Settings },
  ];

  const sectionTitle: Record<AdminSection, string> = {
    overview: 'Resumen del sorteo',
    participants: 'Participantes y seguimiento',
    pins: 'PINs individuales y exportación',
    pairs: 'Parejas asignadas',
    settings: 'Control del evento',
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2]">
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[230px_1fr] lg:px-8">
        {/* Sidebar */}
        <aside className="flex flex-col justify-between rounded-2xl border border-[#E6DFD5] bg-white p-4 lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)]">
          <div className="space-y-5">
            <div className="flex items-center gap-2.5 px-1.5 pt-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FDF2F2] text-[#B42318]">
                <Gift className="h-4 w-4" />
              </div>
              <div>
                <p className="font-display text-lg font-bold leading-none text-[#1C2420]">
                  Angelito Secreto
                </p>
                <p className="mt-0.5 text-[11px] text-[#666B67]">Administrador</p>
              </div>
            </div>

            {state && (
              <div className="rounded-xl bg-[#FAF7F2] px-3 py-2 text-xs">
                <span className="text-[#666B67]">Estado: </span>
                <span className="font-semibold text-[#1C2420]">
                  {isClosed
                    ? 'Cerrado'
                    : isActive
                      ? state.publicLookupEnabled
                        ? 'Activo'
                        : 'Pausado'
                      : 'Borrador'}
                </span>
              </div>
            )}

            <nav className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                      active
                        ? 'bg-[#F3EDE3] font-semibold text-[#1C2420]'
                        : 'text-[#666B67] hover:bg-[#FAF7F2] hover:text-[#1C2420]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`h-4 w-4 ${active ? 'text-[#B42318]' : ''}`} />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className="rounded-md bg-white px-1.5 py-0.5 text-[11px] font-semibold text-[#4A4F4B] border border-[#E6DFD5]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="mt-4 hidden space-y-1.5 border-t border-[#EEE8DF] pt-3 lg:block">
            <button
              type="button"
              onClick={onGoPublic}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#4A4F4B] hover:bg-[#FAF7F2]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Página pública
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#B42318] hover:bg-[#FDF2F2]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Cerrar sesión
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 space-y-5">
          {/* Header */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6DFD5] pb-4">
            <h1 className="text-xl font-bold text-[#1C2420]">{sectionTitle[section]}</h1>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyPublicUrl}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD5C9] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C2420] hover:bg-[#F3EDE3]"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-[#1E5631]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedLink ? 'Enlace copiado' : 'Copiar enlace público'}
              </button>

              <button
                type="button"
                onClick={() => void loadState()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD5C9] bg-white px-3 py-1.5 text-xs font-medium text-[#4A4F4B] hover:bg-[#F3EDE3]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingState ? 'animate-spin' : ''}`} />
                Actualizar
              </button>

              <button
                type="button"
                onClick={onGoPublic}
                className="inline-flex items-center gap-1 rounded-xl border border-[#DDD5C9] bg-white px-2.5 py-1.5 text-xs font-medium text-[#4A4F4B] lg:hidden"
              >
                Pública
              </button>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Cerrar sesión"
                className="inline-flex items-center rounded-xl border border-[#F3C6C3] bg-white p-1.5 text-[#B42318] lg:hidden"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </header>

          {/* Alerts */}
          {actionError && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#F3C6C3] bg-[#FDF2F2] px-4 py-2.5 text-xs font-medium text-[#911B12]">
              <span>{actionError}</span>
              <button type="button" onClick={() => setActionError(null)} className="underline">
                Cerrar
              </button>
            </div>
          )}
          {actionSuccess && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#B7DFC2] bg-[#EFF8F1] px-4 py-2.5 text-xs font-medium text-[#1E5631]">
              <span>{actionSuccess}</span>
              <button type="button" onClick={() => setActionSuccess(null)} className="underline">
                Cerrar
              </button>
            </div>
          )}

          {state && state.stats.lockedAttempts > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EBD29B] bg-[#FDF6E9] px-4 py-2.5 text-xs text-[#7A5612]">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                <span>
                  Hay <strong>{state.stats.lockedAttempts}</strong> bloqueo(s) temporal(es) por
                  intentos fallidos.
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  void runAction(
                    () => api.unlockAllAttempts(),
                    'Se desbloquearon los intentos fallidos.'
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg bg-[#1C2420] px-2.5 py-1 text-xs font-semibold text-white"
              >
                <Unlock className="h-3 w-3" />
                Desbloquear
              </button>
            </div>
          )}

          {/* ==================== OVERVIEW ==================== */}
          {section === 'overview' && state && (
            <div className="space-y-5">
              {/* Metrics Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-[#E6DFD5] bg-white p-4">
                  <p className="text-xs text-[#666B67]">Participantes</p>
                  <p className="mt-1 text-2xl font-bold text-[#1C2420]">{totalCount}</p>
                </div>
                <div className="rounded-2xl border border-[#E6DFD5] bg-white p-4">
                  <p className="text-xs text-[#666B67]">Con PIN asignado</p>
                  <p className="mt-1 text-2xl font-bold text-[#1C2420]">
                    {withPinCount}
                    <span className="text-sm font-normal text-[#848985]">/{totalCount}</span>
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E6DFD5] bg-white p-4">
                  <p className="text-xs text-[#666B67]">Ya descubrieron</p>
                  <p className="mt-1 text-2xl font-bold text-[#1E5631]">{consultedCount}</p>
                </div>
                <div className="rounded-2xl border border-[#E6DFD5] bg-white p-4">
                  <p className="text-xs text-[#666B67]">Pendientes</p>
                  <p className="mt-1 text-2xl font-bold text-[#B42318]">{pendingCount}</p>
                </div>
              </div>

              {/* Progress + Public Link */}
              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-2xl border border-[#E6DFD5] bg-white p-5 md:col-span-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-[#1C2420]">Progreso de consultas</span>
                    <span className="font-bold text-[#1E5631]">{progressPct}%</span>
                  </div>
                  <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#EFE9DF]">
                    <div
                      className="h-full rounded-full bg-[#1E5631] transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>

                  {/* Guided Steps */}
                  <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setSection('participants')}
                      className="flex items-center justify-between rounded-xl border border-[#EAE3D8] bg-[#FAF7F2] px-3.5 py-2.5 text-left text-xs transition hover:border-[#CFC5B7]"
                    >
                      <span>
                        <strong className="block text-[#1C2420]">1. Registrar familiares</strong>
                        <span className="text-[#666B67]">{totalCount} registrado(s)</span>
                      </span>
                      {totalCount >= 2 ? (
                        <CheckCircle2 className="h-4 w-4 text-[#1E5631]" />
                      ) : (
                        <ArrowRight className="h-4 w-4 text-[#666B67]" />
                      )}
                    </button>

                    {!isClosed && withPinCount < totalCount ? (
                      <button
                        type="button"
                        disabled={totalCount === 0}
                        onClick={() =>
                          void handleGeneratePins({ onlyMissing: true, goToPins: true })
                        }
                        className="flex items-center justify-between rounded-xl border border-[#EAE3D8] bg-[#FAF7F2] px-3.5 py-2.5 text-left text-xs transition hover:border-[#CFC5B7] disabled:opacity-50"
                      >
                        <span>
                          <strong className="block text-[#1C2420]">2. Generar PINs</strong>
                          <span className="text-[#B42318]">Generar {totalCount - withPinCount} faltante(s)</span>
                        </span>
                        <KeyRound className="h-4 w-4 text-[#B42318]" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSection('pins')}
                        className="flex items-center justify-between rounded-xl border border-[#EAE3D8] bg-[#FAF7F2] px-3.5 py-2.5 text-left text-xs transition hover:border-[#CFC5B7]"
                      >
                        <span>
                          <strong className="block text-[#1C2420]">2. PINs generados</strong>
                          <span className="text-[#666B67]">Ver o exportar</span>
                        </span>
                        <CheckCircle2 className="h-4 w-4 text-[#1E5631]" />
                      </button>
                    )}

                    {isDraft ? (
                      <button
                        type="button"
                        disabled={totalCount < 2}
                        onClick={() =>
                          void runAction(() => api.runDraw(), '¡Sorteo realizado correctamente!')
                        }
                        className="flex items-center justify-between rounded-xl bg-[#B42318] px-3.5 py-2.5 text-left text-xs text-white transition hover:bg-[#991B1B] disabled:opacity-50"
                      >
                        <span>
                          <strong className="block">3. Generar sorteo</strong>
                          <span className="text-white/80">Emparejar participantes</span>
                        </span>
                        <Shuffle className="h-4 w-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSection('pairs')}
                        className="flex items-center justify-between rounded-xl border border-[#EAE3D8] bg-[#FAF7F2] px-3.5 py-2.5 text-left text-xs transition hover:border-[#CFC5B7]"
                      >
                        <span>
                          <strong className="block text-[#1C2420]">3. Sorteo realizado</strong>
                          <span className="text-[#666B67]">Ver parejas privadas</span>
                        </span>
                        <CheckCircle2 className="h-4 w-4 text-[#1E5631]" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSection('settings')}
                      className="flex items-center justify-between rounded-xl border border-[#EAE3D8] bg-[#FAF7F2] px-3.5 py-2.5 text-left text-xs transition hover:border-[#CFC5B7]"
                    >
                      <span>
                        <strong className="block text-[#1C2420]">4. Control del enlace</strong>
                        <span className="text-[#666B67]">
                          {isClosed
                            ? 'Cerrado definitivamente'
                            : state.publicLookupEnabled
                              ? 'Consulta pública activa'
                              : 'Consulta pausada'}
                        </span>
                      </span>
                      <Settings className="h-4 w-4 text-[#666B67]" />
                    </button>
                  </div>
                </div>

                {/* Public URL Box */}
                <div className="flex flex-col justify-between rounded-2xl border border-[#E6DFD5] bg-white p-5">
                  <div>
                    <h2 className="text-sm font-bold text-[#1C2420]">Enlace único familiar</h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#666B67]">
                      Comparte este enlace con todos. Cada participante solo entra con su PIN.
                    </p>
                    <div className="mt-3 truncate rounded-xl border border-[#EAE3D8] bg-[#FAF7F2] px-3 py-2 font-mono text-xs text-[#1C2420]">
                      {publicUrl}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyPublicUrl}
                    className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#1C2420] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#2E3833]"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedLink ? 'Copiado' : 'Copiar enlace'}
                  </button>
                </div>
              </div>

              {/* Consulted vs Pending Lists */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-[#E6DFD5] bg-white p-5">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-[#1C2420]">
                    <CheckCircle2 className="h-4 w-4 text-[#1E5631]" />
                    Ya descubrieron ({consultedCount})
                  </h3>
                  {consultedCount === 0 ? (
                    <p className="mt-3 text-xs text-[#666B67]">
                      Ningún participante ha entrado todavía.
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-[#F0EAE0]">
                      {state.participants
                        .filter((p) => p.consultCount > 0)
                        .map((p) => (
                          <li
                            key={p.id}
                            className="flex items-center justify-between py-2.5 text-xs"
                          >
                            <span className="font-medium text-[#1C2420]">{p.name}</span>
                            <span className="text-[#666B67]">
                              {formatDateTime(p.firstConsultedAt)} ({p.consultCount}x)
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-2xl border border-[#E6DFD5] bg-white p-5">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-[#1C2420]">
                    <Clock className="h-4 w-4 text-[#B42318]" />
                    Pendientes ({pendingCount})
                  </h3>
                  {pendingCount === 0 ? (
                    <p className="mt-3 text-xs text-[#666B67]">
                      {totalCount === 0
                        ? 'Sin participantes registrados.'
                        : 'Todos los participantes ya consultaron su resultado.'}
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-[#F0EAE0]">
                      {state.participants
                        .filter((p) => p.consultCount === 0)
                        .map((p) => (
                          <li
                            key={p.id}
                            className="flex items-center justify-between py-2.5 text-xs"
                          >
                            <span className="font-medium text-[#1C2420]">{p.name}</span>
                            <span className="text-[#666B67]">
                              {p.hasPin ? 'Con PIN' : 'Sin PIN'}
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ==================== PARTICIPANTS ==================== */}
          {section === 'participants' && state && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[#E6DFD5] bg-white p-5">
                {isDraft ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-[#1C2420]">Agregar familiares</h2>
                      <button
                        type="button"
                        onClick={() => setShowBulkBox((v) => !v)}
                        className="text-xs font-semibold text-[#B42318] hover:underline"
                      >
                        {showBulkBox ? 'Agregar uno por uno' : 'Pegar varios nombres'}
                      </button>
                    </div>

                    {!showBulkBox ? (
                      <form
                        onSubmit={handleAddSingle}
                        className="mt-3 flex flex-col gap-2.5 sm:flex-row"
                      >
                        <input
                          type="text"
                          value={singleName}
                          onChange={(e) => setSingleName(e.target.value)}
                          placeholder="Nombre completo (ej. María López)"
                          className="flex-1 rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#1C2420] placeholder:text-[#9A9E9A] focus:border-[#B42318] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#B42318] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#991B1B]"
                        >
                          <UserPlus className="h-4 w-4" />
                          Agregar
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleAddBulk} className="mt-3 space-y-2.5">
                        <textarea
                          rows={4}
                          value={bulkNames}
                          onChange={(e) => setBulkNames(e.target.value)}
                          placeholder={'Un nombre por línea:\nMaría López\nCarlos Pérez\nAna Gómez'}
                          className="w-full rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] p-3 text-sm text-[#1C2420] placeholder:text-[#9A9E9A] focus:border-[#B42318] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#B42318] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#991B1B]"
                        >
                          <UserPlus className="h-4 w-4" />
                          Agregar lista
                        </button>
                      </form>
                    )}
                  </>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-[#666B67]">
                      {isClosed
                        ? 'El sorteo está cerrado definitivamente.'
                        : 'El sorteo está activo. Vuelve a modo borrador si necesitas editar la lista.'}
                    </p>
                    {!isClosed && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              '¿Volver a modo borrador? Se borrarán las parejas actuales para poder editar participantes.'
                            )
                          ) {
                            void runAction(
                              () => api.reopenDraft(),
                              'Lista desbloqueada. Recuerda volver a sortear.'
                            );
                          }
                        }}
                        className="rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] px-3.5 py-2 text-xs font-semibold text-[#1C2420] hover:bg-[#F3EDE3]"
                      >
                        Editar lista (modo borrador)
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[#E6DFD5] bg-white p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 min-w-[180px] max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#848985]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar..."
                      className="w-full rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] py-2 pl-8 pr-3 text-xs text-[#1C2420] placeholder:text-[#9A9E9A] focus:border-[#B42318] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex gap-1 rounded-xl bg-[#FAF7F2] p-1 border border-[#EAE3D8]">
                    {(
                      [
                        { id: 'all', label: `Todos (${totalCount})` },
                        { id: 'consulted', label: `Vistos (${consultedCount})` },
                        { id: 'pending', label: `Pendientes (${pendingCount})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setConsultFilter(f.id)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                          consultFilter === f.id
                            ? 'bg-white font-semibold text-[#1C2420] shadow-xs'
                            : 'text-[#666B67] hover:text-[#1C2420]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredParticipants.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#666B67]">
                    No hay participantes para mostrar.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#EEE8DF] text-[11px] uppercase tracking-wider text-[#848985]">
                          <th className="py-2.5 pr-4 font-semibold">Nombre</th>
                          <th className="py-2.5 pr-4 font-semibold">PIN</th>
                          <th className="py-2.5 pr-4 font-semibold">Consulta</th>
                          <th className="py-2.5 pr-4 font-semibold">Exclusiones</th>
                          <th className="py-2.5 text-right font-semibold">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3EDE3]">
                        {filteredParticipants.map((p) => {
                          const exclusionNames = p.excludedIds
                            .map((id) => participantsById.get(id)?.name)
                            .filter((n): n is string => Boolean(n));
                          const sessionPin = sessionPins[p.id];

                          return (
                            <tr key={p.id} className="hover:bg-[#FAF7F2]/70">
                              <td className="py-3 pr-4 font-semibold text-[#1C2420]">{p.name}</td>
                              <td className="py-3 pr-4">
                                {p.hasPin ? (
                                  <span className="inline-flex items-center rounded-md bg-[#EFF8F1] px-2 py-0.5 font-medium text-[#1E5631]">
                                    {sessionPin ? sessionPin.pin : 'Asignado'}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center rounded-md bg-[#FDF6E9] px-2 py-0.5 font-medium text-[#8A6116]">
                                    Sin PIN
                                  </span>
                                )}
                              </td>
                              <td className="py-3 pr-4 text-[#4A4F4B]">
                                {p.consultCount > 0 ? (
                                  <span>
                                    <strong className="text-[#1E5631]">Visto ({p.consultCount}x)</strong>{' '}
                                    · {formatDateTime(p.firstConsultedAt)}
                                  </span>
                                ) : (
                                  <span className="text-[#848985]">Pendiente</span>
                                )}
                              </td>
                              <td className="py-3 pr-4 text-[#666B67]">
                                {exclusionNames.length > 0 ? exclusionNames.join(', ') : '—'}
                              </td>
                              <td className="py-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  {!isClosed && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleGeneratePins({
                                            participantId: p.id,
                                            goToPins: false,
                                          })
                                        }
                                        className="rounded-lg border border-[#DDD5C9] bg-white px-2.5 py-1 font-medium text-[#1C2420] hover:bg-[#FAF7F2]"
                                      >
                                        {p.hasPin ? 'Nuevo PIN' : 'Crear PIN'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(p)}
                                        title="Editar"
                                        className="rounded-lg border border-[#DDD5C9] bg-white p-1.5 text-[#4A4F4B] hover:bg-[#FAF7F2]"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                    </>
                                  )}
                                  {isDraft && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (window.confirm(`¿Eliminar a ${p.name}?`)) {
                                          void runAction(
                                            () => api.deleteParticipant(p.id),
                                            'Participante eliminado.'
                                          );
                                        }
                                      }}
                                      title="Eliminar"
                                      className="rounded-lg border border-[#F3C6C3] bg-white p-1.5 text-[#B42318] hover:bg-[#FDF2F2]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== PINS & EXPORT ==================== */}
          {section === 'pins' && state && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E6DFD5] bg-white p-5">
                <div>
                  <h2 className="text-sm font-bold text-[#1C2420]">Generación de PINs</h2>
                  <p className="mt-0.5 text-xs text-[#666B67]">
                    Los PINs se guardan hasheados en el servidor. Exporta o copia la lista antes
                    de cerrar sesión.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={pinLength}
                    onChange={(e) => setPinLength(Number(e.target.value) === 4 ? 4 : 6)}
                    disabled={isClosed}
                    className="rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] px-3 py-2 text-xs font-medium text-[#1C2420]"
                  >
                    <option value={6}>6 dígitos</option>
                    <option value={4}>4 dígitos</option>
                  </select>

                  <button
                    type="button"
                    disabled={isClosed || totalCount === 0}
                    onClick={() => void handleGeneratePins({ onlyMissing: true })}
                    className="rounded-xl bg-[#B42318] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50"
                  >
                    Generar faltantes
                  </button>

                  <button
                    type="button"
                    disabled={isClosed || totalCount === 0}
                    onClick={() => {
                      if (
                        window.confirm(
                          '¿Regenerar TODOS los PINs? Los PINs anteriores dejarán de funcionar.'
                        )
                      ) {
                        void handleGeneratePins({ onlyMissing: false });
                      }
                    }}
                    className="rounded-xl border border-[#DDD5C9] bg-white px-3.5 py-2 text-xs font-semibold text-[#1C2420] hover:bg-[#FAF7F2] disabled:opacity-50"
                  >
                    Regenerar todos
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E6DFD5] bg-white p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-[#1C2420]">
                    PINs disponibles en esta sesión ({exportablePins.length})
                  </h3>

                  {exportablePins.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyAllPins()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#1C2420] hover:bg-[#F3EDE3]"
                      >
                        {copiedAllPins ? (
                          <Check className="h-3.5 w-3.5 text-[#1E5631]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedAllPins ? 'Copiado' : 'Copiar lista'}
                      </button>
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD5C9] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C2420] hover:bg-[#FAF7F2]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={handleExportTxt}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD5C9] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C2420] hover:bg-[#FAF7F2]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        TXT
                      </button>
                    </div>
                  )}
                </div>

                {exportablePins.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#666B67]">
                    Usa <strong>Generar faltantes</strong> o <strong>Regenerar todos</strong> para
                    crear los PINs y copiarlos desde aquí.
                  </p>
                ) : (
                  <div className="divide-y divide-[#F0EAE0]">
                    {exportablePins.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="flex items-center gap-4">
                          <span className="min-w-[140px] text-sm font-semibold text-[#1C2420]">
                            {item.name}
                          </span>
                          <span className="rounded-lg bg-[#FAF7F2] px-2.5 py-1 font-mono text-sm font-bold tracking-widest text-[#B42318] border border-[#EAE3D8]">
                            {item.pin}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyInvite(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD5C9] bg-white px-3 py-1.5 text-xs font-medium text-[#1C2420] hover:bg-[#FAF7F2]"
                        >
                          {copiedPinId === item.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#1E5631]" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copiar invitación
                            </>
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== PAIRS ==================== */}
          {section === 'pairs' && state && (
            <div className="rounded-2xl border border-[#E6DFD5] bg-white p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[#1C2420]">Parejas del sorteo</h2>
                  <p className="text-xs text-[#666B67]">
                    Ocultas por defecto para evitar spoilers accidentales.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isClosed && state.assignments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            '¿Regenerar el sorteo? Cambiarán todas las parejas y se reiniciará el registro de consultas.'
                          )
                        ) {
                          void runAction(() => api.runDraw(), 'Sorteo regenerado.');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD5C9] bg-white px-3 py-2 text-xs font-semibold text-[#1C2420] hover:bg-[#FAF7F2]"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      Regenerar sorteo
                    </button>
                  )}

                  {state.assignments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setRevealPairs((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C2420] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2E3833]"
                    >
                      {revealPairs ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          Ocultar parejas
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          Mostrar parejas
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {state.assignments.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-xs text-[#666B67]">Todavía no se ha realizado el sorteo.</p>
                  {isDraft && totalCount >= 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(() => api.runDraw(), '¡Sorteo generado correctamente!')
                      }
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#B42318] px-4 py-2 text-xs font-semibold text-white hover:bg-[#991B1B]"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      Generar sorteo
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#EEE8DF] text-[11px] uppercase tracking-wider text-[#848985]">
                        <th className="py-2.5 pr-4 font-semibold">Quien regala</th>
                        <th className="py-2.5 pr-4 font-semibold">Le regala a</th>
                        <th className="py-2.5 font-semibold">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3EDE3]">
                      {state.assignments.map((a) => (
                        <tr key={a.giverId}>
                          <td className="py-3 pr-4 font-semibold text-[#1C2420]">{a.giverName}</td>
                          <td className="py-3 pr-4 font-bold text-[#B42318]">
                            {revealPairs ? a.receiverName : '••••••••'}
                          </td>
                          <td className="py-3 text-[#666B67]">
                            {a.hasConsulted
                              ? `Consultado (${formatDateTime(a.firstConsultedAt)})`
                              : 'Pendiente'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ==================== SETTINGS ==================== */}
          {section === 'settings' && state && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-[#E6DFD5] bg-white p-5">
                <h2 className="text-sm font-bold text-[#1C2420]">Consulta pública</h2>
                <p className="mt-1 text-xs text-[#666B67]">
                  Pausa temporalmente el acceso o cierra definitivamente el sorteo.
                </p>

                <div className="mt-4 space-y-2.5">
                  {isActive && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () =>
                            api.updateSettings({
                              publicLookupEnabled: !state.publicLookupEnabled,
                            }),
                          state.publicLookupEnabled
                            ? 'Consulta pública pausada.'
                            : 'Consulta pública reactivada.'
                        )
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] px-4 py-2.5 text-xs font-semibold text-[#1C2420] hover:bg-[#F3EDE3]"
                    >
                      {state.publicLookupEnabled ? (
                        <>
                          <PauseCircle className="h-4 w-4" />
                          Desactivar temporalmente la consulta
                        </>
                      ) : (
                        <>
                          <PlayCircle className="h-4 w-4" />
                          Reactivar la consulta pública
                        </>
                      )}
                    </button>
                  )}

                  {!isClosed && isActive && (
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            '¿Cerrar DEFINITIVAMENTE el sorteo? Nadie más podrá consultar su asignación.'
                          )
                        ) {
                          void runAction(() => api.closeDraw(), 'Sorteo cerrado definitivamente.');
                        }
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#B42318] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#991B1B]"
                    >
                      <ShieldAlert className="h-4 w-4" />
                      Cerrar definitivamente el sorteo
                    </button>
                  )}

                  {isClosed && (
                    <p className="rounded-xl bg-[#FDF2F2] p-3 text-xs text-[#911B12]">
                      Cerrado definitivamente el {formatDateTime(state.closedAt)}.
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-[#E6DFD5] bg-white p-5">
                <h2 className="text-sm font-bold text-[#1C2420]">Reiniciar</h2>
                <p className="mt-1 text-xs text-[#666B67]">
                  Prepara un nuevo sorteo manteniendo o limpiando la lista actual.
                </p>

                <div className="mt-4 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          '¿Reiniciar el sorteo conservando los participantes y sus PINs?'
                        )
                      ) {
                        void runAction(
                          () => api.resetEvent(true),
                          'Sorteo reiniciado (se conservaron los participantes).'
                        );
                      }
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#DDD5C9] bg-white px-4 py-2.5 text-xs font-semibold text-[#1C2420] hover:bg-[#FAF7F2]"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Reiniciar sorteo (conservar lista)
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          '¿Borrar TODOS los participantes, PINs y parejas para empezar desde cero?'
                        )
                      ) {
                        setSessionPins({});
                        void runAction(
                          () => api.resetEvent(false),
                          'Evento reiniciado desde cero.'
                        );
                      }
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#F3C6C3] bg-[#FDF2F2] px-4 py-2.5 text-xs font-semibold text-[#B42318] hover:bg-[#FCE6E5]"
                  >
                    <AlertTriangle className="h-4 w-4" />
                    Borrar todo y empezar de cero
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Edit Modal */}
      {editingParticipant && state && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E6DFD5] bg-white p-6 shadow-lg">
            <h3 className="text-base font-bold text-[#1C2420]">Editar participante</h3>
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A4F4B]">
                  Nombre completo
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] px-3.5 py-2 text-sm text-[#1C2420] focus:border-[#B42318] focus:bg-white focus:outline-none"
                />
              </div>

              {isDraft && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A4F4B]">
                    No puede regalarle a (exclusiones)
                  </label>
                  <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-[#EAE3D8] bg-[#FAF7F2] p-3">
                    {state.participants
                      .filter((other) => other.id !== editingParticipant.id)
                      .map((other) => {
                        const checked = editExclusions.includes(other.id);
                        return (
                          <label
                            key={other.id}
                            className="flex cursor-pointer items-center gap-2 text-xs text-[#1C2420]"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setEditExclusions((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== other.id)
                                    : [...prev, other.id]
                                )
                              }
                              className="h-4 w-4 rounded accent-[#B42318]"
                            />
                            <span>{other.name}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingParticipant(null)}
                  className="rounded-xl border border-[#DDD5C9] px-4 py-2 text-xs font-semibold text-[#4A4F4B] hover:bg-[#FAF7F2]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#B42318] px-4 py-2 text-xs font-semibold text-white hover:bg-[#991B1B]"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
