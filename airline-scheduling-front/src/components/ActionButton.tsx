import { Children, isValidElement } from 'react';
import type { ButtonHTMLAttributes } from 'react';

export type ActionButtonIntent = 'edit' | 'delete' | 'approve' | 'complete' | 'warning' | 'neutral';

export interface ActionButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  intent: ActionButtonIntent;
  label: string;
  iconOnly?: boolean;
  menuItem?: boolean;
}

export function ActionButton({
  intent,
  label,
  iconOnly = false,
  menuItem = false,
  title,
  className = '',
  children,
  ...buttonProps
}: ActionButtonProps) {
  const classes = menuItem
    ? ['ui-action-menu-item', `ui-action-menu-item--${intent}`, className]
        .filter(Boolean)
        .join(' ')
    : [
        'ui-action-button',
        `ui-action-button--${intent}`,
        iconOnly ? 'ui-action-button--icon' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ');
  const icons = Children.toArray(children).filter(isValidElement);

  return (
    <button
      {...buttonProps}
      aria-label={label}
      title={title ?? (iconOnly ? label : undefined)}
      role={menuItem ? 'menuitem' : undefined}
      className={classes}
    >
      {menuItem ? (
        <>
          {icons}
          <span className="ui-action-menu-item__label">{label}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
