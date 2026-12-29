import React from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';

export default function TabLayout() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      safeAreaInsets={{ bottom: 0 }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.tab,
        tabBarInactiveTintColor: colors.foreground,
        tabBarLabelStyle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
        tabBarStyle: {
          marginTop: 8,
          marginHorizontal: 14,
          marginBottom: Platform.OS === 'web' ? 22 : Math.max(12, insets.bottom - 6),
          height: 70,
          paddingVertical: 7,
          backgroundColor: colors.background,
          borderWidth: 1,
          borderTopWidth: 1,
          borderColor: colors.outline,
          borderTopColor: colors.outline,
          borderRadius: 17,
          elevation: 0,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Log',
          tabBarIcon: ({ color }) => <Ionicons name="flash" size={29} color={color} />,
        }}
      />
      <Tabs.Screen
        name="trends"
        options={{
          title: 'Trends',
          tabBarIcon: ({ color }) => <Ionicons name="stats-chart" size={27} color={color} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color }) => <Ionicons name="settings-outline" size={28} color={color} />,
        }}
      />
    </Tabs>
  );
}
