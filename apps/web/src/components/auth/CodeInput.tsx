"use client";

import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { cx } from "@sidi/ui";
import styles from "./Auth.module.css";

const LENGTH = 6;

/** Six code boxes from "Enter your code". Typing moves along; pasting a whole code fills them all. */
export function CodeInput({
  value,
  onChange,
  invalid,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    refs.current[Math.min(value.length, LENGTH - 1)]?.focus();
    // Only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Digits are kept contiguous: typing past the end appends, deleting closes the gap. */
  const setAt = (index: number, digit: string | null) => {
    if (digit === null) {
      onChange(value.slice(0, index) + value.slice(index + 1));
      return;
    }
    if (index >= value.length) onChange((value + digit).slice(0, LENGTH));
    else onChange(value.slice(0, index) + digit + value.slice(index + 1));
  };

  const onInput = (index: number, raw: string) => {
    const digits = raw.replace(/\D/g, "");
    if (!digits) return;
    if (digits.length > 1) {
      // Autofill or paste into one box.
      onChange((value.slice(0, index) + digits).slice(0, LENGTH));
      refs.current[Math.min(index + digits.length, LENGTH - 1)]?.focus();
      return;
    }
    setAt(index, digits);
    refs.current[Math.min(index, value.length) + 1]?.focus();
  };

  const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      if (value[index]) setAt(index, null);
      else if (index > 0) {
        setAt(index - 1, null);
        refs.current[index - 1]?.focus();
      }
    } else if (event.key === "ArrowLeft" && index > 0) refs.current[index - 1]?.focus();
    else if (event.key === "ArrowRight" && index < LENGTH - 1) refs.current[index + 1]?.focus();
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const digits = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, LENGTH);
    if (!digits) return;
    event.preventDefault();
    onChange(digits);
    refs.current[Math.min(digits.length, LENGTH - 1)]?.focus();
  };

  return (
    <div className={styles.codeBoxes} role="group" aria-label="6-digit code">
      {Array.from({ length: LENGTH }, (_, index) => (
        <input
          key={index}
          ref={(element) => {
            refs.current[index] = element;
          }}
          className={cx(styles.codeBox, invalid && styles.codeBoxInvalid)}
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          pattern="[0-9]*"
          maxLength={index === 0 ? LENGTH : 1}
          aria-label={`Digit ${index + 1}`}
          value={value[index] ?? ""}
          disabled={disabled}
          onChange={(event) => onInput(index, event.target.value)}
          onKeyDown={(event) => onKeyDown(index, event)}
          onPaste={onPaste}
          onFocus={(event) => event.target.select()}
        />
      ))}
    </div>
  );
}
