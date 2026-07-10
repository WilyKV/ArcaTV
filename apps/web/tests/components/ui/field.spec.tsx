/**
 * RED phase — T2 (Module C, front, auth screens).
 *
 * Production code under test does not exist yet:
 *   - src/components/ui/Field.tsx
 *   - src/components/ui/Button.tsx
 *   - src/components/ui/ErrorBanner.tsx
 *
 * These are pure presentational components with no dependency on auth,
 * router or i18n, so they are rendered directly with no providers and no
 * mocks. We assert on real DOM/a11y semantics (label/input association,
 * aria-invalid, aria-describedby, role="alert", aria-busy) rather than on
 * markup shape, so the tests stay valid regardless of the exact internal
 * structure the developer picks in Green.
 *
 * Contract assumed for Field (documented here for the Green implementation):
 *   <Field id="email" label="Email" error?: string ...inputProps />
 *   - renders a <label htmlFor={id}> containing `label`
 *   - renders an <input id={id}> (via the internal Input component)
 *   - when `error` is set: input gets aria-invalid="true" and
 *     aria-describedby pointing at a `role="alert"` element that contains
 *     the error text
 *   - when `error` is absent: no aria-invalid="true", no alert rendered
 *   - any other prop (type, value, onChange, ...) is forwarded to the input
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { Button } from '../../../src/components/ui/Button.js';
import { ErrorBanner } from '../../../src/components/ui/ErrorBanner.js';
import { Field } from '../../../src/components/ui/Field.js';

describe('Field', () => {
  it('should associate the label with the input via htmlFor/id', () => {
    render(<Field id="email" label="Email" />);

    const input = screen.getByLabelText('Email');

    expect(input.tagName).toBe('INPUT');
    expect(input).toHaveAttribute('id', 'email');
  });

  it('should not mark the input invalid and should not render an alert when there is no error', () => {
    render(<Field id="email" label="Email" />);

    const input = screen.getByLabelText('Email');

    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('should mark the input as aria-invalid and render a role="alert" message linked via aria-describedby when there is an error', () => {
    render(<Field id="email" label="Email" error="Email is invalid" />);

    const input = screen.getByLabelText('Email');
    const alert = screen.getByRole('alert');

    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(alert).toHaveTextContent('Email is invalid');
    expect(input.getAttribute('aria-describedby')).toBe(alert.id);
  });

  it('should forward extra input props (type, value, onChange) to the underlying input', () => {
    function handleChange(): void {
      // no-op: only used to make the input a controlled component for this assertion
    }

    render(<Field id="password" label="Password" type="password" value="secret" onChange={handleChange} />);

    const input = screen.getByLabelText<HTMLInputElement>('Password');

    expect(input).toHaveAttribute('type', 'password');
    expect(input.value).toBe('secret');
  });
});

describe('Button', () => {
  it('should render its children as the accessible name and be enabled by default', () => {
    render(<Button type="button">Save</Button>);

    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('should be disabled and expose aria-busy="true" when isLoading is true', () => {
    render(
      <Button type="submit" isLoading>
        Save
      </Button>,
    );

    const button = screen.getByRole('button');

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('should stay disabled when disabled is explicitly passed even without isLoading', () => {
    render(
      <Button type="button" disabled>
        Save
      </Button>,
    );

    expect(screen.getByRole('button')).toBeDisabled();
  });
});

describe('ErrorBanner', () => {
  it('should render the message inside a role="alert" element', () => {
    render(<ErrorBanner message="Something went wrong" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('should render nothing when there is no message', () => {
    render(<ErrorBanner message={undefined} />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
