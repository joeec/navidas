import { useEffect, useState } from 'react';

interface GiftRevealAnimationProps {
  participantName: string;
  onComplete: () => void;
}

const CONFETTI_PARTICLES = [
  { tx: '-95px', ty: '-105px', rot: '-35deg', color: 'bg-[#B42318]' },
  { tx: '92px', ty: '-100px', rot: '42deg', color: 'bg-[#C58F2B]' },
  { tx: '-115px', ty: '-32px', rot: '-75deg', color: 'bg-[#1E5631]' },
  { tx: '115px', ty: '-36px', rot: '70deg', color: 'bg-[#B42318]' },
  { tx: '-60px', ty: '-128px', rot: '-25deg', color: 'bg-[#C58F2B]' },
  { tx: '62px', ty: '-130px', rot: '30deg', color: 'bg-[#1E5631]' },
  { tx: '-72px', ty: '18px', rot: '-50deg', color: 'bg-[#C58F2B]' },
  { tx: '76px', ty: '16px', rot: '55deg', color: 'bg-[#B42318]' },
  { tx: '0px', ty: '-140px', rot: '15deg', color: 'bg-[#1E5631]' },
  { tx: '-32px', ty: '-110px', rot: '-18deg', color: 'bg-[#B42318]' },
  { tx: '34px', ty: '-110px', rot: '22deg', color: 'bg-[#C58F2B]' },
];

export function GiftRevealAnimation({ participantName, onComplete }: GiftRevealAnimationProps) {
  const [stage, setStage] = useState<'shaking' | 'opening'>('shaking');

  useEffect(() => {
    const openTimer = window.setTimeout(() => setStage('opening'), 900);
    const doneTimer = window.setTimeout(() => onComplete(), 2100);
    return () => {
      window.clearTimeout(openTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onComplete]);

  return (
    <div className="flex flex-col items-center justify-center py-6 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#666B67]">
        Hola, {participantName}
      </p>
      <h2 className="font-display mt-1.5 mb-8 text-2xl font-bold text-[#1C2420]">
        {stage === 'shaking' ? 'Preparando tu sorpresa...' : '¡Abriendo tu regalo!'}
      </h2>

      <div className="relative flex h-48 w-48 items-center justify-center">
        {stage === 'opening' &&
          CONFETTI_PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className={`animate-confetti-fly absolute h-2.5 w-2 rounded-xs ${p.color}`}
              style={
                {
                  '--tx': p.tx,
                  '--ty': p.ty,
                  '--rot': p.rot,
                } as React.CSSProperties
              }
            />
          ))}

        <div className={stage === 'shaking' ? 'animate-gift-wiggle' : 'scale-105 transition-transform duration-300'}>
          <svg
            viewBox="0 0 180 180"
            className="h-40 w-40 drop-shadow-sm"
            aria-hidden="true"
          >
            <rect x="28" y="72" width="124" height="86" rx="10" fill="#B42318" />
            <rect x="28" y="72" width="124" height="12" fill="#911B12" />
            <rect x="78" y="72" width="24" height="86" fill="#E5B756" />

            <g className={stage === 'opening' ? 'animate-lid-pop' : ''}>
              <rect x="20" y="48" width="140" height="26" rx="7" fill="#C92E22" />
              <rect x="76" y="48" width="28" height="26" fill="#E5B756" />
              <path
                d="M90 48 C72 22, 46 28, 56 48 Z"
                fill="#D49E35"
                stroke="#F3D68E"
                strokeWidth="2"
              />
              <path
                d="M90 48 C108 22, 134 28, 124 48 Z"
                fill="#D49E35"
                stroke="#F3D68E"
                strokeWidth="2"
              />
              <circle cx="90" cy="46" r="7" fill="#F3D68E" />
            </g>
          </svg>
        </div>
      </div>

      <button
        type="button"
        onClick={onComplete}
        className="mt-4 text-xs font-medium text-[#666B67] underline-offset-4 hover:text-[#1C2420] hover:underline"
      >
        Ver resultado ahora
      </button>
    </div>
  );
}
