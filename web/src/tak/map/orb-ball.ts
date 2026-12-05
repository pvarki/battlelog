/**
 * The orientation ball's picture: a globe of the map's own frame, seen the
 * way the camera sees the ground. Straight down at a north-up map, its top
 * faces the viewer and its meridians fan out like a compass rose; turning the
 * map spins them, and tilting rolls the top away so the horizon and the
 * ball's underside come up from the bottom.
 */

/** The ball's centre and radius in its 40-unit SVG. */
export const BALL = { cx: 20, cy: 20, r: 18 };

const RAD = Math.PI / 180;

/** A point on the unit ball: azimuth clockwise from north, elevation above the horizon. */
const onBall = (azimuth: number, elevation: number) => {
  const flat = Math.cos(elevation * RAD);
  return {
    east: flat * Math.sin(azimuth * RAD),
    north: flat * Math.cos(azimuth * RAD),
    up: Math.sin(elevation * RAD),
  };
};

/**
 * Where a point on the unit ball shows for a map turned to `bearing` and
 * tilted by `pitch` (degrees, as MapLibre gives them): x right, y down, as SVG
 * draws, and z toward the viewer, so z < 0 is round the back.
 */
export const project = (
  point: { east: number; north: number; up: number },
  bearing: number,
  pitch: number,
) => {
  const b = bearing * RAD;
  const p = pitch * RAD;
  const across = point.east * Math.cos(b) - point.north * Math.sin(b);
  const ahead = point.east * Math.sin(b) + point.north * Math.cos(b);
  return {
    x: across,
    y: -(ahead * Math.cos(p) + point.up * Math.sin(p)),
    z: point.up * Math.cos(p) - ahead * Math.sin(p),
  };
};

const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** An SVG path through the points that face the viewer, broken where the line goes round the back. */
const visibleLine = (points: { x: number; y: number; z: number }[]) => {
  let d = "";
  let drawing = false;
  for (const { x, y, z } of points) {
    if (z < -1e-9) {
      drawing = false;
      continue;
    }
    d += `${drawing ? "L" : "M"}${fmt(BALL.cx + x * BALL.r)} ${fmt(BALL.cy + y * BALL.r)}`;
    drawing = true;
  }
  return d;
};

const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

/** Up a meridian from `from` degrees to the top, in steps that land on the top itself. */
const meridian = (azimuth: number, bearing: number, pitch: number, from = 0) =>
  visibleLine(
    range(0, 12, 1).map((i) =>
      project(onBall(azimuth, from + ((90 - from) * i) / 12), bearing, pitch),
    ),
  );

/** The needle stops this high (degrees) so the N fits below its tip. */
const NEEDLE_FROM = 50;

const parallel = (elevation: number, bearing: number, pitch: number) =>
  visibleLine(range(0, 360, 8).map((a) => project(onBall(a, elevation), bearing, pitch)));

/** What the ball draws for one orientation of the map. */
export const ballPaths = (bearing: number, pitch: number) => {
  const { cx, cy, r } = BALL;
  // The underside shows between the horizon's near half (an ellipse, flatter
  // the less the map is tilted) and the bottom of the ball.
  const squash = r * Math.cos(pitch * RAD);
  const ground =
    pitch < 0.5
      ? ""
      : `M${cx - r} ${cy}A${r} ${fmt(squash)} 0 0 0 ${cx + r} ${cy}A${r} ${r} 0 0 1 ${cx - r} ${cy}Z`;
  const label = project(onBall(0, 30), bearing, pitch);
  return {
    ground,
    grid: [
      ...range(45, 315, 45).map((a) => meridian(a, bearing, pitch)),
      parallel(30, bearing, pitch),
      parallel(60, bearing, pitch),
    ].join(""),
    horizon: parallel(0, bearing, pitch),
    /** A compass needle along the north–south meridian: red north, a light tail south, which a
     * tilted, north-up map leaves as the only part in sight. */
    north: meridian(0, bearing, pitch, NEEDLE_FROM),
    tail: meridian(180, bearing, pitch, NEEDLE_FROM),
    /** The N past the needle's tip, faded out as it rolls round the back. */
    label: {
      x: cx + label.x * r,
      y: cy + label.y * r,
      opacity: Math.max(0, Math.min(1, label.z * 4)),
    },
  };
};
