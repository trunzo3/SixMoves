import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { PATTERN_COLORS, PATTERNS } from '@/constants/patterns';

const useNativeDriver = Platform.OS !== 'web';
const GRAVITY = 900; // px per second squared

interface Piece {
  vx: number;
  vy: number;
  spin: number;
  color: string;
  width: number;
  height: number;
  delay: number;
}

interface ConfettiSource {
  x: number;
  y: number;
  /** Launch direction in degrees, 0 = straight up, negative = left, positive = right. */
  angle: number;
  /** Spread around the launch direction, in degrees. */
  spread: number;
  count: number;
  speed: [number, number];
}

function makePieces(source: ConfettiSource, colors: string[]): Piece[] {
  return Array.from({ length: source.count }, (_, index) => {
    const angle =
      ((source.angle + (Math.random() - 0.5) * source.spread) * Math.PI) / 180;
    const speed = source.speed[0] + Math.random() * (source.speed[1] - source.speed[0]);
    return {
      vx: Math.sin(angle) * speed,
      vy: -Math.cos(angle) * speed,
      spin: (Math.random() - 0.5) * 1440,
      color: colors[index % colors.length]!,
      width: 6 + Math.random() * 4,
      height: 9 + Math.random() * 6,
      delay: Math.random() * 120,
    };
  });
}

/**
 * Lightweight pure-JS confetti: each piece follows a ballistic arc driven by one
 * Animated value. Never intercepts touches.
 */
function ConfettiBurst({
  sources,
  colors,
  durationMs,
}: {
  sources: ConfettiSource[];
  colors: string[];
  durationMs: number;
}) {
  const pieces = useMemo(
    () => sources.map((source) => ({ source, pieces: makePieces(source, colors) })),
    [sources, colors],
  );

  return (
    <View style={[StyleSheet.absoluteFill, styles.passThrough]}>
      {pieces.flatMap(({ source, pieces: list }, sourceIndex) =>
        list.map((piece, index) => (
          <ConfettiPiece
            key={`${sourceIndex}-${index}`}
            piece={piece}
            originX={source.x}
            originY={source.y}
            durationMs={durationMs}
          />
        )),
      )}
    </View>
  );
}

const SAMPLE_POINTS = [0, 0.2, 0.4, 0.6, 0.8, 1];

function ConfettiPiece({
  piece,
  originX,
  originY,
  durationMs,
}: {
  piece: Piece;
  originX: number;
  originY: number;
  durationMs: number;
}) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: durationMs - piece.delay,
      delay: piece.delay,
      easing: Easing.linear,
      useNativeDriver,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, durationMs, piece.delay]);

  const seconds = (durationMs - piece.delay) / 1000;
  const translateX = progress.interpolate({
    inputRange: SAMPLE_POINTS,
    outputRange: SAMPLE_POINTS.map((t) => piece.vx * t * seconds),
  });
  const translateY = progress.interpolate({
    inputRange: SAMPLE_POINTS,
    outputRange: SAMPLE_POINTS.map(
      (t) => piece.vy * t * seconds + 0.5 * GRAVITY * (t * seconds) ** 2,
    ),
  });
  const rotate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', `${piece.spin * seconds}deg`],
  });
  const opacity = progress.interpolate({
    inputRange: [0, 0.7, 1],
    outputRange: [1, 1, 0],
  });

  return (
    <Animated.View
      style={[
        styles.piece,
        {
          left: originX - piece.width / 2,
          top: originY - piece.height / 2,
          width: piece.width,
          height: piece.height,
          backgroundColor: piece.color,
          opacity,
          transform: [{ translateX }, { translateY }, { rotate }],
        },
      ]}
    />
  );
}

/** Small burst from one movement button, in its color plus white (~1.5s). */
export function MovementConfetti({ x, y, color }: { x: number; y: number; color: string }) {
  const sources = useMemo<ConfettiSource[]>(
    () => [{ x, y, angle: 0, spread: 110, count: 40, speed: [260, 520] }],
    [x, y],
  );
  const colors = useMemo(() => [color, '#ffffff'], [color]);
  return <ConfettiBurst sources={sources} colors={colors} durationMs={1500} />;
}

const BIG_DURATION_MS = 3000;

/**
 * Full-screen "beat last time on every movement" message with confetti from both
 * lower corners. Fades after ~3s, or right away on tap.
 */
export function AllMovementsCelebration({
  visible,
  reduceMotion,
  onDone,
}: {
  visible: boolean;
  reduceMotion: boolean;
  onDone: () => void;
}) {
  const opacity = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const [size, setSize] = React.useState({ width: 0, height: 0 });

  const close = React.useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(opacity, { toValue: 0, duration: 250, useNativeDriver }).start(() => {
      onDone();
    });
  }, [opacity, onDone]);

  useEffect(() => {
    if (!visible) return;
    closing.current = false;
    opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver }).start();
    const timer = setTimeout(close, BIG_DURATION_MS);
    return () => clearTimeout(timer);
  }, [visible, opacity, close]);

  const sources = useMemo<ConfettiSource[]>(() => {
    if (size.width === 0) return [];
    const speed: [number, number] = [size.height * 0.75, size.height * 1.15];
    return [
      { x: 0, y: size.height, angle: 28, spread: 30, count: 60, speed },
      { x: size.width, y: size.height, angle: -28, spread: 30, count: 60, speed },
    ];
  }, [size]);
  const colors = useMemo(() => PATTERNS.map((pattern) => PATTERN_COLORS[pattern]), []);

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={close}>
      <Animated.View
        style={[styles.overlay, { opacity }]}
        onLayout={(event) => setSize(event.nativeEvent.layout)}
      >
        <Pressable
          testID="celebration-overlay"
          accessibilityRole="button"
          accessibilityLabel="Close celebration"
          style={styles.overlayPress}
          onPress={close}
        >
          <MaterialCommunityIcons name="trophy" size={72} color="#f2c94c" />
          <Text style={styles.overlayTitle}>You beat last time on every movement</Text>
          <Text style={styles.overlaySubtitle}>Tap anywhere to keep going</Text>
        </Pressable>
        {visible && !reduceMotion && sources.length > 0 && (
          <ConfettiBurst sources={sources} colors={colors} durationMs={BIG_DURATION_MS} />
        )}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  passThrough: { pointerEvents: 'none' },
  piece: { position: 'absolute', borderRadius: 2 },
  overlay: { flex: 1, backgroundColor: 'rgba(10, 10, 12, 0.86)' },
  overlayPress: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 14,
  },
  overlayTitle: {
    color: '#ffffff',
    fontSize: 26,
    lineHeight: 32,
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
  },
  overlaySubtitle: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
    textAlign: 'center',
  },
});
