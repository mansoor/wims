import { t } from '@wims/core';
import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useRead } from '../api';
import { Page } from '../page';
import { useSpace } from '../space';
import { Button, Check, Choice, Empty, Load, Select, Stepper } from '../ui';

type Sheet = { page: [number, number]; at: [number, number]; size: [number, number]; step: [number, number]; grid: [number, number] };
/** Label sheets, in millimeters. */
const SHEETS: Record<string, Sheet> = {
  '5160': { page: [215.9, 279.4], at: [4.8, 12.7], size: [66.7, 25.4], step: [69.85, 25.4], grid: [3, 10] },
  '5163': { page: [215.9, 279.4], at: [4, 12.7], size: [101.6, 50.8], step: [106.4, 50.8], grid: [2, 5] },
  L7160: { page: [210, 297], at: [7.2, 15.1], size: [63.5, 38.1], step: [66.04, 38.1], grid: [3, 7] },
  a4: { page: [210, 297], at: [0, 0.5], size: [70, 37], step: [70, 37], grid: [3, 8] },
};
type Label = { id: string; name: string; code: string; path: string };

/** The square code holds only the place's permanent ID, so labels outlive address and name changes. */ // LOC-7, NET-7, WEB-9
export default function Labels() {
  const { space } = useSpace();
  const [params] = useSearchParams();
  const only = params.get('place');
  const tree = useRead('place.tree', { workspaceId: space.id });
  const [sheet, setSheet] = useState('5160');
  const [skip, setSkip] = useState(0);
  const [kind, setKind] = useState<'container' | 'all'>(only ? 'all' : 'container');
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const places = useMemo(() => tree.data?.places ?? [], [tree.data]);
  const byId = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);
  const path = (id: string | null): string => {
    const p = id ? byId.get(id) : undefined;
    return p ? [path(p.parentId), p.name].filter(Boolean).join(' › ') : '';
  };
  const inside = (id: string | null): boolean => !only || id === only || (!!id && inside(byId.get(id)?.parentId ?? null));
  const list = places.filter((p) => inside(p.id) && (kind === 'all' || p.type === 'container'));
  const on = chosen ?? new Set(only ? [only] : list.map((p) => p.id));
  const labels: Label[] = list.filter((p) => on.has(p.id)).map((p) => ({ id: p.id, name: p.name, code: p.code, path: path(p.parentId) }));
  const s = SHEETS[sheet]!;
  const perPage = s.grid[0] * s.grid[1];
  return (
    <Page
      title={t('Print labels')}
      sub={t('Scan one with the phone app to see what’s inside')}
      search={false}
      actions={
        <Button kind="primary" className="no-print" disabled={!labels.length} onClick={() => window.print()}>
          {labels.length === 1 ? t('Print 1 label') : t('Print {n} labels', { n: labels.length })}
        </Button>
      }
    >
      <Load q={tree}>
        {() => (
          <div className="label-page">
            <div className="stack no-print">
              <Select label={t('Label sheet')} value={sheet} onChange={(e) => (setSheet(e.target.value), setSkip(0))}>
                <option value="5160">{t('Avery 5160: 30 small, US Letter')}</option>
                <option value="5163">{t('Avery 5163: 10 large, US Letter')}</option>
                <option value="L7160">{t('Avery L7160: 21, A4')}</option>
                <option value="a4">{t('Plain A4 to cut: 24')}</option>
              </Select>
              <Stepper label={t('Labels already used on the first sheet')} min={0} max={perPage - 1} value={skip} onChange={setSkip} />
              <Choice
                label={t('Show')}
                value={kind}
                onChange={(v) => (setKind(v), setChosen(null))}
                options={[
                  { value: 'container', label: t('Bins and boxes') },
                  { value: 'all', label: t('Every place') },
                ]}
              />
              {list.length ? (
                <>
                  <div className="line">
                    <Button kind="text" onClick={() => setChosen(new Set(list.map((p) => p.id)))}>
                      {t('Tick all')}
                    </Button>
                    <Button kind="text" onClick={() => setChosen(new Set())}>
                      {t('Untick all')}
                    </Button>
                  </div>
                  <div>
                    {list.map((p) => (
                      <Check
                        key={p.id}
                        label={p.name}
                        hint={path(p.parentId)}
                        checked={on.has(p.id)}
                        onChange={(e) => {
                          const next = new Set(on);
                          if (e.target.checked) next.add(p.id);
                          else next.delete(p.id);
                          setChosen(next);
                        }}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <Empty>{t('There are no bins or boxes yet.')}</Empty>
              )}
            </div>
            <style>{`@page{size:${s.page[0]}mm ${s.page[1]}mm;margin:0}`}</style>
            <div className="sheets" aria-label={t('Preview')} role="img">
              {Array.from({ length: Math.max(1, Math.ceil((labels.length + skip) / perPage)) }, (_, n) => (
                <div key={n} className="sheet" style={{ width: `${s.page[0]}mm`, height: `${s.page[1]}mm` }}>
                  {labels.map((l, i) => {
                    const spot = i + skip - n * perPage;
                    if (spot < 0 || spot >= perPage) return null;
                    const [col, row] = [spot % s.grid[0], Math.floor(spot / s.grid[0])];
                    return (
                      <div
                        key={l.id}
                        className="sticker"
                        style={{
                          left: `${s.at[0] + col * s.step[0]}mm`,
                          top: `${s.at[1] + row * s.step[1]}mm`,
                          width: `${s.size[0]}mm`,
                          height: `${s.size[1]}mm`,
                        }}
                      >
                        <Square text={l.id} />
                        <span>
                          <b>{l.name}</b>
                          <i>{l.code}</i>
                          <small>{l.path}</small>
                        </span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </Load>
    </Page>
  );
}
function Square({ text }: { text: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    void QRCode.toDataURL(text, { margin: 1, errorCorrectionLevel: 'M', scale: 8 }).then(setSvg);
  }, [text]);
  return svg ? <img src={svg} alt="" data-place={text} /> : null;
}
