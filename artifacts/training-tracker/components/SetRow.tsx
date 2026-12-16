import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { PATTERN_COLORS } from '@/constants/patterns';
import { useColors } from '@/hooks/useColors';
import { formatLoad, type Movement, type SetEntry } from '@/lib/types';

interface SetRowProps {
  set: SetEntry;
  movement: Movement | undefined;
  /** When true, flashes the row in its pattern color and fades out (~1s). */
  highlight?: boolean;
}

/** One logged set. Shared by the Log screen's Today list and the Trends daily history. */
export function SetRow({ set, movement, highlight = false }: SetRowProps) {
  const colors = useColors();
  const router = useRouter();
  const flash = useRef(new Animated.Value(0)).current;
  const patternColor = movement ? PATTERN_COLORS[movement.pattern] : colors.mutedForeground;
  const time = new Date(set.performedAt).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  useEffect(() => {
    if (!highlight) return;
    flash.setValue(0.4);
    Animated.timing(flash, { toValue: 0, duration: 1000, useNativeDriver: true }).start();
  }, [highlight, flash]);

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/set/[id]', params: { id: set.id } })}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: patternColor, opacity: flash, pointerEvents: 'none' },
        ]}
      />
      <View style={[styles.patternBar, { backgroundColor: patternColor }]} />
      <View style={styles.body}>
        <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85} ellipsizeMode="clip">
          {movement?.name ?? 'Unknown movement'}
        </Text>
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>
          {time}
          {set.load ? ` · ${formatLoad(set.load)}` : ''}
          {set.timestampEdited ? ' · edited' : ''}
        </Text>
      </View>
      <View style={styles.right}>
        <Text style={[styles.reps, { color: colors.foreground }]}>{set.reps}</Text>
        <Text style={[styles.rir, { color: colors.mutedForeground }]}>
          RIR {set.rir === 4 ? '4+' : set.rir}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  patternBar: { width: 5, alignSelf: 'stretch' },
  body: { flex: 1, paddingVertical: 12, paddingHorizontal: 14 },
  name: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  meta: { fontSize: 13, fontFamily: 'Inter_400Regular', marginTop: 2 },
  right: { alignItems: 'flex-end', paddingRight: 14 },
  reps: { fontSize: 22, fontFamily: 'Inter_700Bold' },
  rir: { fontSize: 12, fontFamily: 'Inter_500Medium' },
});
