"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";

interface Dot {
  cx: number;
  cy: number;
  xOffset: number;
  yOffset: number;
  vx: number;
  vy: number;
}

export interface DotGridProps {
  dotSize?: number;
  gap?: number;
  baseColor?: string;
  activeColor?: string;
  proximity?: number;
  shockRadius?: number;
  shockStrength?: number;
  resistance?: number;
  returnSpeed?: number;
  className?: string;
  style?: React.CSSProperties;
}

function hexToRgb(hex: string) {
  const m = hex.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
  if (!m) return { r: 218, g: 250, b: 156 };
  return {
    r: parseInt(m[1], 16),
    g: parseInt(m[2], 16),
    b: parseInt(m[3], 16),
  };
}

/**
 * React Bits — DotGrid (DotGrid-TS-TW, zero-dependency Canvas 2D springy dot grid, respects prefers-reduced-motion).
 */
export function DotGrid({
  dotSize = 3,
  gap = 26,
  baseColor = "#2a2a2a",
  activeColor = "#dafa9c",
  proximity = 130,
  shockRadius = 220,
  shockStrength = 4.5,
  resistance = 0.84,
  returnSpeed = 0.08,
  className = "",
  style,
}: DotGridProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dotsRef = useRef<Dot[]>([]);
  const sizeRef = useRef({ width: 0, height: 0 });
  const wakeRef = useRef<(() => void) | null>(null);
  const pointerRef = useRef({ x: -9999, y: -9999, vx: 0, vy: 0, lastX: 0, lastY: 0, active: false });

  const baseRgb = useMemo(() => hexToRgb(baseColor), [baseColor]);
  const activeRgb = useMemo(() => hexToRgb(activeColor), [activeColor]);

  const buildGrid = useCallback(() => {
    const wrap = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const { width, height } = wrap.getBoundingClientRect();
    sizeRef.current = { width, height };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cell = dotSize + gap;
    const cols = Math.floor((width + gap) / cell);
    const rows = Math.floor((height + gap) / cell);

    const gridW = cell * cols - gap;
    const gridH = cell * rows - gap;
    const startX = (width - gridW) / 2 + dotSize / 2;
    const startY = (height - gridH) / 2 + dotSize / 2;

    const dots: Dot[] = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        dots.push({
          cx: startX + x * cell,
          cy: startY + y * cell,
          xOffset: 0,
          yOffset: 0,
          vx: 0,
          vy: 0,
        });
      }
    }
    dotsRef.current = dots;
    wakeRef.current?.();
  }, [dotSize, gap]);

  useEffect(() => {
    buildGrid();
    const wrap = wrapperRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(buildGrid);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [buildGrid]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const radius = dotSize / 2;
    const proxSq = proximity * proximity;

    const renderFrame = (): boolean => {
      const { width, height } = sizeRef.current;
      ctx.clearRect(0, 0, width, height);

      const { x: px, y: py, vx: pvx, vy: pvy, active } = pointerRef.current;
      let moving = false;

      for (const dot of dotsRef.current) {
        if (!prefersReduced) {
          if (active) {
            const dx = dot.cx - px;
            const dy = dot.cy - py;
            const dsq = dx * dx + dy * dy;
            if (dsq < proxSq && dsq > 0.01) {
              const dist = Math.sqrt(dsq);
              const t = 1 - dist / proximity;
              // Gentle push from pointer velocity + subtle radial repel
              dot.vx += (pvx * 0.06 + (dx / dist) * 0.45) * t;
              dot.vy += (pvy * 0.06 + (dy / dist) * 0.45) * t;
            }
          }

          // Spring back to origin
          dot.vx += -dot.xOffset * returnSpeed;
          dot.vy += -dot.yOffset * returnSpeed;
          dot.vx *= resistance;
          dot.vy *= resistance;
          dot.xOffset += dot.vx;
          dot.yOffset += dot.vy;

          if (
            Math.abs(dot.xOffset) > 0.05 ||
            Math.abs(dot.yOffset) > 0.05 ||
            Math.abs(dot.vx) > 0.02 ||
            Math.abs(dot.vy) > 0.02
          ) {
            moving = true;
          } else {
            dot.xOffset = 0;
            dot.yOffset = 0;
            dot.vx = 0;
            dot.vy = 0;
          }
        }

        const ox = dot.cx + dot.xOffset;
        const oy = dot.cy + dot.yOffset;
        const dx = dot.cx - px;
        const dy = dot.cy - py;
        const dsq = dx * dx + dy * dy;

        let fill = baseColor;
        let dotR = radius;

        if (!prefersReduced && dsq <= proxSq) {
          const dist = Math.sqrt(dsq);
          const t = 1 - dist / proximity;
          const r = Math.round(baseRgb.r + (activeRgb.r - baseRgb.r) * t);
          const g = Math.round(baseRgb.g + (activeRgb.g - baseRgb.g) * t);
          const b = Math.round(baseRgb.b + (activeRgb.b - baseRgb.b) * t);
          fill = `rgb(${r},${g},${b})`;
          dotR = radius * (1 + t * 0.55);
        }

        ctx.beginPath();
        ctx.arc(ox, oy, dotR, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
      }

      return moving;
    };

    if (prefersReduced) {
      wakeRef.current = () => {
        renderFrame();
      };
      renderFrame();
      return () => {
        wakeRef.current = null;
      };
    }

    let rafId = 0;
    const loop = () => {
      rafId = 0;
      pointerRef.current.vx *= 0.85;
      pointerRef.current.vy *= 0.85;
      const moving = renderFrame();
      const stillActive =
        pointerRef.current.active ||
        moving ||
        Math.abs(pointerRef.current.vx) > 0.05 ||
        Math.abs(pointerRef.current.vy) > 0.05;
      if (stillActive) {
        rafId = requestAnimationFrame(loop);
      }
    };

    const ensureRunning = () => {
      if (!rafId) {
        rafId = requestAnimationFrame(loop);
      }
    };

    wakeRef.current = ensureRunning;
    renderFrame();

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const pr = pointerRef.current;
      pr.vx = Math.max(-24, Math.min(24, x - pr.lastX));
      pr.vy = Math.max(-24, Math.min(24, y - pr.lastY));
      pr.lastX = x;
      pr.lastY = y;
      pr.x = x;
      pr.y = y;
      pr.active = true;
      ensureRunning();
    };

    const onLeave = () => {
      pointerRef.current.active = false;
      pointerRef.current.x = -9999;
      pointerRef.current.y = -9999;
      ensureRunning();
    };

    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      for (const dot of dotsRef.current) {
        const dx = dot.cx - cx;
        const dy = dot.cy - cy;
        const dist = Math.hypot(dx, dy);
        if (dist < shockRadius && dist > 0.01) {
          const falloff = 1 - dist / shockRadius;
          dot.vx += (dx / dist) * shockStrength * falloff * 2.2;
          dot.vy += (dy / dist) * shockStrength * falloff * 2.2;
        }
      }
      ensureRunning();
    };

    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("mouseleave", onLeave);
    window.addEventListener("click", onClick);

    return () => {
      wakeRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("click", onClick);
    };
  }, [
    dotSize,
    baseColor,
    baseRgb,
    activeRgb,
    proximity,
    shockRadius,
    shockStrength,
    resistance,
    returnSpeed,
  ]);

  return (
    <div
      ref={wrapperRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      style={style}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
