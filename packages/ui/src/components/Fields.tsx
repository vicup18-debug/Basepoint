"use client";

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { AlertCircle, ChevronDown } from "lucide-react";
import { cx } from "../cx";
import styles from "./Fields.module.css";

interface FieldChrome {
  label: string;
  helper?: ReactNode;
  error?: string | null;
  className?: string;
}

function Helper({ id, helper, error }: { id: string; helper?: ReactNode; error?: string | null }) {
  if (error) {
    return (
      <p id={id} className={cx(styles.helper, styles.error)} role="alert">
        <AlertCircle aria-hidden />
        {error}
      </p>
    );
  }
  if (!helper) return null;
  return (
    <p id={id} className={styles.helper}>
      {helper}
    </p>
  );
}

export type TextFieldProps = FieldChrome & InputHTMLAttributes<HTMLInputElement>;

/** Default text input for email, name, address and any free text. */
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, helper, error, className, id, disabled, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const helperId = `${inputId}-helper`;
  return (
    <div className={cx(styles.field, error && styles.invalid, disabled && styles.disabled, className)}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
      </label>
      <div className={styles.control}>
        <input
          ref={ref}
          id={inputId}
          className={styles.input}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || helper ? helperId : undefined}
          {...rest}
        />
      </div>
      <Helper id={helperId} helper={helper} error={error} />
    </div>
  );
});

export type PhoneFieldProps = Omit<TextFieldProps, "type" | "inputMode">;

/** Phone input with fixed +234 prefix, for sign up, log in and delivery contact. */
export const PhoneField = forwardRef<HTMLInputElement, PhoneFieldProps>(function PhoneField(
  { label, helper, error, className, id, disabled, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const helperId = `${inputId}-helper`;
  return (
    <div className={cx(styles.field, error && styles.invalid, disabled && styles.disabled, className)}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
      </label>
      <div className={styles.control}>
        <span className={styles.prefix} aria-hidden>
          +234
        </span>
        <span className={styles.divider} aria-hidden />
        <input
          ref={ref}
          id={inputId}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          className={styles.input}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || helper ? helperId : undefined}
          {...rest}
        />
      </div>
      <Helper id={helperId} helper={helper} error={error} />
    </div>
  );
});

export interface SelectFieldProps extends FieldChrome, SelectHTMLAttributes<HTMLSelectElement> {
  placeholder?: string;
  options: { value: string; label: string }[];
}

/** Dropdown field (Area, City, State). */
export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, helper, error, className, id, options, placeholder, disabled, ...rest },
  ref,
) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const helperId = `${selectId}-helper`;
  return (
    <div className={cx(styles.field, error && styles.invalid, disabled && styles.disabled, className)}>
      <label htmlFor={selectId} className={styles.label}>
        {label}
      </label>
      <div className={cx(styles.control, styles.selectControl)}>
        <select
          ref={ref}
          id={selectId}
          className={cx(styles.input, styles.select)}
          disabled={disabled}
          required={placeholder ? true : rest.required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || helper ? helperId : undefined}
          {...rest}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown className={styles.chevron} aria-hidden strokeWidth={2} />
      </div>
      <Helper id={helperId} helper={helper} error={error} />
    </div>
  );
});

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: ReactNode;
}

export function Checkbox({ label, className, ...rest }: CheckboxProps) {
  return (
    <label className={cx(styles.checkbox, className)}>
      <input type="checkbox" {...rest} />
      {label}
    </label>
  );
}
