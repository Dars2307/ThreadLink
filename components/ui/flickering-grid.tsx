"use client";

import { useEffect, useRef } from "react";

/**
 * Local, low-contrast adaptation of Magic UI's Flickering Grid. The public
 * props match the Magic UI component so the pattern is easy to tune without
 * introducing a dependency or a visual gradient.
 */
export function FlickeringGrid({
  squareSize = 3,
  gridGap = 7,
  maxOpacity = 0.12,
  flickerChance = 0.015,
}: {
  squareSize?: number;
  gridGap?: number;
  maxOpacity?: number;
  flickerChance?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const context = node.getContext("2d");
    if (!context) return;
    let frame = 0;
    let stop = false;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let squares: number[] = [];
    const step = squareSize + gridGap;

    const draw = () => {
      const parent = node.parentElement;
      if (!parent || stop) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = parent.clientWidth;
      const height = parent.clientHeight;
      if (node.width !== width * ratio || node.height !== height * ratio) {
        node.width = width * ratio;
        node.height = height * ratio;
        node.style.width = `${width}px`;
        node.style.height = `${height}px`;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        const count = Math.ceil(width / step) * Math.ceil(height / step);
        squares = Array.from({ length: count }, () => Math.random() * maxOpacity);
      }
      const columns = Math.ceil(width / step);
      context.fillStyle = getComputedStyle(node).color;
      context.clearRect(0, 0, width, height);
      squares.forEach((opacity, index) => {
        if (Math.random() < flickerChance) squares[index] = Math.random() * maxOpacity;
        const column = index % columns;
        const row = Math.floor(index / columns);
        context.globalAlpha = squares[index] ?? opacity;
        context.fillRect(column * step, row * step, squareSize, squareSize);
      });
      context.globalAlpha = 1;
    };
    const tick = () => {
      draw();
      if (!reducedMotion.matches) frame = requestAnimationFrame(tick);
    };
    const observer = new ResizeObserver(() => {
      squares = [];
      draw();
    });
    observer.observe(node.parentElement ?? node);
    tick();
    return () => {
      stop = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [flickerChance, gridGap, maxOpacity, squareSize]);

  return <canvas ref={canvas} aria-hidden="true" className="tl-flickering-grid" />;
}
