import { PIXEL_COLORS, SPRITES, type SpriteName } from "@/components/pixel-sprites";

export type { SpriteName };

/** Decorative pixel art. Nearby text always carries the meaning. */
export function PixelIcon({
  name,
  size = 24,
  className,
}: {
  name: SpriteName;
  size?: number;
  className?: string;
}) {
  const rows: readonly string[] = SPRITES[name];
  return (
    <svg
      viewBox={`0 0 ${rows[0].length} ${rows.length}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={`shrink-0 ${className ?? ""}`}
      aria-hidden="true"
      focusable="false"
    >
      {rows.flatMap((row, y) =>
        Array.from(row.matchAll(/([^.])\1*/g), (run) => (
          <rect
            key={`${y}-${run.index}`}
            x={run.index}
            y={y}
            width={run[0].length}
            height={1}
            fill={PIXEL_COLORS[run[1]]}
          />
        )),
      )}
    </svg>
  );
}

export function hasSprite(name: string): name is SpriteName {
  return Object.hasOwn(SPRITES, name);
}
