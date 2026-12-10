import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Gift,
  Lock,
  RotateCcw,
} from 'lucide-react';
import { api, ApiError } from '../api';
import { GiftRevealAnimation } from '../components/GiftRevealAnimation';
import type { PublicStatus, RevealResult } from '../types';

interface PublicPageProps {
  onGoAdmin: () => void;
}

type ViewStep = 'form' | 'animating' | 'revealed';

export function PublicPage({ onGoAdmin }: PublicPageProps) {
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<ViewStep>('form');
  const [result, setResult] = useState<RevealResult | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getPublicStatus()
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch(() => {
        if (active) setError('No se pudo conectar con el servidor. Intenta de nuevo.');
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!pin.trim()) {
      setError('Ingresa el PIN personal que te compartieron.');
      return;
    }

    setSubmitting(true);
    try {
      const revealData = await api.reveal(pin);
      setResult(revealData);
      setStep('animating');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Error al consultar tu asignación. Intenta nuevamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetToStart() {
    setResult(null);
    setPin('');
    setError(null);
    setStep('form');
  }

  const lookupBlocked =
    status && (status.isClosed || !status.isDrawn || !status.publicLookupEnabled);

  return (
    <div className="flex min-h-screen flex-col justify-between px-4 py-6 sm:px-6">
      <header className="mx-auto flex w-full max-w-xl items-center justify-between">
        <span className="text-xs font-medium text-[#666B67]">Consulta privada</span>
        <button
          type="button"
          onClick={onGoAdmin}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DFD5] bg-white px-3 py-1.5 text-xs font-medium text-[#4A4F4B] transition hover:border-[#CFC5B7] hover:text-[#1C2420]"
        >
          <Lock className="h-3.5 w-3.5" />
          Administrador
        </button>
      </header>

      <main className="mx-auto my-auto w-full max-w-md py-8">
        <div className="rounded-2xl border border-[#E6DFD5] bg-white p-7 shadow-sm sm:p-9">
          {step === 'form' && (
            <>
              <div className="mb-8 text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#FDF2F2] text-[#B42318]">
                  <Gift className="h-6 w-6" />
                </div>
                <h1 className="font-display text-3xl font-bold tracking-tight text-[#1C2420] sm:text-4xl">
                  Angelito Secreto
                </h1>
                <p className="mt-2 text-sm text-[#666B67]">
                  ¡La magia de regalar comienza con una sorpresa!
                </p>
              </div>

              {loadingStatus ? (
                <div className="rounded-xl bg-[#FAF7F2] p-4 text-center text-sm text-[#666B67]">
                  Cargando...
                </div>
              ) : lookupBlocked ? (
                <div className="rounded-xl border border-[#E6DFD5] bg-[#FAF7F2] p-5 text-center">
                  <p className="text-sm font-semibold text-[#1C2420]">
                    {status?.isClosed
                      ? 'Sorteo cerrado definitivamente'
                      : !status?.isDrawn
                        ? 'El sorteo aún no se ha realizado'
                        : 'Consulta pública pausada'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#666B67]">
                    {status?.isClosed
                      ? 'El administrador cerró este evento.'
                      : !status?.isDrawn
                        ? 'El organizador todavía está preparando los emparejamientos. Vuelve más tarde.'
                        : 'El administrador desactivó temporalmente la consulta. Intenta más tarde.'}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="participant-pin"
                      className="mb-1.5 block text-xs font-semibold text-[#4A4F4B]"
                    >
                      PIN personal
                    </label>
                    <div className="relative">
                      <input
                        id="participant-pin"
                        type={showPin ? 'text' : 'password'}
                        inputMode="numeric"
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                        placeholder="Ingresa el PIN que te compartieron"
                        autoComplete="off"
                        autoFocus
                        disabled={submitting}
                        className="w-full rounded-xl border border-[#DDD5C9] bg-[#FAF7F2] px-4 py-3.5 pr-11 text-center font-mono text-xl font-semibold tracking-[0.28em] text-[#1C2420] placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-[#9A9E9A] focus:border-[#B42318] focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((prev) => !prev)}
                        aria-label={showPin ? 'Ocultar PIN' : 'Mostrar PIN'}
                        className="absolute inset-y-0 right-0 flex items-center px-3.5 text-[#666B67] hover:text-[#1C2420]"
                      >
                        {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-[#F3C6C3] bg-[#FDF2F2] p-3 text-xs leading-relaxed text-[#911B12]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-xl bg-[#B42318] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#991B1B] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting ? 'Verificando...' : 'Descubrir mi Angelito'}
                  </button>

                  <p className="pt-1 text-center text-[11px] text-[#848985]">
                    Tu resultado es privado y solo puede consultarse con tu PIN.
                  </p>
                </form>
              )}
            </>
          )}

          {step === 'animating' && result && (
            <GiftRevealAnimation
              participantName={result.participantName}
              onComplete={() => setStep('revealed')}
            />
          )}

          {step === 'revealed' && result && (
            <div className="animate-reveal-pop py-2 text-center">
              <p className="text-xs font-medium text-[#666B67]">Para {result.participantName}</p>
              <h2 className="font-display mt-1 text-3xl font-bold text-[#1C2420]">
                ¡Ya tienes tu Angelito!
              </h2>
              <p className="mt-3 text-sm text-[#666B67]">Este año te toca regalarle a...</p>

              <div className="my-6 rounded-xl border border-[#E6DFD5] bg-[#FAF7F2] px-5 py-6">
                <p className="break-words text-2xl font-bold uppercase tracking-wide text-[#B42318] sm:text-3xl">
                  {result.recipientName}
                </p>
              </div>

              <p className="text-sm font-medium text-[#1C2420]">
                ¡Recuerda mantenerlo en secreto!
              </p>

              <p className="mt-1.5 text-xs text-[#848985]">
                {result.consultCount === 1
                  ? 'Primera consulta registrada.'
                  : `Consulta #${result.consultCount} · Tu asignación sigue siendo la misma.`}
              </p>

              <button
                type="button"
                onClick={handleResetToStart}
                className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#DDD5C9] bg-white px-5 py-3 text-sm font-semibold text-[#1C2420] transition hover:bg-[#FAF7F2]"
              >
                <RotateCcw className="h-4 w-4" />
                Volver al inicio
              </button>
            </div>
          )}
        </div>
      </main>

      <footer className="mx-auto w-full max-w-xl text-center text-[11px] text-[#848985]">
        Angelito Secreto
      </footer>
    </div>
  );
}
