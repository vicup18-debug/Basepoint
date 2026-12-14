import { Check } from "lucide-react";
import type { TrackerStepDto } from "@sidi/shared";
import { cx } from "@sidi/ui";
import { capitalise, formatPlaced, formatTime, relativeDay } from "@/lib/format";
import styles from "./Tracker.module.css";

/** When a step happened: "Just now", "Today, 10:02am" for the first step, then "10:10am" (or "28 Sep, 10:10am"). */
function stepTime(at: string, index: number, firstAt: string | null, now: Date): string {
  if (now.getTime() - new Date(at).getTime() < 2 * 60_000) return "Just now";
  if (index === 0) return capitalise(formatPlaced(at, now));
  if (firstAt && relativeDay(at, now) === relativeDay(firstAt, now)) return formatTime(at);
  return formatPlaced(at, now);
}

/** Vertical order tracker, built from the "Tracker step" component (Done, Current, Upcoming). */
export function Tracker({ steps, now = new Date() }: { steps: TrackerStepDto[]; now?: Date }) {
  const firstAt = steps[0]?.at ?? null;
  return (
    <ol className={styles.steps}>
      {steps.map((step, index) => (
        <li
          key={step.label}
          className={cx(styles.step, step.state === "done" && styles.done, step.state === "current" && styles.current)}
          aria-current={step.state === "current" ? "step" : undefined}
        >
          <span className={styles.rail} aria-hidden>
            <span className={styles.dot}>{step.state === "done" && <Check strokeWidth={3} />}</span>
            <span className={styles.line} />
          </span>
          <span className={styles.text}>
            <span className={styles.label}>
              {step.label}
              {step.state === "done" && <span className="visually-hidden"> (done)</span>}
            </span>
            {step.state === "current" && step.detail ? (
              <span className={styles.detailCurrent}>{step.detail}</span>
            ) : (
              step.at && <span className={styles.detail}>{stepTime(step.at, index, firstAt, now)}</span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
