import type { InputHTMLAttributes, JSX } from 'react';

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

/**
 * Base styled text input, dark-theme (slate) to match HomePage. Forwards
 * every native input prop (type, value, onChange, aria-*, ...) untouched —
 * `Field` is the component responsible for wiring label/error semantics.
 */
export function Input(props: InputProps): JSX.Element {
  return (
    <input
      {...props}
      className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-60"
    />
  );
}
