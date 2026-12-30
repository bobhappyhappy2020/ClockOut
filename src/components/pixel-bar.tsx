import { PixelIcon, type SpriteName } from "@/components/pixel-icons";
import { formatNumber } from "@/i18n/number";

export type Tone = "pink" | "yellow" | "mint" | "blue";

export function PixelBar({
  label,
  shortLabel,
  value,
  max,
  tone,
  icon,
  text,
}: {
  label: string;
  shortLabel?: string;
  value: number;
  max: number;
  tone: Tone;
  icon?: SpriteName;
  /** Replaces the default "value/max" readout. */
  text?: string;
}) {
  const percent = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const readout = text ?? `${formatNumber(value)}/${formatNumber(max)}`;
  return (
    <div className="bar" data-tone={tone}>
      {icon ? <PixelIcon name={icon} size={24} className="bar-icon" /> : null}
      <div className="min-w-0 grow">
        <div className="bar-label" aria-hidden="true">
          {shortLabel ? (
            <>
              <span className="truncate xl:hidden">{shortLabel}</span>
              <span className="hidden truncate xl:inline">{label}</span>
            </>
          ) : (
            <span className="truncate">{label}</span>
          )}
          <span className="digits">{readout}</span>
        </div>
        <div
          className="bar-track"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={Math.min(value, max)}
          aria-valuetext={readout}
        >
          <div className="bar-ghost" style={{ width: `${percent}%` }} />
          <div className="bar-fill" style={{ width: `${percent}%` }} />
        </div>
      </div>
    </div>
  );
}
