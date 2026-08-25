import { useColorScheme } from 'react-native';
import { useTraining } from '@/lib/store';
import colors from '@/constants/colors';

export function useColors() {
  const systemScheme = useColorScheme();
  const { appearance } = useTraining();

  const effectiveScheme = appearance === 'system' ? systemScheme : appearance;
  const isDark = effectiveScheme === 'dark';

  const palette =
    isDark && 'dark' in colors
      ? (colors as unknown as Record<string, typeof colors.light>).dark
      : colors.light;
  return { ...palette, isDark, radius: colors.radius };
}
