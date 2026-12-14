"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { House, Store } from "lucide-react";
import styles from "./RouteMap.module.css";

// A drawn map (not live tiles): the branch bottom left, the drop-off top right. "Maps" opens real directions.
const BLOCKS: [number, number, number, number][] = [
  [20, 37, 90, 60],
  [140, 25, 120, 70],
  [290, 49, 80, 90],
  [30, 161, 100, 80],
  [170, 173, 90, 60],
  [60, 309, 130, 70],
  [230, 296, 120, 80],
  [300, 210, 70, 60],
];
const ROUTE = "70,346 125,265 200,252 268,185 320,99";
const PICKUP = { x: 70, y: 346 };
const DROP = { x: 320, y: 99 };

function Label({ x, y, text }: { x: number; y: number; text: string }) {
  const ref = useRef<SVGTextElement>(null);
  const [width, setWidth] = useState(text.length * 6.4);
  useLayoutEffect(() => {
    const measure = () => {
      try {
        const length = ref.current?.getComputedTextLength();
        if (length) setWidth(length);
      } catch {
        // Not rendered yet.
      }
    };
    measure();
    void document.fonts?.ready.then(measure);
  }, [text]);
  return (
    <g className={styles.label}>
      <rect x={x} y={y} width={width + 20} height={26} rx={13} />
      <text ref={ref} x={x + 10} y={y + 17}>
        {text}
      </text>
    </g>
  );
}

export function RouteMap({ pickupLabel, dropLabel }: { pickupLabel?: string; dropLabel?: string }) {
  return (
    <svg className={styles.map} viewBox="0 0 390 420" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect width="390" height="420" className={styles.ground} />
      {BLOCKS.map(([x, y, w, h]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx={8} className={styles.block} />
      ))}
      <rect x={150} y={278} width={80} height={74} rx={12} className={styles.park} />
      <g className={styles.road}>
        <rect x={-15} y={152} width={420} height={14} transform="rotate(6 195 159)" />
        <rect x={-15} y={251} width={420} height={12} transform="rotate(-4 195 257)" />
        <rect x={145} y={-2} width={12} height={360} transform="rotate(-8 151 178)" />
        <rect x={249} y={0} width={14} height={360} transform="rotate(5 256 180)" />
      </g>
      <polyline points={ROUTE} className={styles.routeCasing} />
      <polyline points={ROUTE} className={styles.route} />
      <g className={styles.pin}>
        <circle cx={PICKUP.x} cy={PICKUP.y} r={16.5} className={styles.pinBrand} />
        <Store x={PICKUP.x - 9} y={PICKUP.y - 9} width={18} height={18} strokeWidth={2} />
      </g>
      <g className={styles.pin}>
        <circle cx={DROP.x} cy={DROP.y} r={16.5} className={styles.pinDark} />
        <House x={DROP.x - 9} y={DROP.y - 9} width={18} height={18} strokeWidth={2} />
      </g>
      {pickupLabel && <Label x={94} y={334} text={pickupLabel} />}
      {dropLabel && <Label x={236} y={125} text={dropLabel} />}
    </svg>
  );
}
