"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronRight } from "lucide-react";
import { cx } from "@sidi/ui";
import styles from "./SlideToConfirm.module.css";

const DONE_AT = 0.85;

/**
 * "Slide when delivered": a swipe, not a tap, so a delivery can't be marked by accident on the move.
 * Keyboard: focus the knob and press the right arrow (or End).
 */
export function SlideToConfirm({
  label,
  onConfirm,
  disabled,
}: {
  label: string;
  onConfirm: () => void;
  disabled?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const start = useRef<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  const max = () => (track.current ? track.current.clientWidth - 64 : 1);

  const onDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    start.current = event.clientX - offset;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (start.current === null) return;
    setOffset(Math.min(max(), Math.max(0, event.clientX - start.current)));
  };
  const onUp = () => {
    if (start.current === null) return;
    start.current = null;
    setDragging(false);
    if (offset >= max() * DONE_AT) {
      setOffset(max());
      onConfirm();
      window.setTimeout(() => setOffset(0), 600);
    } else setOffset(0);
  };
  const onKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === "ArrowRight" || event.key === "End") {
      event.preventDefault();
      onConfirm();
    }
  };

  const progress = offset / max();
  return (
    <div ref={track} className={cx(styles.track, disabled && styles.disabled)}>
      <span className={styles.label} style={{ opacity: Math.max(0, 1 - progress * 1.6) }}>
        {label}
      </span>
      <button
        type="button"
        role="slider"
        aria-label={`${label}: slide right, or press the right arrow`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        disabled={disabled}
        className={cx(styles.knob, dragging && styles.dragging)}
        style={{ transform: `translateX(${offset}px)` }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        <ChevronRight aria-hidden strokeWidth={2} />
      </button>
    </div>
  );
}
