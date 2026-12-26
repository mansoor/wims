import { ICONS, colors, dateText, iconFor, isoDay, radius, t, type AppError, type IconName, type Point, type Status } from '@wims/core';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Polygon } from 'react-native-svg';
import { usePhoto } from './photo';
import type { Action } from './state';

const weights = {
  400: 'HankenGrotesk_400Regular',
  600: 'HankenGrotesk_600SemiBold',
  700: 'HankenGrotesk_700Bold',
  800: 'HankenGrotesk_800ExtraBold',
};
export const font = (w: keyof typeof weights = 400) => ({ fontFamily: weights[w] });

// --- Text ---
type T = TextProps & { size?: number; w?: keyof typeof weights; color?: string; center?: boolean };
export const Txt = ({ size = 16, w = 400, color = colors.ink, center, style, ...p }: T) => (
  <Text
    {...p}
    style={[
      { fontSize: size, lineHeight: Math.round(size * (size > 20 ? 1.2 : 1.35)), color, textAlign: center ? 'center' : undefined },
      font(w),
      style,
    ]}
  />
);
export const H1 = (p: T) => <Txt size={26} w={800} accessibilityRole="header" {...p} style={[{ letterSpacing: -0.4 }, p.style]} />;
export const H2 = (p: T) => <Txt size={19} w={700} accessibilityRole="header" {...p} />;
export const Muted = (p: T) => <Txt size={14.5} color={colors.muted} {...p} />;
export const Code = ({ children }: { children: string }) =>
  children ? (
    <View
      style={{ backgroundColor: colors.ink, borderRadius: radius.badge, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'center' }}
    >
      <Text style={{ fontFamily: 'JetBrainsMono_600SemiBold', fontSize: 13, color: '#fff' }}>{children}</Text>
    </View>
  ) : null;
export const Icon = ({ name, size = 22, color = colors.ink }: { name: IconName; size?: number; color?: string }) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
    aria-hidden
  >
    <Path d={ICONS[name]} fill="none" stroke={color} strokeWidth={name === 'more' ? 3 : 1.9} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);
export const StatusText = ({ status }: { status: Status }) => (
  <Txt size={14.5} w={700} color={status.tone === 'alert' ? colors.alert : status.tone === 'good' ? colors.primary : colors.ink}>
    {status.text}
  </Txt>
);
export const Dot = ({ color, size = 13 }: { color: string; size?: number }) => (
  <View style={{ width: size, height: size, borderRadius: 4, backgroundColor: color }} />
);

// --- Layout ---
export const Stack = ({ gap = 14, style, children }: { gap?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) => (
  <View style={[{ gap }, style]}>{children}</View>
);
export const Line = ({
  gap = 10,
  style,
  children,
  wrap = true,
}: {
  gap?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  wrap?: boolean;
}) => <View style={[{ flexDirection: 'row', alignItems: 'center', gap, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>{children}</View>;
/** Buttons side by side, all the same width. */
export const Foot = ({ children }: { children: ReactNode }) => (
  <View style={{ flexDirection: 'row', gap: 10 }}>
    {(Array.isArray(children) ? children : [children]).flat().map((c, i) =>
      c ? (
        <View key={i} style={{ flex: 1 }}>
          {c as ReactNode}
        </View>
      ) : null,
    )}
  </View>
);
export const Card = ({ children, pad, style }: { children: ReactNode; pad?: boolean; style?: StyleProp<ViewStyle> }) => (
  <View style={[s.card, pad && { padding: 18, gap: 14 }, style]}>{children}</View>
);
/** Rows in one card, with thin lines between them. */
export const Rows = ({ children }: { children: ReactNode }) => (
  <Card>
    {(Array.isArray(children) ? children : [children])
      .flat()
      .filter(Boolean)
      .map((c, i) => (
        <View key={(c as { key?: string }).key ?? i} style={i > 0 && { borderTopWidth: 1, borderTopColor: colors.lineSoft }}>
          {c as ReactNode}
        </View>
      ))}
  </Card>
);
export function Row(p: {
  left?: ReactNode;
  title: ReactNode;
  lines?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  label?: string;
  arrow?: boolean;
  testID?: string;
}) {
  const inside = (
    <>
      {p.left}
      <View style={{ flex: 1, gap: 1 }}>
        {typeof p.title === 'string' ? <Txt w={700}>{p.title}</Txt> : p.title}
        {typeof p.lines === 'string' ? p.lines ? <Muted>{p.lines}</Muted> : null : p.lines}
      </View>
      {p.right}
      {p.onPress && p.arrow !== false && <Icon name="right" size={18} color={colors.muted} />}
    </>
  );
  return p.onPress ? (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      onPress={p.onPress}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.background }]}
    >
      {inside}
    </Pressable>
  ) : (
    <View style={s.row}>{inside}</View>
  );
}
export const Section = ({ title, right, children, alert }: { title: string; right?: ReactNode; children?: ReactNode; alert?: boolean }) => (
  <View style={{ gap: 10 }}>
    <Line style={{ justifyContent: 'space-between', marginTop: 6 }}>
      <H2 color={alert ? colors.alert : colors.ink}>{title}</H2>
      {right}
    </Line>
    {children}
  </View>
);

/** A screen: the title beside a back arrow, or large on a main screen, then a scrolling body. */
export function Screen(p: {
  title: string;
  sub?: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
  back?: boolean;
  right?: ReactNode;
  top?: ReactNode;
  above?: ReactNode;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const back = p.back !== false;
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {p.top}
        {back && (
          <Line wrap={false} gap={2} style={{ paddingLeft: 8, paddingRight: 14, minHeight: 56 }}>
            <IconBtn icon="left" label={t('Back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
            <Txt size={22} w={700} accessibilityRole="header" numberOfLines={2} style={{ flex: 1 }}>
              {p.title}
            </Txt>
            {p.right}
          </Line>
        )}
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 20,
            paddingTop: back ? 4 : 14,
            paddingBottom: 28 + (p.foot || !back ? 0 : insets.bottom),
            gap: 16,
          }}
        >
          {p.above}
          {!back && (
            <Line wrap={false} style={{ justifyContent: 'space-between' }}>
              <H1 size={30} style={{ flex: 1 }}>
                {p.title}
              </H1>
              {p.right}
            </Line>
          )}
          {typeof p.sub === 'string' ? p.sub ? <Muted>{p.sub}</Muted> : null : p.sub}
          {p.children}
        </ScrollView>
        {p.foot && <View style={[s.foot, { paddingBottom: 14 + (back ? insets.bottom : 0) }]}>{p.foot}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
type Layer = { id: number; node: ReactNode; close: () => void };
const layers: Layer[] = [];
let drawLayers: () => void = () => undefined;
let count = 0;
/** Panels are drawn here, above every screen. One layer works the same on iPhone and Android, also for a panel over a panel. */
export function SheetLayer({ children }: { children: ReactNode }) {
  const [, again] = useState(0);
  useLayoutEffect(() => {
    drawLayers = () => again((n) => n + 1);
    return () => {
      drawLayers = () => undefined;
    };
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const s = BackHandler.addEventListener('hardwareBackPress', () => {
      layers.at(-1)?.close();
      return layers.length > 0;
    });
    return () => s.remove();
  }, []);
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{ flex: 1 }}
        aria-hidden={layers.length > 0}
        accessibilityElementsHidden={layers.length > 0}
        importantForAccessibility={layers.length ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {layers.map((l, i) => (
        <View
          key={l.id}
          style={StyleSheet.absoluteFill}
          aria-hidden={i < layers.length - 1}
          accessibilityElementsHidden={i < layers.length - 1}
          importantForAccessibility={i < layers.length - 1 ? 'no-hide-descendants' : 'auto'}
        >
          {l.node}
        </View>
      ))}
    </View>
  );
}
export function useLayer(node: ReactNode, close: () => void) {
  const [id] = useState(() => ++count);
  useLayoutEffect(() => {
    const at = layers.findIndex((l) => l.id === id);
    if (at < 0) layers.push({ id, node, close });
    else layers[at] = { id, node, close };
    drawLayers();
  });
  useLayoutEffect(
    () => () => {
      const at = layers.findIndex((l) => l.id === id);
      if (at >= 0) layers.splice(at, 1);
      drawLayers();
    },
    [id],
  );
}
/** A panel from the bottom, for a short choice or form. */
export function Sheet({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  useLayer(
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Pressable accessible={false} aria-hidden onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: '#0D151280' }]} />
      <View accessibilityViewIsModal style={[s.sheet, { marginTop: insets.top + 30 }]}>
        <Line wrap={false} style={{ justifyContent: 'space-between', paddingLeft: 20, paddingRight: 10, paddingTop: 14 }}>
          <H2 size={21} style={{ flex: 1 }}>
            {title}
          </H2>
          <IconBtn icon="x" label={t('Close')} onPress={onClose} />
        </Line>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 20, paddingTop: 10, gap: 14, paddingBottom: 22 + insets.bottom }}
        >
          {children}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>,
    onClose,
  );
  return null;
}

// --- Buttons ---
export type Kind = 'primary' | 'outline' | 'quiet' | 'danger' | 'highlight' | 'text';
const look: Record<Kind, { box: ViewStyle; text: string }> = {
  primary: { box: { backgroundColor: colors.primary }, text: '#fff' },
  outline: { box: { backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1.5 }, text: colors.primary },
  quiet: { box: { backgroundColor: colors.tint }, text: colors.ink },
  danger: { box: { backgroundColor: colors.surface, borderColor: colors.alert, borderWidth: 1.5 }, text: colors.alert },
  highlight: { box: { backgroundColor: colors.highlight }, text: colors.ink },
  text: { box: { paddingHorizontal: 4 }, text: colors.primary },
};
export function Btn(p: {
  children: string;
  kind?: Kind;
  onPress?: () => void;
  to?: Href;
  busy?: boolean;
  disabled?: boolean;
  icon?: IconName;
  label?: string;
  small?: boolean;
  color?: string;
  testID?: string;
}) {
  const router = useRouter();
  const v = look[p.kind ?? 'outline'];
  const off = p.disabled || p.busy;
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      accessibilityState={{ disabled: !!off, busy: !!p.busy }}
      disabled={off}
      onPress={p.onPress ?? (() => p.to && router.push(p.to))}
      style={({ pressed }) => [
        s.btn,
        v.box,
        p.small && { minHeight: 44, paddingVertical: 8 },
        off && { opacity: 0.55 },
        pressed && { opacity: 0.8 },
      ]}
    >
      {p.busy ? (
        <ActivityIndicator size="small" color={v.text} />
      ) : p.icon ? (
        <Icon name={p.icon} size={20} color={p.color ?? v.text} />
      ) : null}
      <Txt w={700} size={15.5} color={p.color ?? v.text} center style={{ flexShrink: 1 }}>
        {p.children}
      </Txt>
    </Pressable>
  );
}
export const IconBtn = ({
  icon,
  label,
  onPress,
  color,
  disabled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    disabled={disabled}
    style={[s.iconBtn, disabled && { opacity: 0.4 }]}
  >
    <Icon name={icon} color={color} />
  </Pressable>
);

// --- Forms ---
export function useForm<V extends Record<string, string>>(first: V) {
  const [values, setValues] = useState(first);
  return {
    values,
    set: (some: Partial<V>) => setValues((old) => ({ ...old, ...some })),
    /** Fills in only what still has its starting value. */
    fill: (more: Partial<V>, blank: V) =>
      setValues((old) => ({ ...old, ...Object.fromEntries(Object.entries(more).filter(([k]) => old[k] === blank[k])) })),
    bind: (key: keyof V & string) => ({ value: values[key]!, onChangeText: (v: string) => setValues((old) => ({ ...old, [key]: v })) }),
  };
}
/**
 * A slow iPhone can lose some of the changes of very fast typing, although the field shows them.
 * So the field says once more what it holds when it is left or sent.
 */
const withFinalText = (p: TextInputProps): TextInputProps => {
  const tell = (text: unknown) => {
    if (typeof text === 'string' && text !== p.value) p.onChangeText?.(text);
  };
  return {
    ...p,
    onEndEditing: (e) => (tell(e.nativeEvent.text), p.onEndEditing?.(e)),
    onSubmitEditing: (e) => (tell(e.nativeEvent.text), p.onSubmitEditing?.(e)),
  };
};
export function Field({ label, hint, error, multiline, ...p }: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt size={15} w={600} accessible={false} importantForAccessibility="no">
        {label}
      </Txt>
      <TextInput
        testID={label}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={colors.muted}
        multiline={multiline}
        {...withFinalText(p)}
        style={[
          s.input,
          font(),
          multiline && { minHeight: 88, textAlignVertical: 'top', paddingTop: 12 },
          error ? { borderColor: colors.alert } : null,
          p.style,
        ]}
      />
      {error ? (
        <Txt size={14} w={600} color={colors.alert} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : hint ? (
        <Muted size={14}>{hint}</Muted>
      ) : null}
    </View>
  );
}
export const Search = ({ label, ...p }: TextInputProps & { label: string }) => (
  <View style={s.search}>
    <Icon name="search" color={colors.primary} />
    <TextInput
      testID={label}
      accessibilityLabel={label}
      placeholderTextColor={colors.muted}
      returnKeyType="search"
      autoCorrect={false}
      {...withFinalText(p)}
      style={[{ flex: 1, fontSize: 17, color: colors.ink, paddingVertical: 14, outlineStyle: 'none' } as object, font()]}
    />
    {p.value ? <IconBtn icon="x" label={t('Clear')} onPress={() => p.onChangeText?.('')} /> : null}
  </View>
);
export const Check = ({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) => (
  <Pressable
    accessibilityRole="checkbox"
    accessibilityLabel={label}
    accessibilityState={{ checked }}
    aria-checked={checked}
    onPress={() => onChange(!checked)}
    style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 }}
  >
    <Tick on={checked} />
    <View style={{ flex: 1 }}>
      <Txt w={600}>{label}</Txt>
      {hint && <Muted size={14}>{hint}</Muted>}
    </View>
  </Pressable>
);
export const Tick = ({ on }: { on: boolean }) => (
  <View style={[s.tick, on && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
    {on && <Icon name="check" size={18} color="#fff" />}
  </View>
);
export function Choice<V extends string>(p: {
  label: string;
  value: V;
  options: { value: V; label: string; hint?: string; dot?: string }[];
  onChange: (v: V) => void;
  big?: boolean;
}) {
  return (
    <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={p.label}>
      {p.label ? (
        <Txt size={15} w={600}>
          {p.label}
        </Txt>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {p.options.map((o) => {
          const on = o.value === p.value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityLabel={o.hint ? `${o.label}. ${o.hint}` : o.label}
              accessibilityState={{ checked: on }}
              aria-checked={on}
              onPress={() => p.onChange(o.value)}
              style={[
                s.choice,
                p.big && { flexGrow: 1, flexBasis: 140 },
                on && { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.selected },
              ]}
            >
              <Line gap={8} wrap={false}>
                {o.dot && <Dot color={o.dot} />}
                <Txt w={700} size={15}>
                  {o.label}
                </Txt>
              </Line>
              {o.hint && <Muted size={14}>{o.hint}</Muted>}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
export function Tabs<V extends string>(p: { value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: colors.tint, borderRadius: 14, padding: 4 }} accessibilityRole="tablist">
      {p.options.map((o) => {
        const on = o.value === p.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            aria-selected={on}
            accessibilityState={{ selected: on }}
            onPress={() => p.onChange(o.value)}
            style={[
              { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
              on && { backgroundColor: colors.surface },
            ]}
          >
            <Txt w={700} size={15.5} color={on ? colors.ink : colors.muted}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}
export const Stepper = ({
  label,
  value,
  min = 1,
  max = 9999,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (n: number) => void;
}) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
    <Txt w={700} style={{ flex: 1 }}>
      {label}
    </Txt>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('One less')}
      disabled={value <= min}
      onPress={() => onChange(value - 1)}
      style={[s.step, value <= min && { opacity: 0.4 }]}
    >
      <Icon name="minus" />
    </Pressable>
    <Txt w={700} size={18} style={{ minWidth: 30, textAlign: 'center' }} accessibilityLiveRegion="polite">
      {value}
    </Txt>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('One more')}
      disabled={value >= max}
      onPress={() => onChange(value + 1)}
      style={[s.step, value >= max && { opacity: 0.4 }]}
    >
      <Icon name="plus" />
    </Pressable>
  </View>
);
/** A date, picked from a small month calendar. */
export function DateField({
  label,
  value,
  onChange,
  min,
  clear,
}: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  clear?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => (value || min || isoDay()).slice(0, 7));
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = new Date(y, m - 1, 1).getDay();
  const days = new Date(y, m, 0).getDate();
  const step = (by: number) => {
    const d = new Date(y, m - 1 + by, 1);
    setMonth(isoDay(d).slice(0, 7));
  };
  return (
    <View style={{ gap: 6 }}>
      <Txt size={15} w={600}>
        {label}
      </Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? dateText(value) : t('No date')}`}
        onPress={() => setOpen(true)}
        style={[s.input, { justifyContent: 'center' }]}
      >
        <Txt color={value ? colors.ink : colors.muted}>{value ? dateText(value) : t('No date')}</Txt>
      </Pressable>
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)}>
          <Line style={{ justifyContent: 'space-between' }} wrap={false}>
            <IconBtn icon="left" label={t('Month before')} onPress={() => step(-1)} />
            <Txt w={700}>{new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1))}</Txt>
            <IconBtn icon="right" label={t('Month after')} onPress={() => step(1)} />
          </Line>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {Array.from({ length: first + days }, (_, i) => {
              if (i < first) return <View key={i} style={s.day} />;
              const iso = `${month}-${String(i - first + 1).padStart(2, '0')}`;
              const off = !!min && iso < min;
              return (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  accessibilityLabel={dateText(iso)}
                  disabled={off}
                  onPress={() => (onChange(iso), setOpen(false))}
                  style={[s.day, iso === value && { backgroundColor: colors.primary, borderRadius: 22 }]}
                >
                  <Txt w={iso === isoDay() ? 800 : 400} color={iso === value ? '#fff' : off ? colors.lineInput : colors.ink}>
                    {i - first + 1}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
          {clear && value ? <Btn onPress={() => (onChange(''), setOpen(false))}>{t('No date')}</Btn> : null}
        </Sheet>
      )}
    </View>
  );
}

// --- Messages ---
export const Note = ({ children, kind }: { children: ReactNode; kind?: 'alert' }) => (
  <View
    accessibilityLiveRegion="polite"
    style={{ borderRadius: 14, padding: 14, gap: 10, backgroundColor: kind ? '#FBEEE8' : colors.tint }}
  >
    {typeof children === 'string' ? (
      <Txt size={15.5} w={kind ? 600 : 400} color={kind ? colors.alert : colors.ink} accessibilityRole={kind ? 'alert' : undefined}>
        {children}
      </Txt>
    ) : (
      children
    )}
  </View>
);
export const ErrorNote = ({ error }: { error: AppError | { message: string } | null | undefined }) =>
  error ? <Note kind="alert">{error.message}</Note> : null;
/** What went wrong with an action, or the question the rules want answered first. */
export const Outcome = ({ act, yes }: { act: Action; yes?: string }) => (
  <>
    <ErrorNote error={act.error} />
    {act.ask && (
      <Note>
        <Txt>{act.ask.message}</Txt>
        <Btn kind="danger" onPress={act.ask.yes}>
          {yes ?? t('Yes, go on')}
        </Btn>
      </Note>
    )}
  </>
);
export const Empty = ({ children, action }: { children: string; action?: ReactNode }) => (
  <Card pad style={{ alignItems: 'center', paddingVertical: 28 }}>
    <Muted center size={16}>
      {children}
    </Muted>
    {action}
  </Card>
);

// --- Pictures ---
export function Tile({
  photoId,
  name,
  category,
  icon,
  size = 48,
}: {
  photoId?: string | null;
  name: string;
  category?: string;
  icon?: IconName;
  size?: number;
}) {
  const uri = usePhoto(photoId, 'small');
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 12,
        backgroundColor: colors.tint,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size }} accessible={false} alt="" />
      ) : (
        <Icon name={icon ?? iconFor(name, category)} size={26} color={colors.primary} />
      )}
    </View>
  );
}
export type Mark = { id: string; points: Point[]; n?: number | string; label?: string; faint?: boolean; selected?: boolean };
/** A photo fitted into its frame, with outlines on top: ink outside, highlight inside. Outlines can be tapped. */ // FND-4
export function Outlined(p: {
  photoId: string;
  alt: string;
  marks?: Mark[];
  onPick?: (id: string) => void;
  free?: boolean;
  children?: (size: { w: number; h: number }) => ReactNode;
  maxHeight?: number;
}) {
  const uri = usePhoto(p.photoId, 'large');
  const [ratio, setRatio] = useState(4 / 3);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const w = Math.min(box.w, box.h * ratio);
  const h = w / ratio;
  return (
    <View
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={{
        width: '100%',
        aspectRatio: p.free ? ratio : 35 / 24,
        maxHeight: p.maxHeight,
        backgroundColor: '#DFE7E3',
        borderRadius: 18,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {!uri ? (
        <Muted center style={{ padding: 20 }}>
          {t('The photo hasn’t arrived yet.')}
        </Muted>
      ) : (
        <View style={{ width: w, height: h }}>
          <Image
            source={{ uri }}
            accessible
            accessibilityRole="image"
            accessibilityLabel={p.alt}
            alt={p.alt}
            onLoad={(e) => {
              const from = e.nativeEvent.source as { width?: number; height?: number } | undefined;
              if (from?.width && from.height) setRatio(from.width / from.height);
              else Image.getSize(uri, (iw, ih) => ih && setRatio(iw / ih));
            }}
            style={{ width: w, height: h }}
          />
          <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
            {p.marks?.flatMap((m) => {
              const pts = m.points.map(([x, y]) => `${x * w},${y * h}`).join(' ');
              return [
                <Polygon
                  key={`${m.id}-a`}
                  points={pts}
                  fill={m.selected ? '#FFC12E2E' : 'none'}
                  stroke={colors.ink}
                  strokeWidth={m.faint ? 5 : 8}
                  strokeOpacity={m.faint ? 0.7 : 1}
                  strokeLinejoin="round"
                />,
                <Polygon
                  key={`${m.id}-b`}
                  points={pts}
                  fill="none"
                  stroke={m.faint ? '#fff' : colors.highlight}
                  strokeWidth={m.faint ? 2.5 : 5}
                  strokeLinejoin="round"
                />,
              ];
            })}
          </Svg>
          {p.marks?.map((m) => {
            const xs = m.points.map((q) => q[0]);
            const ys = m.points.map((q) => q[1]);
            const [x, y] = [Math.min(...xs), Math.min(...ys)];
            const at = {
              position: 'absolute' as const,
              left: x * w,
              top: y * h,
              width: (Math.max(...xs) - x) * w,
              height: (Math.max(...ys) - y) * h,
            };
            const badge = m.n !== undefined && (
              <View style={[s.badge, m.faint && { backgroundColor: '#fff' }]}>
                <Txt w={800} size={14}>
                  {m.n}
                </Txt>
              </View>
            );
            return p.onPick ? (
              <Pressable
                key={m.id}
                accessibilityRole="button"
                accessibilityLabel={m.label}
                accessibilityState={{ selected: !!m.selected }}
                onPress={() => p.onPick!(m.id)}
                style={at}
              >
                {badge}
              </Pressable>
            ) : (
              <View key={m.id} pointerEvents="none" style={at}>
                {badge}
              </View>
            );
          })}
          {p.children && w > 0 && p.children({ w, h })}
        </View>
      )}
    </View>
  );
}

/** A message that goes away by itself. */
export function Toast({ toast, onGone }: { toast: { text: string; undo?: () => void } | null; onGone: () => void }) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onGone, 6000);
    return () => clearTimeout(timer);
  }, [toast, onGone]);
  if (!toast) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 92, alignItems: 'center' }}>
      <View
        accessibilityLiveRegion="polite"
        style={{
          backgroundColor: colors.ink,
          borderRadius: 14,
          paddingHorizontal: 18,
          paddingVertical: 12,
          flexDirection: 'row',
          gap: 12,
          alignItems: 'center',
        }}
      >
        <Txt w={600} color="#fff" style={{ flexShrink: 1 }}>
          {toast.text}
        </Txt>
        {toast.undo && (
          <Pressable
            accessibilityRole="button"
            onPress={() => (toast.undo!(), onGone())}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Txt w={800} color={colors.highlight}>
              {t('Undo')}
            </Txt>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 15, paddingVertical: 12, minHeight: 60 },
  btn: {
    minHeight: 52,
    borderRadius: radius.button,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  input: {
    minHeight: 50,
    borderWidth: 1.5,
    borderColor: colors.lineInput,
    borderRadius: radius.input,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    fontSize: 16.5,
    color: colors.ink,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 16,
    backgroundColor: colors.surface,
    paddingLeft: 16,
    minHeight: 56,
  },
  tick: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.lineInput,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  choice: {
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    gap: 3,
    justifyContent: 'center',
  },
  step: { width: 46, height: 46, borderRadius: 12, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center' },
  day: { width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    left: -9,
    top: -11,
    minWidth: 28,
    height: 28,
    paddingHorizontal: 5,
    borderRadius: 14,
    backgroundColor: colors.highlight,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foot: { paddingHorizontal: 20, paddingTop: 10, gap: 10 },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, flexShrink: 1 },
});
