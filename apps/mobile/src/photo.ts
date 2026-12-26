import { useEffect, useState } from 'react';
import { localPhoto, savedPhoto, fetchPhoto, type Size } from './platform/photos';
import { app, useApp } from './state';

/** Where a picture can be shown from: this phone if it is here, otherwise it is fetched once and kept. */
export function usePhoto(id: string | null | undefined, size: Size): string | null {
  const { lastSync } = useApp();
  const [got, setGot] = useState<{ key: string; uri: string } | null>(null);
  const key = `${id}-${size}`;
  const waiting = id ? app.store?.fileFor(id) : null;
  const here = !id ? null : waiting ? localPhoto(waiting) : (savedPhoto(id, size) ?? (got?.key === key ? got.uri : null));
  const other = id && !here ? savedPhoto(id, size === 'small' ? 'large' : 'small') : null;
  useEffect(() => {
    if (!id || here || !app.net) return;
    let stop = false;
    void app
      .photoFrom(id, size)
      .then((from) => fetchPhoto(id, size, from))
      .then((uri) => uri && !stop && setGot({ key, uri }))
      .catch(() => undefined);
    return () => {
      stop = true;
    };
    // A sync may have made the server reachable, or brought the picture.
  }, [id, size, key, here, lastSync]);
  return here ?? other;
}
