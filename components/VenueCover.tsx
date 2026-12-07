import Image from "next/image";
import type { CSSProperties } from "react";
import type { VenueCoverData } from "@/lib/venues";

// Mismo ancho que las tarjetas de la cartelera (3 columnas en lg).
const CARD_SIZES = "(min-width: 1024px) 400px, (min-width: 768px) 50vw, 100vw";

// Colores neón dentro de la identidad de RadarRisas.
const PALETTES = [
  { neon: "#d8b4fe", glow: "168, 85, 247", curtain: "#3b0764" },
  { neon: "#f5d0fe", glow: "217, 70, 239", curtain: "#4a044e" },
  { neon: "#fde68a", glow: "245, 158, 11", curtain: "#431407" },
  { neon: "#a5f3fc", glow: "6, 182, 212", curtain: "#083344" },
];

function signSize(name: string) {
  if (name.length <= 12) return "text-xl sm:text-[1.7rem]";
  if (name.length <= 20) return "text-lg sm:text-2xl";
  return "text-base sm:text-xl";
}

/**
 * Portada de un local: su ilustración del catálogo si existe; si no, una
 * escena genérica de escenario con un letrero neón con el nombre. La escena
 * generada no representa la fachada real del local.
 */
export default function VenueCover({ venue }: { venue: VenueCoverData }) {
  if (venue.image) {
    return (
      <>
        <Image
          src={venue.image.src}
          alt=""
          aria-hidden
          fill
          sizes={CARD_SIZES}
          className="scale-110 object-cover opacity-50 blur-2xl"
        />
        <Image
          src={venue.image.src}
          alt={`Ilustración de ${venue.name}`}
          fill
          sizes={CARD_SIZES}
          className="object-contain transition duration-500 group-hover:scale-105"
        />
      </>
    );
  }

  const palette = PALETTES[venue.variant.palette] ?? PALETTES[0];
  const glow = (alpha: number) => `rgba(${palette.glow}, ${alpha})`;
  const micX = venue.variant.micOnLeft ? 118 : 282;

  const signStyle: CSSProperties = {
    color: palette.neon,
    borderColor: palette.neon,
    textShadow: `0 0 6px ${glow(0.9)}, 0 0 18px ${glow(0.7)}, 0 0 36px ${glow(0.45)}`,
    boxShadow: `0 0 10px ${glow(0.7)}, inset 0 0 10px ${glow(0.5)}, 0 0 40px ${glow(0.3)}`,
  };

  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden bg-[#110c1a]">
      {/* Muro de ladrillos */}
      <div className="absolute inset-0 opacity-70 [background-image:repeating-linear-gradient(0deg,rgba(255,255,255,.07)_0_1px,transparent_1px_22px),repeating-linear-gradient(90deg,rgba(255,255,255,.045)_0_1px,transparent_1px_46px)]" />

      {/* Haz del foco */}
      <div
        className="absolute inset-0"
        style={{
          clipPath: "polygon(44% 0, 56% 0, 78% 100%, 22% 100%)",
          background: `linear-gradient(to bottom, ${glow(0.4)}, ${glow(0.05)} 85%)`,
        }}
      />

      {/* Telón, suelo y micrófono */}
      <svg
        viewBox="0 0 400 176"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        <path
          d="M0 0H72C64 40 76 92 58 176H0Z"
          fill={palette.curtain}
        />
        <path
          d="M400 0H328C336 40 324 92 342 176H400Z"
          fill={palette.curtain}
        />
        <g stroke="rgba(0,0,0,.35)" strokeWidth="3" fill="none">
          <path d="M20 0C16 60 26 120 16 176M44 0C38 60 50 120 38 176" />
          <path d="M380 0C384 60 374 120 384 176M356 0C362 60 350 120 362 176" />
        </g>
        <path
          d="M0 0H400V14C380 26 360 26 340 14C320 26 300 26 280 14C260 26 240 26 220 14C200 26 180 26 160 14C140 26 120 26 100 14C80 26 60 26 40 14C20 26 0 26 0 14Z"
          fill={palette.curtain}
        />
        <ellipse cx="200" cy="176" rx="150" ry="22" fill={glow(0.28)} />
        <g transform={`translate(${micX} 0)`}>
          <ellipse cx="0" cy="166" rx="16" ry="4" fill="#0b0712" />
          <line x1="0" y1="166" x2="0" y2="142" stroke="#1f1a2b" strokeWidth="3" />
          <line x1="0" y1="142" x2="-5" y2="134" stroke="#1f1a2b" strokeWidth="3" />
          <rect x="-11" y="120" width="9" height="15" rx="4.5" fill={palette.neon} opacity="0.85" transform="rotate(-28 -6.5 127)" />
        </g>
      </svg>

      {/* Letrero neón */}
      <div className="absolute inset-x-0 top-[24%] flex justify-center px-14">
        <span
          className={`line-clamp-2 max-w-full rounded-xl border-2 px-4 py-1.5 text-center font-black uppercase leading-[1.05] tracking-tight ${signSize(venue.name)}`}
          style={signStyle}
        >
          {venue.name}
        </span>
      </div>

      <span className="absolute right-4 top-4 rounded-full border border-white/10 bg-black/30 px-3 py-1 text-[10px] font-bold text-zinc-300 backdrop-blur">
        {venue.comuna}
      </span>
    </div>
  );
}
