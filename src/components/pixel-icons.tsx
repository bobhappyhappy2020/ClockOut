type IconProps = { className?: string; title?: string };

function Svg({
  children,
  className,
  title,
}: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      className={`pixelated inline-block ${className ?? ""}`}
      shapeRendering="crispEdges"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

export function IconCoffee(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Coffee"}>
      <rect x="3" y="5" width="8" height="8" fill="#5a2d0c" />
      <rect x="4" y="6" width="6" height="3" fill="#c4a574" />
      <rect x="11" y="7" width="2" height="4" fill="#5a2d0c" />
      <rect x="5" y="2" width="1" height="2" fill="#d0d0d0" />
      <rect x="7" y="1" width="1" height="3" fill="#d0d0d0" />
    </Svg>
  );
}

export function IconNerve(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Audacity"}>
      <rect x="7" y="2" width="2" height="8" fill="#202020" />
      <rect x="6" y="11" width="4" height="3" fill="#c0c0c0" />
      <rect x="4" y="4" width="8" height="2" fill="#000080" />
    </Svg>
  );
}

export function IconHappy(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Morale"}>
      <rect x="3" y="3" width="10" height="10" fill="#f0d000" />
      <rect x="5" y="6" width="2" height="2" fill="#000" />
      <rect x="9" y="6" width="2" height="2" fill="#000" />
      <rect x="5" y="10" width="6" height="1" fill="#000" />
      <rect x="4" y="9" width="1" height="1" fill="#000" />
      <rect x="11" y="9" width="1" height="1" fill="#000" />
    </Svg>
  );
}

export function IconLife(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Mental Health"}>
      <rect x="7" y="2" width="2" height="12" fill="#c00000" />
      <rect x="3" y="6" width="10" height="2" fill="#c00000" />
      <rect x="4" y="4" width="2" height="2" fill="#c00000" />
      <rect x="10" y="4" width="2" height="2" fill="#c00000" />
      <rect x="4" y="10" width="2" height="2" fill="#c00000" />
      <rect x="10" y="10" width="2" height="2" fill="#c00000" />
    </Svg>
  );
}

export function IconCash(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Cash"}>
      <rect x="2" y="4" width="12" height="8" fill="#1f7a1f" />
      <rect x="4" y="6" width="8" height="4" fill="#b6e3b6" />
      <rect x="7" y="5" width="2" height="6" fill="#0b4d0b" />
    </Svg>
  );
}

export function IconAvatar() {
  return (
    <svg
      viewBox="0 0 32 32"
      width="96"
      height="96"
      className="pixelated"
      shapeRendering="crispEdges"
      aria-label="Pixel office worker"
    >
      <rect x="8" y="4" width="16" height="4" fill="#2b2b2b" />
      <rect x="6" y="8" width="20" height="12" fill="#f1c27d" />
      <rect x="10" y="12" width="3" height="3" fill="#202020" />
      <rect x="19" y="12" width="3" height="3" fill="#202020" />
      <rect x="13" y="17" width="6" height="1" fill="#8a4b2f" />
      <rect x="8" y="20" width="16" height="8" fill="#2f4f8a" />
      <rect x="14" y="20" width="4" height="8" fill="#d9d9d9" />
      <rect x="6" y="22" width="3" height="6" fill="#f1c27d" />
      <rect x="23" y="22" width="3" height="6" fill="#f1c27d" />
      <rect x="10" y="28" width="5" height="3" fill="#202020" />
      <rect x="17" y="28" width="5" height="3" fill="#202020" />
    </svg>
  );
}

export function IconStart() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className="pixelated" shapeRendering="crispEdges" aria-hidden>
      <rect x="1" y="1" width="6" height="6" fill="#c00000" />
      <rect x="9" y="1" width="6" height="6" fill="#008000" />
      <rect x="1" y="9" width="6" height="6" fill="#000080" />
      <rect x="9" y="9" width="6" height="6" fill="#c0a000" />
    </svg>
  );
}
