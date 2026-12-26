import type { RefObject } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../icons";
import { dayName } from "./bits";

/** what is being written and not sent yet, by where, so closing something never costs any words */
export const words = new Map<string, string>();

/** takes the focus the moment it appears, so not one key is lost, and only then */
export function useFocus<T extends HTMLElement>(shown: unknown = true): RefObject<T | null> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (shown) ref.current?.focus();
  }, [Boolean(shown)]);
  return ref;
}

/** says what was typed once the field is left, never halfway; Escape takes it back */
function useSettled(value: string, settle: (value: string) => void) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current && ref.current !== document.activeElement) ref.current.value = value;
  }, [value]);
  const leave = () => {
    const field = ref.current;
    if (!field || field.value === value) return;
    const { badInput, valueMissing, patternMismatch, rangeOverflow } = field.validity;
    if (badInput || valueMissing || patternMismatch || rangeOverflow) field.value = value;
    else settle(field.value);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const field = ref.current;
    if (!field || event.isComposing) return;
    if (event.key === "Enter") leave();
    if (event.key !== "Escape") return;
    event.stopPropagation();
    field.value = value;
    field.blur();
  };
  return { ref, leave, onKeyDown };
}

interface Props {
  value: string;
  onSettle: (value: string) => void;
  id?: string;
  type?: "text" | "number";
  required?: boolean;
  min?: number;
  max?: number;
  step?: string;
  maxLength?: number;
  pattern?: string;
  placeholder?: string;
  "aria-label"?: string;
}

export function Settled({ value, onSettle, ...rest }: Props) {
  const { ref, leave, onKeyDown } = useSettled(value, onSettle);
  return (
    <input
      {...(rest as object)}
      ref={ref}
      defaultValue={value}
      onBlur={leave}
      onKeyDown={onKeyDown}
    />
  );
}

/** a day as one says it. Keys write in digits, and a click opens its calendar */
export function Day({
  name,
  value,
  required,
  onSettle,
}: {
  name: string;
  value: string;
  required?: boolean;
  onSettle: (day: string) => void;
}) {
  const { ref, leave, onKeyDown } = useSettled(value, onSettle);
  const [digits, setDigits] = useState(false);
  const pointed = useRef(false);
  return (
    <span class={`day ${digits ? "digits" : ""}`}>
      <Icon name="calendar" />
      <input
        type="date"
        ref={ref}
        id={`day-${name}`}
        aria-label={name}
        defaultValue={value}
        min="1900-01-01"
        max="2099-12-31"
        required={required}
        onPointerDown={() => {
          pointed.current = true;
        }}
        onClick={(event) => event.currentTarget.showPicker()}
        onFocus={() => setDigits(!pointed.current)}
        onKeyDown={(event) => {
          pointed.current = false;
          if (event.key !== "Tab") setDigits(true);
          onKeyDown(event);
        }}
        // a day picked in the calendar is meant; one being typed isn't yet
        onInput={() => pointed.current && leave()}
        onBlur={() => {
          leave();
          pointed.current = false;
          setDigits(false);
        }}
      />
      <span class={value ? "" : "muted"} aria-hidden="true">
        {value ? dayName(value) : "None"}
      </span>
    </span>
  );
}
