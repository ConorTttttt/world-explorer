import { useMemo } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, FlatList, Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius, spacing } from '../../theme';
import { SheetHeader, useFormStyles } from './formControls';

export interface CountryListEntry {
  code: string;
  name: string;
  continent: string;
  flagUrl: string | null;
}

interface CountryListSheetProps {
  title: string;
  countries: CountryListEntry[];
  /** Tints the count badge — pass the stat card's colour so they read as linked. */
  accentColor: string;
  emptyMessage: string;
  onClose: () => void;
}

/**
 * Read-only list of countries behind a stat. Uses the Modal-based sheet pattern
 * from formControls rather than @gorhom/bottom-sheet, since the screens that
 * open it aren't wrapped in a BottomSheetModalProvider.
 */
export function CountryListSheet({
  title,
  countries,
  accentColor,
  emptyMessage,
  onClose,
}: CountryListSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title={title} onClose={onClose} />

          <View style={styles.countRow}>
            <View style={[styles.countBadge, { backgroundColor: accentColor + '22', borderColor: accentColor + '55' }]}>
              <Text style={[styles.countText, { color: accentColor }]}>{countries.length}</Text>
            </View>
            <Text style={styles.countLabel}>
              {countries.length === 1 ? 'country' : 'countries'}
            </Text>
          </View>

          <FlatList
            data={countries}
            keyExtractor={c => c.code}
            style={styles.listWrap}
            contentContainerStyle={styles.list}
            renderItem={({ item }) => (
              <View style={styles.row}>
                <View style={styles.flagBadge}>
                  {item.flagUrl ? (
                    <Image
                      source={{ uri: item.flagUrl }}
                      style={styles.flagImage}
                      accessibilityLabel={item.name}
                    />
                  ) : (
                    <Text style={styles.flagFallback}>🌐</Text>
                  )}
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.rowName} numberOfLines={1}>{item.name}</Text>
                  {!!item.continent && (
                    <Text style={styles.rowContinent}>{item.continent}</Text>
                  )}
                </View>
                <Text style={styles.rowCode}>{item.code}</Text>
              </View>
            )}
            ListEmptyComponent={<Text style={formStyles.pickerEmpty}>{emptyMessage}</Text>}
          />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    countRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.lg,
    },
    countBadge: {
      paddingHorizontal: 10,
      paddingVertical: 3,
      borderRadius: radius.full,
      borderWidth: 0.5,
    },
    countText: { fontSize: 13, fontWeight: '700' },
    countLabel: { color: colors.textMuted, fontSize: 12 },
    // Cap the height so a long list doesn't push the sheet past the screen, and
    // let it shrink to fit a short one.
    listWrap: { flexShrink: 1, maxHeight: 460 },
    list: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: 10,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    flagBadge: {
      width: 30,
      height: 30,
      borderRadius: 15,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.wash,
      borderWidth: 1,
      borderColor: colors.hairline,
    },
    flagImage: { width: '100%', height: '100%' },
    flagFallback: { fontSize: 12 },
    rowText: { flex: 1 },
    rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
    rowContinent: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
    rowCode: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  });
}
