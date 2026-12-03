import { SHAPES, type ShapeId } from "../shapes";

/** A shape's name for people: "Brick 2×4", "Slope corner inside 2×2". */
export function shapeName(shape: ShapeId): string {
  const words = shape.replace(/-(\d+)x(\d+)/, " $1×$2").split("-").join(" ").split(" ");
  const [kind, ...rest] = words;
  const named = kind === "brick" && rest[0] === "slope" ? rest : words;
  const text = named.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const STUD = 10;

/**
 * A shape seen from above, in the colour it will be placed in: its footprint with its studs, a plate drawn thin
 * at the rim, a slope as the face that falls away, a round piece as a disc, an L-shaped corner with its empty
 * corner left out.
 */
export function ShapeIcon({ shape, color, className }: { shape: ShapeId; color: string; className?: string }) {
  const size = SHAPES[shape];
  const width = size.x * STUD;
  const depth = size.z * STUD;
  const round = shape.includes("round");
  const slope = shape.includes("slope");
  const corner = shape === "brick-corner" || shape === "plate-corner";
  const plate = size.plates === 1;
  const span = Math.max(width, depth, 2 * STUD);
  const ox = (span - width) / 2;
  const oy = (span - depth) / 2;
  const outline = corner
    ? `M${ox} ${oy}h${width}v${depth}h${-STUD}v${-STUD}h${-STUD}z`
    : `M${ox} ${oy}h${width}v${depth}h${-width}z`;
  const studs: [number, number][] = [];
  for (let i = 0; i < size.x; i++) {
    for (let j = 0; j < size.z; j++) {
      if (corner && i === 0 && j === size.z - 1) continue;
      // A slope's studs are on its high back row only.
      if (slope && j !== 0) continue;
      studs.push([ox + (i + 0.5) * STUD, oy + (j + 0.5) * STUD]);
    }
  }
  return (
    <svg viewBox={`-1.5 -1.5 ${span + 3} ${span + 3}`} className={className} aria-hidden>
      {round ? (
        <circle cx={span / 2} cy={span / 2} r={STUD / 2} fill={color} stroke="currentColor" strokeWidth={plate ? 0.8 : 1.6} />
      ) : (
        <path d={outline} fill={color} stroke="currentColor" strokeWidth={plate ? 0.8 : 1.6} strokeLinejoin="round" />
      )}
      {slope && !round && <path d={`M${ox} ${oy + STUD}h${width}V${oy + depth}H${ox}z`} fill="currentColor" opacity={0.25} />}
      {studs.map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x} cy={y} r={STUD * 0.3} fill="none" stroke="currentColor" strokeWidth={0.8} opacity={0.6} />
      ))}
    </svg>
  );
}
