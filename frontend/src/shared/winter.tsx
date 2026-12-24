import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useNoelEnabled } from "./features";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const BULB_COLORS = ["#ffd76a", "#ff8a7a", "#a7e8b0", "#fff2cc"];
const SWAG_COUNT = 4;
const BULBS_PER_SWAG = 8;

/** Seasonal window: December and the first days of January. */
export function isWinterSeason(date = new Date()) {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 5);
}

type Flake = {
  x: number;
  y: number;
  size: number;
  speed: number;
  drift: number;
  sway: number;
  phase: number;
  swaySpeed: number;
  alpha: number;
  sprite: number;
  rotation: number;
  spin: number;
};

const SPRITE_SIZE = 96;

/** kind 0 = round flake, 1 = simple 6-arm star, 2 = branched crystal star */
function makeSnowSprite(kind: 0 | 1 | 2): HTMLCanvasElement {
  const sprite = document.createElement("canvas");
  sprite.width = SPRITE_SIZE;
  sprite.height = SPRITE_SIZE;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  ctx.translate(SPRITE_SIZE / 2, SPRITE_SIZE / 2);
  // Cool halo keeps white flakes visible on the light workspace surfaces.
  ctx.shadowColor = "rgba(47, 108, 143, 0.72)";
  ctx.shadowBlur = 7;
  ctx.fillStyle = "rgba(255, 255, 255, 0.98)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.98)";
  if (kind === 0) {
    ctx.beginPath();
    ctx.arc(0, 0, 36, 0, Math.PI * 2);
    ctx.fill();
    return sprite;
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const arms = 6;
  const length = 36;
  ctx.lineWidth = kind === 2 ? 6 : 5.2;
  for (let arm = 0; arm < arms; arm++) {
    const angle = (arm * Math.PI) / 3;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(cos * length, sin * length);
    ctx.stroke();
    if (kind === 2) {
      const branchAt = 16;
      const branchLen = 11;
      ctx.lineWidth = 4.2;
      for (const side of [-1, 1]) {
        const branchAngle = angle + (side * Math.PI) / 4.6;
        ctx.beginPath();
        ctx.moveTo(cos * branchAt, sin * branchAt);
        ctx.lineTo(
          cos * branchAt + Math.cos(branchAngle) * branchLen,
          sin * branchAt + Math.sin(branchAngle) * branchLen,
        );
        ctx.stroke();
      }
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return sprite;
}

function createFlake(width: number, height: number, initial: boolean): Flake {
  const depth = Math.random();
  const shapeRoll = Math.random();
  const isStar = shapeRoll < 0.62;
  const kind: 0 | 1 | 2 =
    shapeRoll < 0.38 ? 0 : shapeRoll < 0.72 ? 1 : 2;
  const size = isStar
    ? 4.6 + Math.random() * 5.6
    : 1.4 + depth * 2.2;
  return {
    x: Math.random() * (width + 40) - 20,
    y: initial ? Math.random() * height : -12 - Math.random() * 24,
    size,
    speed: 10 + depth * 30 + (kind === 2 ? 3 : 0),
    drift: (Math.random() - 0.5) * 10,
    sway: 6 + depth * 20,
    phase: Math.random() * Math.PI * 2,
    swaySpeed: 0.35 + Math.random() * 0.65,
    alpha: isStar ? 0.62 + Math.random() * 0.34 : 0.42 + depth * 0.4,
    sprite: kind,
    rotation: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * (kind === 2 ? 0.6 : 1),
  };
}

function SnowCanvas() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const sprites = [
      makeSnowSprite(0),
      makeSnowSprite(1),
      makeSnowSprite(2),
    ];
    let width = 0;
    let height = 0;
    let flakes: Flake[] = [];
    let raf = 0;
    let last = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(
        28,
        Math.min(120, Math.round((width * height) / 13000)),
      );
      flakes = Array.from({ length: count }, () =>
        createFlake(width, height, true),
      );
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      ctx.clearRect(0, 0, width, height);
      for (const flake of flakes) {
        flake.phase += flake.swaySpeed * dt;
        flake.x += (Math.sin(flake.phase) * flake.sway + flake.drift) * dt;
        flake.y += flake.speed * dt;
        if (flake.sprite > 0) flake.rotation += flake.spin * dt;
        if (flake.y > height + 22) {
          flake.y = -14 - Math.random() * 16;
          flake.x = Math.random() * (width + 40) - 20;
        }
        if (flake.x < -30) flake.x = width + 26;
        if (flake.x > width + 30) flake.x = -26;
        const diameter = flake.size * 2;
        ctx.globalAlpha = flake.alpha;
        if (flake.sprite > 0) {
          ctx.save();
          ctx.translate(flake.x, flake.y);
          ctx.rotate(flake.rotation);
          ctx.drawImage(
            sprites[flake.sprite],
            -diameter / 2,
            -diameter / 2,
            diameter,
            diameter,
          );
          ctx.restore();
        } else {
          ctx.drawImage(
            sprites[flake.sprite],
            flake.x - diameter / 2,
            flake.y - diameter / 2,
            diameter,
            diameter,
          );
        }
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (raf || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    resize();
    start();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return <canvas ref={ref} className="winter-snow" aria-hidden="true" />;
}

/** Point on the hanging wire: quadratic from (0,4) to (100,4), control (50,112). */
function wireY(t: number) {
  const from = 4;
  const control = 112;
  const inv = 1 - t;
  return inv * inv * from + 2 * inv * t * control + t * t * from;
}

function WinterGarland() {
  return (
    <div className="winter-garland" aria-hidden="true">
      {Array.from({ length: SWAG_COUNT }, (_, swag) => (
        <div className="winter-swag" key={swag}>
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M 0 4 Q 50 112 100 4"
              fill="none"
              stroke="rgba(255, 255, 255, 0.32)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {Array.from({ length: BULBS_PER_SWAG }, (_, index) => {
            const t = (index + 1) / (BULBS_PER_SWAG + 1);
            const cluster = swag * BULBS_PER_SWAG + index;
            return (
              <i
                key={index}
                style={
                  {
                    left: `${t * 100}%`,
                    top: `${wireY(t)}%`,
                    "--bulb": BULB_COLORS[cluster % BULB_COLORS.length],
                    "--delay": `${(cluster % 6) * 0.32}s`,
                  } as CSSProperties
                }
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

/**
 * Lightweight seasonal layer: snowfall on a single canvas and curved garland
 * swags. Never captures pointer events, pauses when the tab is hidden, and
 * stays off for prefers-reduced-motion or outside the season.
 */
export default function WinterEffects() {
  const noelEnabled = useNoelEnabled();
  const [season] = useState(() => isWinterSeason());
  const [reduced, setReduced] = useState(
    () => window.matchMedia(REDUCED_MOTION).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(REDUCED_MOTION);
    const onChange = () => setReduced(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  if (!noelEnabled || !season || reduced) return null;

  return (
    <>
      <SnowCanvas />
      <WinterGarland />
    </>
  );
}
