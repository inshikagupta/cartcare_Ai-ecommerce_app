import { useId } from 'react';

const fieldClasses = (error) =>
  [
    'block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400',
    'focus:outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500',
    error ? 'border-red-400 focus:border-red-500 focus:ring-red-200' : 'border-slate-300 focus:border-brand-500 focus:ring-brand-100',
  ].join(' ');

/** Label + control + hint/error, wired with ids for screen readers. */
function Field({ label, hint, error, required, children, id }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-slate-700">
          {label}
          {required && <span className="ml-0.5 text-red-500">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : (
        hint && <p id={`${id}-hint`} className="text-xs text-slate-500">{hint}</p>
      )}
    </div>
  );
}

const describedBy = (id, error, hint) => (error ? `${id}-error` : hint ? `${id}-hint` : undefined);

export function Input({ label, hint, error, required, id: idProp, className = '', ...props }) {
  const generated = useId();
  const id = idProp || generated;
  return (
    <Field label={label} hint={hint} error={error} required={required} id={id}>
      <input id={id} required={required} aria-invalid={Boolean(error)} aria-describedby={describedBy(id, error, hint)} className={`${fieldClasses(error)} ${className}`} {...props} />
    </Field>
  );
}

export function Textarea({ label, hint, error, required, id: idProp, className = '', rows = 4, ...props }) {
  const generated = useId();
  const id = idProp || generated;
  return (
    <Field label={label} hint={hint} error={error} required={required} id={id}>
      <textarea id={id} rows={rows} required={required} aria-invalid={Boolean(error)} aria-describedby={describedBy(id, error, hint)} className={`${fieldClasses(error)} ${className}`} {...props} />
    </Field>
  );
}

export function Select({ label, hint, error, required, id: idProp, className = '', options, placeholder, ...props }) {
  const generated = useId();
  const id = idProp || generated;
  return (
    <Field label={label} hint={hint} error={error} required={required} id={id}>
      <select id={id} required={required} aria-invalid={Boolean(error)} aria-describedby={describedBy(id, error, hint)} className={`${fieldClasses(error)} ${className}`} {...props}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
