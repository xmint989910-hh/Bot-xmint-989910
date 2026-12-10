import { useEffect, useRef } from 'react';
import type { ResolvedTheme } from '../utils/theme';

export type AmbientMood = 'idle' | 'thinking' | 'high' | 'low' | 'error';

interface AmbientMeshProps {
  mood: AmbientMood;
  resolvedTheme: ResolvedTheme;
}

type RGB = [number, number, number];

const MOOD_PALETTES: Record<AmbientMood, { light: [RGB, RGB, RGB]; dark: [RGB, RGB, RGB] }> = {
  idle: {
    light: [
      [13, 148, 136], // calm teal
      [14, 165, 233], // sky blue
      [94, 234, 212], // soft aqua
    ],
    dark: [
      [15, 118, 110],
      [3, 105, 161],
      [20, 83, 95],
    ],
  },
  thinking: {
    light: [
      [124, 58, 237], // slow violet
      [79, 70, 229], // indigo
      [14, 165, 233], // luminous cyan-blue
    ],
    dark: [
      [109, 40, 217],
      [67, 56, 202],
      [13, 148, 136],
    ],
  },
  high: {
    light: [
      [16, 185, 129], // soft green
      [13, 148, 136],
      [52, 211, 153],
    ],
    dark: [
      [5, 150, 105],
      [15, 118, 110],
      [16, 185, 129],
    ],
  },
  low: {
    light: [
      [217, 119, 6], // warm amber
      [245, 158, 11],
      [13, 148, 136],
    ],
    dark: [
      [180, 83, 9],
      [146, 64, 14],
      [15, 118, 110],
    ],
  },
  error: {
    light: [
      [220, 38, 38], // restrained red
      [190, 24, 93],
      [100, 116, 139],
    ],
    dark: [
      [185, 28, 28],
      [127, 29, 29],
      [51, 65, 85],
    ],
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Lightweight 30fps-capped canvas ambient gradient mesh.
 * - Pauses completely when document.hidden === true
 * - Renders a single static frame when prefers-reduced-motion: reduce
 * - Subtle parallax on window scroll
 */
export function AmbientMesh({ mood, resolvedTheme }: AmbientMeshProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moodRef = useRef<AmbientMood>(mood);
  const themeRef = useRef<ResolvedTheme>(resolvedTheme);

  moodRef.current = mood;
  themeRef.current = resolvedTheme;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    let lastDraw = 0;
    const frameInterval = 1000 / 30; // Strict 30 fps cap
    let phase = 0;
    let scrollOffset = 0;

    // Tiny logical buffer scaled smoothly by CSS for ultra-low GPU/CPU cost on phones
    const W = 240;
    const H = 240;
    canvas.width = W;
    canvas.height = H;

    const currentColors: [RGB, RGB, RGB] = [
      [...MOOD_PALETTES[moodRef.current][themeRef.current === 'light' ? 'light' : 'dark'][0]],
      [...MOOD_PALETTES[moodRef.current][themeRef.current === 'light' ? 'light' : 'dark'][1]],
      [...MOOD_PALETTES[moodRef.current][themeRef.current === 'light' ? 'light' : 'dark'][2]],
    ];

    const onScroll = () => {
      scrollOffset = Math.min(window.scrollY * 0.04, 28);
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    const drawFrame = (dtSec: number) => {
      const tMode = themeRef.current;
      const target = MOOD_PALETTES[moodRef.current][tMode === 'light' ? 'light' : 'dark'];
      const blend = reducedMotion ? 1 : Math.min(1, dtSec * 1.4);

      for (let i = 0; i < 3; i++) {
        currentColors[i][0] = lerp(currentColors[i][0], target[i][0], blend);
        currentColors[i][1] = lerp(currentColors[i][1], target[i][1], blend);
        currentColors[i][2] = lerp(currentColors[i][2], target[i][2], blend);
      }

      const speed = moodRef.current === 'thinking' ? 0.55 : 0.22;
      if (!reducedMotion) phase += dtSec * speed;

      ctx.clearRect(0, 0, W, H);

      const alphaBase = tMode === 'amoled' ? 0.14 : tMode === 'dark' ? 0.22 : 0.17;
      const pulse = moodRef.current === 'thinking' && !reducedMotion ? 1 + Math.sin(phase * 2.2) * 0.16 : 1;

      const orbs = [
        {
          x: W * (0.24 + Math.sin(phase * 0.7) * 0.12),
          y: H * (0.22 + Math.cos(phase * 0.5) * 0.1) - scrollOffset * 0.4,
          r: W * 0.62 * pulse,
          rgb: currentColors[0],
        },
        {
          x: W * (0.8 + Math.cos(phase * 0.6) * 0.1),
          y: H * (0.34 + Math.sin(phase * 0.8) * 0.12) - scrollOffset * 0.25,
          r: W * 0.56,
          rgb: currentColors[1],
        },
        {
          x: W * (0.48 + Math.sin(phase * 0.4 + 2) * 0.16),
          y: H * (0.86 + Math.cos(phase * 0.5 + 1) * 0.08) + scrollOffset * 0.2,
          r: W * 0.58,
          rgb: currentColors[2],
        },
      ];

      for (const orb of orbs) {
        const grad = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r);
        const r = Math.round(orb.rgb[0]);
        const g = Math.round(orb.rgb[1]);
        const b = Math.round(orb.rgb[2]);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alphaBase})`);
        grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${alphaBase * 0.35})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
      }
    };

    const loop = (now: number) => {
      if (document.hidden) return;
      const elapsed = now - lastDraw;
      if (elapsed >= frameInterval) {
        const dtSec = Math.min(elapsed / 1000, 0.2);
        lastDraw = now;
        drawFrame(dtSec);
      }
      rafId = window.requestAnimationFrame(loop);
    };

    const start = () => {
      window.cancelAnimationFrame(rafId);
      drawFrame(0.033);
      if (!reducedMotion && !document.hidden) {
        lastDraw = performance.now();
        rafId = window.requestAnimationFrame(loop);
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        window.cancelAnimationFrame(rafId);
      } else {
        start();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    start();

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('scroll', onScroll);
    };
  }, [mood, resolvedTheme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full object-cover opacity-95 transition-opacity duration-500"
    />
  );
}
