import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { Card, Text } from '../../../../shared/ui';
import { useTheme } from '../../../../shared/theme';

export function ProfileAction({
  icon: Icon,
  label,
  onPress,
  loading,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  // Carregando: mostra o indicador e não aceita outro toque.
  loading?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: loading }}
      disabled={loading}
      onPress={onPress}
    >
      <Card style={styles.action}>
        <Icon size={20} color={colors.highlight} />
        <Text variant="title" style={styles.flex}>
          {label}
        </Text>
        {loading ? (
          <ActivityIndicator size="small" color={colors.mutedForeground} />
        ) : (
          <ChevronRight size={18} color={colors.mutedForeground} />
        )}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  action: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
});
