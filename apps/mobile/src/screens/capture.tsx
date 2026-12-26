import { LIMITS, colors, t, tn, whenText } from '@wims/core';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAi } from '../ai';
import { newId } from '../ids';
import { NoCamera, PlacePicker, type Picked } from '../parts';
import { dropVideo, framesFrom, keepVideo } from '../platform/video';
import { app, useAction, useApp, useRead, useSpace } from '../state';
import { Btn, Check, Empty, Field, Icon, IconBtn, Line, Muted, Outcome, Row, Rows, Screen, Sheet, Tile, Txt } from '../ui';

const DARK = '#0B1310';
const PANEL = '#22302B';

/** The camera runs only while its screen is in front. */
function useFront() {
  const [front, setFront] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFront(true);
      return () => setFront(false);
    }, []),
  );
  return front;
}
/** The live picture, or what to do when the camera can't be used. */
function Finder({ camera, video, hint }: { camera: RefObject<CameraView | null>; video?: boolean; hint: string }) {
  const [permission, ask] = useCameraPermissions();
  const front = useFront();
  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) void ask();
  }, [permission, ask]);
  return (
    <View style={{ flex: 1, minHeight: 140, borderRadius: 18, overflow: 'hidden', backgroundColor: PANEL, justifyContent: 'flex-end' }}>
      {permission?.granted && front && (
        <CameraView
          ref={camera}
          mode={video ? 'video' : 'picture'}
          mute
          videoQuality="1080p"
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        />
      )}
      <View style={{ padding: 14 }}>
        {permission && !permission.granted && !permission.canAskAgain ? (
          <NoCamera />
        ) : (
          <View style={{ backgroundColor: '#0D1512D9', borderRadius: 14, padding: 13 }}>
            <Txt color="#fff" center accessibilityLiveRegion="polite">
              {hint}
            </Txt>
          </View>
        )}
      </View>
    </View>
  );
}
const Shutter = ({ label, busy, recording, onPress }: { label: string; busy?: boolean; recording?: boolean; onPress: () => void }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ busy: !!busy, disabled: !!busy }}
    disabled={busy}
    onPress={onPress}
    style={{ width: 78, height: 78, borderRadius: 39, borderWidth: 5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}
  >
    {recording ? (
      <View style={{ width: 32, height: 32, borderRadius: 7, backgroundColor: colors.highlight }} />
    ) : (
      <View
        style={{
          width: 58,
          height: 58,
          borderRadius: 29,
          backgroundColor: colors.highlight,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {busy && <ActivityIndicator color={colors.ink} />}
      </View>
    )}
  </Pressable>
);
const Dark = ({ children }: { children: ReactNode }) => (
  <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: DARK }}>
    <View style={{ flex: 1, paddingHorizontal: 18, paddingBottom: 14, gap: 12 }}>{children}</View>
  </SafeAreaView>
);
const Top = ({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) => (
  <Line wrap={false} gap={4} style={{ minHeight: 52, marginHorizontal: -8 }}>
    {onBack ? <IconBtn icon="left" color="#fff" label={t('Back')} onPress={onBack} /> : <View style={{ width: 10 }} />}
    <Txt size={20} w={700} color="#fff" accessibilityRole="header" style={{ flex: 1 }}>
      {title}
    </Txt>
    {right}
  </Line>
);
async function pickSaved(many: boolean, limit: number) {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: many,
    selectionLimit: many ? limit : 1,
    quality: 1,
    exif: false,
  });
  return r.canceled ? [] : r.assets.map((a) => a.uri);
}
const nPhotos = (n: number) => tn(n, '1 photo', '{count} photos');

/** The camera opens for a whole shelf. One item is one tap away, and so is everything that needs no camera. */ // BLK-1, BLK-2
export function AddCamera({ tab }: { tab?: boolean }) {
  const p = useLocalSearchParams<{ place?: string }>();
  const { space, edits } = useSpace();
  const router = useRouter();
  const given = useRead('place.get', { id: p.place ?? '' }, !!p.place).data;
  const [chosen, setChosen] = useState<(Picked & { space: string }) | null>(() =>
    given ? { id: given.id, name: given.name, path: given.path, space: given.workspaceId } : null,
  );
  // A place belongs to one workspace, so it is forgotten when another one is opened.
  const place = chosen?.space === space.id ? chosen : null;
  const [mode, setMode] = useState<'shelf' | 'one'>('shelf');
  const [photos, setPhotos] = useState<string[]>([]);
  const [open, setOpen] = useState<'place' | 'more' | 'photos' | null>(null);
  const camera = useRef<CameraView>(null);
  const drafts = useRead('scan.list', { workspaceId: space.id }, edits).data ?? [];
  const ai = useAi('items');
  const shoot = useAction();
  const act = useAction();
  if (!edits)
    return (
      <Screen title={t('Add')} back={!tab}>
        <Empty>{t('You can look at {name}, but not add to it.', { name: space.name })}</Empty>
      </Screen>
    );
  const take = (uris: string[]) => {
    if (!uris.length) return;
    if (mode === 'one') router.push({ pathname: '/add/one', params: { photo: uris[0]!, ...(place?.id ? { place: place.id } : {}) } });
    else setPhotos((old) => [...old, ...uris].slice(0, LIMITS.scanPhotos));
  };
  const press = () =>
    void shoot.run(async () => {
      const shot = camera.current ? await camera.current.takePictureAsync({ quality: 0.9, exif: false }) : null;
      take(shot ? [shot.uri] : await pickSaved(mode === 'shelf', LIMITS.scanPhotos));
    });
  const go = () =>
    void act.run(async () => {
      const ask = ai.on && (await ai.allow());
      const id = newId();
      await app.change('scan.create', { id, workspaceId: space.id, purpose: 'shelf', placeId: place?.id ?? null });
      for (const uri of photos) await app.addPhoto(space.id, 'scan', id, uri);
      if (ask) app.identify(id);
      setPhotos([]);
      router.push(`/scan/${id}`);
    });
  const to = (path: string) => {
    setOpen(null);
    router.push(path as never);
  };
  const withPlace = place?.id ? `?place=${place.id}` : '';
  return (
    <Dark>
      <Top
        title={mode === 'shelf' ? t('Photograph a shelf') : t('Photograph one item')}
        onBack={tab ? undefined : () => (router.canGoBack() ? router.back() : router.replace('/'))}
        right={
          <Btn kind="text" small color="#fff" label={t('Other ways to add')} onPress={() => setOpen('more')}>
            {t('Other ways')}
          </Btn>
        }
      />
      <Line wrap={false} style={{ backgroundColor: PANEL, borderRadius: 14, paddingLeft: 16, paddingRight: 8, paddingVertical: 8 }}>
        <View style={{ flex: 1 }}>
          <Txt size={14} color="#C9D4CF">
            {t('Adding to')}
          </Txt>
          <Txt w={700} color="#fff">
            {place?.path ?? t('{space}, Unsorted', { space: space.name })}
          </Txt>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Change place')}
          onPress={() => setOpen('place')}
          style={{ minHeight: 46, paddingHorizontal: 16, borderRadius: 11, backgroundColor: '#3C4C46', justifyContent: 'center' }}
        >
          <Txt w={700} color="#fff">
            {t('Change')}
          </Txt>
        </Pressable>
      </Line>
      <Finder
        camera={camera}
        hint={mode === 'shelf' ? t('Fit in as much as you can. For a wide rack, take a few photos.') : t('Put the item in the middle.')}
      />
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: PANEL, borderRadius: 14, padding: 4 }}>
        {(['shelf', 'one'] as const).map((m) => (
          <Pressable
            key={m}
            accessibilityRole="tab"
            aria-selected={m === mode}
            accessibilityState={{ selected: m === mode }}
            onPress={() => setMode(m)}
            style={{
              flex: 1,
              minHeight: 46,
              borderRadius: 11,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: m === mode ? colors.highlight : 'transparent',
            }}
          >
            <Txt w={700} color={m === mode ? colors.ink : '#fff'}>
              {m === 'shelf' ? t('Whole shelf') : t('One item')}
            </Txt>
          </Pressable>
        ))}
      </View>
      <Outcome act={shoot} />
      {!open && <Outcome act={act} />}
      <Line wrap={false} gap={8} style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1, alignItems: 'flex-start' }}>
          {mode === 'shelf' && photos.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('{photos} taken. Look at them.', { photos: nPhotos(photos.length) })}
              onPress={() => setOpen('photos')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54 }}
            >
              <Image source={{ uri: photos.at(-1)! }} accessible={false} alt="" style={{ width: 52, height: 52, borderRadius: 11 }} />
              <Txt color="#fff" style={{ flexShrink: 1 }}>
                {nPhotos(photos.length)}
              </Txt>
            </Pressable>
          ) : (
            <Btn
              kind="text"
              small
              color="#fff"
              label={t('Choose from your photos')}
              onPress={() => void shoot.run(async () => take(await pickSaved(mode === 'shelf', LIMITS.scanPhotos)))}
            >
              {t('Your photos')}
            </Btn>
          )}
        </View>
        <Shutter label={t('Take a photo')} busy={shoot.busy || (mode === 'shelf' && photos.length >= LIMITS.scanPhotos)} onPress={press} />
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          {mode === 'shelf' && photos.length > 0 && (
            <Btn busy={act.busy && !ai.asking} onPress={go}>
              {ai.on ? t('Find items') : t('Mark items')}
            </Btn>
          )}
        </View>
      </Line>
      {ai.question}
      {open === 'place' && (
        <PlacePicker
          workspaceId={space.id}
          title={t('Where are these things?')}
          none={t('Unsorted')}
          onClose={() => setOpen(null)}
          onPick={(v) => {
            setChosen(v.id ? { ...v, space: space.id } : null);
            setOpen(null);
          }}
        />
      )}
      {open === 'photos' && (
        <Sheet title={nPhotos(photos.length)} onClose={() => setOpen(null)}>
          <Line>
            {photos.map((uri, i) => (
              <View key={uri}>
                <Image
                  source={{ uri }}
                  accessible
                  accessibilityLabel={t('Photo {n}', { n: i + 1 })}
                  alt={t('Photo {n}', { n: i + 1 })}
                  style={{ width: 148, height: 148, borderRadius: 14 }}
                />
                <View style={{ position: 'absolute', right: 4, top: 4, backgroundColor: colors.surface, borderRadius: 22 }}>
                  <IconBtn
                    icon="x"
                    label={t('Remove photo {n}', { n: i + 1 })}
                    onPress={() => {
                      const left = photos.filter((x) => x !== uri);
                      setPhotos(left);
                      if (!left.length) setOpen(null);
                    }}
                  />
                </View>
              </View>
            ))}
          </Line>
          {photos.length < LIMITS.scanPhotos && (
            <Btn onPress={() => void shoot.run(async () => take(await pickSaved(true, LIMITS.scanPhotos - photos.length)))}>
              {t('Choose from your photos')}
            </Btn>
          )}
        </Sheet>
      )}
      {open === 'more' && (
        <Sheet title={t('Other ways to add')} onClose={() => setOpen(null)}>
          <Rows>
            <Row
              left={<Icon name="pencil" />}
              title={t('Type one item')}
              lines={t('With or without photos')}
              onPress={() => to(`/add/one${withPlace}`)}
            />
            <Row
              left={<Icon name="camera" />}
              title={t('Scan a room')}
              lines={t('Finds its racks, cabinets and bins')}
              onPress={() => to('/scan/room')}
            />
            <Row
              left={<Icon name="home" />}
              title={t('Add a place')}
              lines={t('Type a room, a rack or a bin')}
              onPress={() => to('/place/new')}
            />
            {drafts.length > 0 && (
              <Row
                left={<Icon name="list" />}
                title={t('Not finished yet')}
                lines={tn(drafts.length, '1 review to go on with', '{count} reviews to go on with')}
                onPress={() => to('/scan')}
              />
            )}
          </Rows>
        </Sheet>
      )}
    </Dark>
  );
}

/** Reviews that were started and not finished, by anyone in the workspace. */ // BLK-13, SCN-7
export function Drafts() {
  const { space } = useSpace();
  const router = useRouter();
  const a = useApp();
  const list = useRead('scan.list', { workspaceId: space.id }).data ?? [];
  return (
    <Screen title={t('Not finished yet')}>
      {list.length ? (
        <Rows>
          {list.map((x) => (
            <Row
              key={x.id}
              left={<Tile photoId={x.photoId} name="" icon="camera" />}
              title={x.path || x.title || (x.purpose === 'room' ? t('A new room') : t('Unsorted'))}
              lines={[
                x.status === 'queued' || x.status === 'working'
                  ? t('Looking at the photos…')
                  : a.store!.isWaiting(x.id)
                    ? t('Waiting for a connection')
                    : x.found
                      ? tn(x.found, '{count} thing to check', '{count} things to check')
                      : t('Photos only'),
                `${x.by}, ${whenText(x.updatedAt)}`,
              ].join(' · ')}
              onPress={() => router.push(`/scan/${x.id}`)}
            />
          ))}
        </Rows>
      ) : (
        <Empty>{t('Everything is finished.')}</Empty>
      )}
    </Screen>
  );
}

const LONGEST = 90;
/** What to do next while recording. */ // SCN-1
export const roomHint = (seconds: number) =>
  seconds < 6
    ? t('Start at the door. Turn slowly.')
    : seconds < 20
      ? t('Hold still for a moment at each rack and cabinet.')
      : seconds < 40
        ? t('Open the doors and drawers.')
        : seconds < 65
          ? t('Keep going until you’re back at the door.')
          : t('Almost full. Stop when you’re done.');
export const videoKey = (id: string) => `video.${id}`;
export type KeptVideo = { file: string; keep: boolean };
/** One room, as a video or as photos. Everything is saved as a draft at once, so it can be left and picked up again. */ // SCN-1, SCN-2, SCN-3, SCN-7
export function RoomScan() {
  const p = useLocalSearchParams<{ scan?: string; place?: string }>();
  const { space } = useSpace();
  const router = useRouter();
  const room = useRead('place.get', { id: p.place ?? '' }, !!p.place).data;
  const [id, setId] = useState(p.scan ?? '');
  const scan = useRead('scan.get', { id }, !!id).data;
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'start' | 'video' | 'photos'>('start');
  const [since, setSince] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const [, look] = useState(0);
  const camera = useRef<CameraView>(null);
  const ai = useAi('rooms');
  const act = useAction();
  const left = LIMITS.scanPhotos - (scan?.photos.length ?? 0);
  useEffect(() => {
    if (!since) return;
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - since) / 1000)), 500);
    return () => clearInterval(timer);
  }, [since]);
  const add = async (uris: string[]) => {
    if (!uris.length) return id;
    let to = id;
    if (!to) {
      to = newId();
      await app.change('scan.create', { id: to, workspaceId: space.id, purpose: 'room', placeId: room?.id ?? null, title: name.trim() });
      setId(to);
    }
    for (const uri of uris.slice(0, left)) await app.addPhoto(space.id, 'scan', to, uri);
    return to;
  };
  const record = () => {
    if (since) return void camera.current?.stopRecording();
    void act.run(async () => {
      setSeconds(0);
      setSince(Date.now());
      let uri: string | undefined;
      try {
        uri = (await camera.current?.recordAsync({ maxDuration: LONGEST }))?.uri;
      } finally {
        setSince(0);
      }
      if (!uri) return;
      setChoosing(true);
      try {
        const to = await add(await framesFrom(uri, left));
        // Only the newest video is kept until the review is done. (SCN-9)
        const old = app.store!.getMeta<KeptVideo | null>(videoKey(to), null);
        if (old) dropVideo(old.file);
        app.store!.setMeta(videoKey(to), { file: await keepVideo(uri, newId()), keep: old?.keep ?? false } satisfies KeptVideo);
        setMode('start');
      } finally {
        setChoosing(false);
      }
    });
  };
  if (mode !== 'start')
    return (
      <Dark>
        <Top
          title={mode === 'video' ? t('Record the room') : t('Photograph the room')}
          onBack={since || choosing ? undefined : () => setMode('start')}
          right={
            since ? (
              <Txt w={700} color="#fff" accessibilityLabel={t('{n} seconds', { n: seconds })} style={{ paddingRight: 8 }}>
                {`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}
              </Txt>
            ) : undefined
          }
        />
        <Finder
          camera={camera}
          video={mode === 'video'}
          hint={
            choosing
              ? t('Choosing the clearest pictures…')
              : mode === 'photos'
                ? t('Take one photo of each wall. Open doors and drawers first.')
                : since
                  ? roomHint(seconds)
                  : t('Stand at the door. Press the button, then turn slowly.')
          }
        />
        <Outcome act={act} />
        <Line wrap={false} gap={8} style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Txt color="#fff">{scan?.photos.length ? nPhotos(scan.photos.length) : ''}</Txt>
          </View>
          <Shutter
            label={mode === 'photos' ? t('Take a photo') : since ? t('Stop recording') : t('Start recording')}
            recording={!!since}
            busy={choosing || (act.busy && !since) || (left < 1 && !since)}
            onPress={
              mode === 'video'
                ? record
                : () =>
                    void act.run(async () => {
                      const shot = await camera.current?.takePictureAsync({ quality: 0.9, exif: false });
                      await add(shot ? [shot.uri] : await pickSaved(true, left));
                    })
            }
          />
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            {!since && !choosing && !!scan?.photos.length && <Btn onPress={() => setMode('start')}>{t('Done')}</Btn>}
          </View>
        </Line>
      </Dark>
    );
  const video = id ? app.store!.getMeta<KeptVideo | null>(videoKey(id), null) : null;
  const has = !!scan?.photos.length;
  return (
    <Screen
      title={room ? t('Scan {room}', { room: room.name }) : t('Scan a room')}
      foot={
        has && (
          <>
            <Btn
              kind="primary"
              busy={act.busy && !ai.asking}
              onPress={() =>
                void act.run(async () => {
                  if (ai.on && (await ai.allow())) app.identify(id);
                  router.replace(`/scan/${id}`);
                })
              }
            >
              {ai.on ? t('Find the places') : t('Mark the places')}
            </Btn>
            <Btn kind="quiet" onPress={() => (app.say(t('Saved. You’ll find it under Add, Other ways.')), router.back())}>
              {t('Go on later')}
            </Btn>
          </>
        )
      }
    >
      <Txt>{t('Show the app one room at a time. It finds the racks, cabinets and bins, and you check them.')}</Txt>
      {!has && (
        <Rows>
          {[t('Turn on the lights.'), t('Turn slowly, from one side of the door to the other.'), t('Open doors and drawers.')].map(
            (x, i) => (
              <Row key={x} left={<Txt w={800}>{i + 1}</Txt>} title={<Txt>{x}</Txt>} />
            ),
          )}
        </Rows>
      )}
      {!room && !id && (
        <Field
          label={t('What room is this? (optional)')}
          placeholder={t('Garage')}
          maxLength={LIMITS.name}
          value={name}
          onChangeText={setName}
        />
      )}
      {has && (
        <Line>
          {scan!.photos.map((x, i) => (
            <View key={x.id}>
              <Tile photoId={x.id} name="" icon="camera" size={96} />
              <View style={{ position: 'absolute', right: -4, top: -4, backgroundColor: colors.surface, borderRadius: 22 }}>
                <IconBtn
                  icon="x"
                  label={t('Remove photo {n}', { n: i + 1 })}
                  onPress={() => void act.run(() => app.change('photo.delete', { id: x.id }))}
                />
              </View>
            </View>
          ))}
        </Line>
      )}
      {left > 0 && (
        <>
          <Btn icon="camera" kind={has ? 'outline' : 'primary'} onPress={() => setMode('video')}>
            {has ? t('Record more') : t('Record a video')}
          </Btn>
          <Btn onPress={() => setMode('photos')}>{has ? t('Take more photos') : t('Take photos instead')}</Btn>
          <Btn kind="text" onPress={() => void act.run(async () => add(await pickSaved(true, left)))}>
            {t('Choose from your photos')}
          </Btn>
        </>
      )}
      <Muted>{t('The video stays on this phone. Only the clearest pictures are sent to your server.')}</Muted>
      {video && (
        <Check
          label={t('Keep the video on this phone')}
          hint={t('Otherwise it’s deleted when you’ve checked the room.')}
          checked={video.keep}
          onChange={(keep) => {
            app.store!.setMeta(videoKey(id), { ...video, keep } satisfies KeptVideo);
            look((n) => n + 1);
          }}
        />
      )}
      <Outcome act={act} />
      {ai.question}
    </Screen>
  );
}
/** After the review the video goes, unless the person chose to keep it. Then it belongs to the room. */ // SCN-9
export function settleVideo(scanId: string, roomId: string | null) {
  const video = app.store!.getMeta<KeptVideo | null>(videoKey(scanId), null);
  if (!video) return;
  app.store!.setMeta(videoKey(scanId), null);
  if (!roomId || !video.keep) return dropVideo(video.file);
  const old = app.store!.getMeta<KeptVideo | null>(videoKey(roomId), null);
  if (old) dropVideo(old.file);
  app.store!.setMeta(videoKey(roomId), video);
}
