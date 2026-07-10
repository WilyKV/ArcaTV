import type { JSX } from 'react';

import { Input, type InputProps } from './Input.js';

export interface FieldProps extends Omit<InputProps, 'id'> {
  readonly id: string;
  readonly label: string;
  readonly error?: string | undefined;
}

/**
 * Labelled form field: `<label htmlFor>` + `Input`, plus an optional
 * `role="alert"` error message wired to the input via `aria-describedby`.
 * All extra props (type, value, onChange, ...) are forwarded to `Input`.
 */
export function Field({ id, label, error, ...inputProps }: FieldProps): JSX.Element {
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-slate-300">
        {label}
      </label>
      <Input
        {...inputProps}
        id={id}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      {error !== undefined && (
        <p id={errorId} role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
