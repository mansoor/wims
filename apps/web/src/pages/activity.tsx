import { activitySentence, capitalized, dayText, detailText, t, timeText, type HistoryEntry } from '@wims/core';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { read } from '../api';
import { Page } from '../page';
import { useSpace } from '../space';
import { Button, Empty, ErrorNote, Loading } from '../ui';

// MEM-4
export function Activity() {
  const { space, me } = useSpace();
  const q = useInfiniteQuery({
    queryKey: ['activity.list', space.id],
    queryFn: ({ pageParam }) => read('activity.list', { workspaceId: space.id, limit: 50, ...(pageParam ? { before: pageParam } : {}) }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const entries = q.data?.pages.flatMap((p) => p.entries) ?? [];
  const days = new Map<string, HistoryEntry[]>();
  for (const e of entries) {
    const day = capitalized(dayText(e.at, undefined, true));
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  return (
    <Page
      title={t('Activity')}
      sub={
        me.historyMonths
          ? t('Who changed what in {name}. Kept for {n} months.', { name: space.name, n: me.historyMonths })
          : t('Who changed what in {name}.', { name: space.name })
      }
      className="narrow-page"
    >
      {q.error ? (
        <ErrorNote error={q.error} retry={() => void q.refetch()} />
      ) : !q.data ? (
        <Loading />
      ) : (
        !entries.length && (
          <div className="card">
            <Empty>{t('Nothing has happened yet.')}</Empty>
          </div>
        )
      )}
      {[...days].map(([day, list]) => (
        <section key={day}>
          <div className="section-head">
            <h2>{day}</h2>
          </div>
          <ul className="card rows">
            {list.map((e) => {
              const to = e.type === 'deleted' ? null : e.itemId ? `/items/${e.itemId}` : e.placeId ? `/places/${e.placeId}` : null;
              const detail = detailText(e);
              return (
                <li key={e.id} className="row">
                  <span className="body">
                    {to ? <Link to={to}>{activitySentence(e)}</Link> : <b>{activitySentence(e)}</b>}
                    {detail && <small>{detail}</small>}
                  </span>
                  <small>{timeText(e.at)}</small>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {q.hasNextPage && (
        <Button busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          {t('Show earlier')}
        </Button>
      )}
    </Page>
  );
}
