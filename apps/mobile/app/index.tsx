import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { APP_NAME, colors, t } from '@wims/core';

export default function Start() {
  const [text, setText] = useState(t('Loading…'));
  useEffect(() => {
    fetch('http://localhost:7430/health')
      .then((r) => r.json() as Promise<{ version: string }>)
      .then((h) => setText(t('Connected to server version {v}', { v: h.version })))
      .catch(() => setText(t('Can’t reach the server.')));
  }, []);
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.background }}>
      <Text accessibilityRole="header" style={{ fontSize: 32, fontWeight: '800', color: colors.ink }}>
        {APP_NAME}
      </Text>
      <Text style={{ fontSize: 16, color: colors.muted }}>{text}</Text>
    </View>
  );
}
