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
      <rect x="3" y="5" width="8" height="8" fill="#118AB2" />
      <rect x="4" y="6" width="6" height="3" fill="#FFD166" />
      <rect x="11" y="7" width="2" height="4" fill="#118AB2" />
      <rect x="5" y="2" width="1" height="2" fill="#06D6A0" />
      <rect x="7" y="1" width="1" height="3" fill="#06D6A0" />
    </Svg>
  );
}

export function IconNerve(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Audacity"}>
      <rect x="7" y="2" width="2" height="8" fill="#FFD166" />
      <rect x="6" y="11" width="4" height="3" fill="#118AB2" />
      <rect x="4" y="4" width="8" height="2" fill="#EF476F" />
    </Svg>
  );
}

export function IconHappy(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Morale"}>
      <rect x="3" y="3" width="10" height="10" fill="#FFD166" />
      <rect x="5" y="6" width="2" height="2" fill="#073B4C" />
      <rect x="9" y="6" width="2" height="2" fill="#073B4C" />
      <rect x="5" y="10" width="6" height="1" fill="#073B4C" />
      <rect x="4" y="9" width="1" height="1" fill="#073B4C" />
      <rect x="11" y="9" width="1" height="1" fill="#073B4C" />
    </Svg>
  );
}

export function IconLife(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Mental Health"}>
      <rect x="7" y="2" width="2" height="12" fill="#06D6A0" />
      <rect x="3" y="6" width="10" height="2" fill="#06D6A0" />
      <rect x="4" y="4" width="2" height="2" fill="#06D6A0" />
      <rect x="10" y="4" width="2" height="2" fill="#06D6A0" />
      <rect x="4" y="10" width="2" height="2" fill="#06D6A0" />
      <rect x="10" y="10" width="2" height="2" fill="#06D6A0" />
    </Svg>
  );
}

export function IconCash(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Cash"}>
      <rect x="2" y="4" width="12" height="8" fill="#06D6A0" />
      <rect x="4" y="6" width="8" height="4" fill="#FFD166" />
      <rect x="7" y="5" width="2" height="6" fill="#073B4C" />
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
      <rect x="8" y="4" width="16" height="4" fill="#073B4C" />
      <rect x="6" y="8" width="20" height="12" fill="#FFD166" />
      <rect x="10" y="12" width="3" height="3" fill="#073B4C" />
      <rect x="19" y="12" width="3" height="3" fill="#073B4C" />
      <rect x="13" y="17" width="6" height="1" fill="#EF476F" />
      <rect x="8" y="20" width="16" height="8" fill="#118AB2" />
      <rect x="14" y="20" width="4" height="8" fill="#E7F3F7" />
      <rect x="6" y="22" width="3" height="6" fill="#FFD166" />
      <rect x="23" y="22" width="3" height="6" fill="#FFD166" />
      <rect x="10" y="28" width="5" height="3" fill="#073B4C" />
      <rect x="17" y="28" width="5" height="3" fill="#073B4C" />
    </svg>
  );
}

export function IconDesk(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Desk"}>
      <rect x="2" y="7" width="12" height="2" fill="#06D6A0" />
      <rect x="3" y="9" width="2" height="5" fill="#118AB2" />
      <rect x="11" y="9" width="2" height="5" fill="#118AB2" />
      <rect x="6" y="4" width="4" height="3" fill="#EF476F" />
    </Svg>
  );
}

export function IconSlack(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Slack Off"}>
      <rect x="3" y="3" width="10" height="10" fill="#EF476F" />
      <rect x="5" y="6" width="6" height="1" fill="#073B4C" />
      <rect x="5" y="8" width="4" height="1" fill="#073B4C" />
      <rect x="5" y="10" width="5" height="1" fill="#FFD166" />
    </Svg>
  );
}

export function IconTrain(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Training"}>
      <rect x="2" y="7" width="12" height="2" fill="#FFD166" />
      <rect x="1" y="5" width="3" height="6" fill="#118AB2" />
      <rect x="12" y="5" width="3" height="6" fill="#118AB2" />
      <rect x="4" y="6" width="2" height="4" fill="#06D6A0" />
      <rect x="10" y="6" width="2" height="4" fill="#EF476F" />
    </Svg>
  );
}

export function IconBoss(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Boss Ladder"}>
      <rect x="4" y="2" width="8" height="3" fill="#EF476F" />
      <rect x="5" y="5" width="6" height="5" fill="#FFD166" />
      <rect x="6" y="6" width="1" height="1" fill="#073B4C" />
      <rect x="9" y="6" width="1" height="1" fill="#073B4C" />
      <rect x="3" y="11" width="10" height="3" fill="#118AB2" />
    </Svg>
  );
}

export function IconPantry(props: IconProps) {
  return (
    <Svg {...props} title={props.title ?? "Pantry"}>
      <rect x="3" y="3" width="10" height="11" fill="#118AB2" />
      <rect x="4" y="4" width="8" height="2" fill="#FFD166" />
      <rect x="4" y="7" width="8" height="2" fill="#06D6A0" />
      <rect x="4" y="10" width="8" height="2" fill="#EF476F" />
    </Svg>
  );
}
