"use client";

import React, { useState } from "react";
import { Input } from "@/components/ui/input";

export interface NumericFieldProps
  extends Omit<
    React.ComponentProps<typeof Input>,
    "type" | "value" | "onChange" | "inputMode" | "min" | "max"
  > {
  value: number;
  onValueChange: (nextValue: number) => void;
  allowDecimal?: boolean;
  min?: number;
  max?: number;
  clearOnZero?: boolean;
  emptyFallbackValue?: number;
  onEnter?: () => void;
}

/**
 * Mobile-safe numeric text input that avoids iOS Safari's `type="number"` cursor-jump
 * and stuck leading-zero (`010`) quirks, supports comma decimals (`,` -> `.`), and
 * commits parsed values immediately without snapping `""` back to `0` mid-edit.
 */
export function NumericField({
  value,
  onValueChange,
  allowDecimal = false,
  min = 0,
  max,
  clearOnZero = true,
  emptyFallbackValue,
  onEnter,
  onFocus,
  onBlur,
  onKeyDown,
  ...rest
}: NumericFieldProps) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState("");

  const clampValue = (num: number): number => {
    let next = num;
    if (Number.isFinite(min)) next = Math.max(min, next);
    if (typeof max === "number" && Number.isFinite(max)) next = Math.min(max, next);
    return allowDecimal ? Math.round(next * 100) / 100 : Math.round(next);
  };

  const sanitizeDraft = (raw: string): string => {
    let normalized = raw.replace(/,/g, ".");
    normalized = allowDecimal
      ? normalized.replace(/[^0-9.]/g, "")
      : normalized.replace(/[^0-9]/g, "");

    if (allowDecimal) {
      const dotIdx = normalized.indexOf(".");
      if (dotIdx !== -1) {
        normalized =
          normalized.slice(0, dotIdx + 1) +
          normalized.slice(dotIdx + 1).replace(/\./g, "");
      }
      if (normalized.startsWith(".")) {
        normalized = `0${normalized}`;
      }
    }

    // Strip leading zeroes before non-decimal digits so "010" -> "10" and "00" -> "0"
    if (/^0\d/.test(normalized)) {
      normalized = normalized.replace(/^0+(?=\d)/, "");
    }
    return normalized;
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(true);
    const inputEl = e.currentTarget;
    if (clearOnZero && value === 0) {
      setDraft("");
    } else {
      const initial = Number.isFinite(value) ? String(value) : "";
      setDraft(initial);
      window.requestAnimationFrame(() => {
        try {
          inputEl.setSelectionRange(0, inputEl.value.length);
        } catch {
          // Ignore selection errors on unsupported inputs
        }
      });
    }
    onFocus?.(e);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = sanitizeDraft(e.target.value);
    setDraft(cleaned);

    if (cleaned === "" || cleaned === ".") {
      onValueChange(clampValue(emptyFallbackValue ?? min ?? 0));
      return;
    }

    const parsed = allowDecimal ? parseFloat(cleaned) : parseInt(cleaned, 10);
    if (Number.isFinite(parsed)) {
      onValueChange(clampValue(parsed));
    }
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(false);
    const cleaned = sanitizeDraft(draft);
    if (cleaned === "" || cleaned === ".") {
      const fallback = clampValue(emptyFallbackValue ?? min ?? 0);
      onValueChange(fallback);
    } else {
      const parsed = allowDecimal ? parseFloat(cleaned) : parseInt(cleaned, 10);
      if (Number.isFinite(parsed)) {
        onValueChange(clampValue(parsed));
      }
    }
    onBlur?.(e);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
      onEnter?.();
    }
    onKeyDown?.(e);
  };

  return (
    <Input
      {...rest}
      type="text"
      inputMode={allowDecimal ? "decimal" : "numeric"}
      pattern={allowDecimal ? "[0-9]*[.,]?[0-9]*" : "[0-9]*"}
      autoComplete="off"
      placeholder={rest.placeholder ?? (clearOnZero ? "0" : undefined)}
      value={focused ? draft : String(value)}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    />
  );
}
