import { APP_NAME, t } from '@wims/core';
import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Icon } from './ui';

/** The heading every page has, with the search box and the page's own buttons. */
export function Page({
  title,
  sub,
  actions,
  children,
  search = true,
  className,
}: {
  title: string;
  sub?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  search?: boolean;
  className?: string;
}) {
  const h = useRef<HTMLHeadingElement>(null);
  const path = useLocation().pathname;
  const navigate = useNavigate();
  const first = useRef(true);
  useEffect(() => {
    document.title = `${title} · ${APP_NAME}`;
  }, [title]);
  useEffect(() => {
    // Screen readers hear the new page's name. The first page is left alone.
    if (first.current && window.history.length < 2) first.current = false;
    else h.current?.focus({ preventScroll: true });
  }, [path]);
  return (
    <div className={className}>
      <div className="top">
        <div>
          <h1 ref={h} tabIndex={-1}>
            {title}
          </h1>
          {sub && <div className="sub">{sub}</div>}
        </div>
        {search && (
          <form
            role="search"
            className="top-search"
            onSubmit={(e) => {
              e.preventDefault();
              const q = String(new FormData(e.currentTarget).get('q') ?? '').trim();
              if (q) void navigate(`/?q=${encodeURIComponent(q)}`);
            }}
          >
            <label className="search">
              <span className="sr">{t('Search items and places')}</span>
              <Icon name="search" />
              <input name="q" type="search" placeholder={t('Search items and places')} />
            </label>
          </form>
        )}
        {actions && <div className="line">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
