import { Tabs } from 'expo-router/js-tabs';
import { Text, type ColorValue } from 'react-native';

import { useColors } from '@/theme';

function TabIcon({ glyph, color }: { glyph: string; color: ColorValue }) {
  return <Text style={{ fontSize: 20, color, lineHeight: 24 }}>{glyph}</Text>;
}

export default function TabsLayout() {
  const c = useColors();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.sub,
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.border },
        headerStyle: { backgroundColor: c.card },
        headerTintColor: c.text,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: '정류장',
          headerTitle: 'busTracker · 정류장',
          tabBarIcon: ({ color }) => <TabIcon glyph="🚏" color={color} />,
        }}
      />
      <Tabs.Screen
        name="routes"
        options={{
          title: '노선',
          headerTitle: 'busTracker · 노선',
          tabBarIcon: ({ color }) => <TabIcon glyph="🚌" color={color} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: '설정',
          tabBarIcon: ({ color }) => <TabIcon glyph="⚙︎" color={color} />,
        }}
      />
    </Tabs>
  );
}
