import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Icon, type IconName } from './Icon';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: IconName;
  kind?: 'plain' | 'line' | 'solid' | 'link';
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}
export function Button({ icon, kind = 'plain', children, className = '', ...rest }: Props) {
  return (
    <button type="button" className={`btn btn-${kind} ${className}`} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

/** Icon only: the name is its accessible name and its tooltip. */
export function IconButton({ icon, name, className = '', ...rest }: Omit<Props, 'children' | 'kind' | 'icon'> & { icon: IconName; name: string }) {
  return (
    <button type="button" className={`btn btn-icon ${className}`} aria-label={name} title={name} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

/** A choice of a few, all visible. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: readonly { value: NoInfer<T>; text: string; title?: string; disabled?: boolean }[];
  onChange(v: NoInfer<T>): void;
  disabled?: boolean;
}) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} title={o.title} disabled={disabled || o.disabled} onClick={() => onChange(o.value)}>
          {o.text}
        </button>
      ))}
    </div>
  );
}
