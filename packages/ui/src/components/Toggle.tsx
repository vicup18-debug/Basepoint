"use client";

import type { InputHTMLAttributes } from "react";
import { cx } from "../cx";
import styles from "./Toggle.module.css";

export interface ToggleProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role"> {
  /** Accessible name when there's no visible label next to it. */
  label?: string;
}

/** On/off switch for settings that take effect immediately (notification preferences). */
export function Toggle({ className, label, ...rest }: ToggleProps) {
  return (
    <span className={cx(styles.toggle, className)}>
      <input type="checkbox" role="switch" aria-label={label} className={styles.input} {...rest} />
      <span className={styles.track} aria-hidden>
        <span className={styles.knob} />
      </span>
    </span>
  );
}
