import { colors, t } from '@wims/core';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NoCamera } from './parts';
import { Btn, IconBtn, Line, Note, Txt, useLayer } from './ui';

/** Reads one square code with the camera. `onCode` says what is wrong with a code, or nothing when it is right. */ // LOC-7, SRV-3
export function Scanner({
  title,
  hint,
  onCode,
  onClose,
}: {
  title: string;
  hint: string;
  onCode: (text: string) => string | void;
  onClose: () => void;
}) {
  const [permission, ask] = useCameraPermissions();
  const [wrong, setWrong] = useState('');
  const last = useRef('');
  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) void ask();
  }, [permission, ask]);
  useLayer(
    <View style={{ flex: 1, backgroundColor: colors.ink }}>
      {permission?.granted && (
        <CameraView
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            // The camera reports the same code many times a second.
            if (data === last.current) return;
            last.current = data;
            setWrong(onCode(data) ?? '');
          }}
        />
      )}
      <SafeAreaView style={{ flex: 1, justifyContent: 'space-between', padding: 16 }}>
        <Line wrap={false} style={{ backgroundColor: '#0D1512CC', borderRadius: 16, paddingLeft: 16 }}>
          <Txt w={700} size={19} color="#fff" accessibilityRole="header" style={{ flex: 1 }}>
            {title}
          </Txt>
          <IconBtn icon="x" color="#fff" label={t('Close')} onPress={onClose} />
        </Line>
        {permission?.granted && (
          <View style={{ alignSelf: 'center', width: 230, height: 230, borderRadius: 24, borderWidth: 4, borderColor: colors.highlight }} />
        )}
        <View style={{ gap: 10 }}>
          {permission && !permission.granted && !permission.canAskAgain ? (
            <NoCamera />
          ) : wrong ? (
            <Note kind="alert">{wrong}</Note>
          ) : (
            <Note>{hint}</Note>
          )}
          <Btn onPress={onClose}>{t('Cancel')}</Btn>
        </View>
      </SafeAreaView>
    </View>,
    onClose,
  );
  return null;
}
/** The ID on a printed label. A web address that ends in it works too. */ // NET-7
export const labelPlace = (text: string) => /(?:^|\/)([0-9a-z]{16,64})$/.exec(text.trim())?.[1] ?? null;
