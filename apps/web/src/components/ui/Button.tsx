import type { ButtonHTMLAttributes, JSX } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly isLoading?: boolean;
}

/**
 * Primary action button. Disabled (and `aria-busy="true"`) while
 * `isLoading`, and stays disabled when `disabled` is explicitly passed
 * regardless of `isLoading`. The accessible name always comes from
 * `children`.
 */
export function Button({ isLoading = false, disabled = false, className, ...rest }: ButtonProps): JSX.Element {
  return (
    <button
      {...rest}
      disabled={disabled || isLoading}
      aria-busy={isLoading ? 'true' : undefined}
      className={`inline-flex items-center justify-center rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60 ${className ?? ''}`}
    />
  );
}
