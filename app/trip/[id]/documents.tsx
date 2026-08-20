import { useMemo } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/ui/ScreenHeader';
import { EmptyState } from '../../../components/ui/EmptyState';
import { useStorage } from '../../../hooks/useStorage';
import { useTheme } from '../../../hooks/useTheme';
import { useVaultDocuments, useVaultSettings } from '../../../hooks/useVault';
import { DocumentType, Trip, VaultDocument, VaultSettings } from '../../../shared/types';
import {
  DOCUMENT_TYPES, documentsForTrip, expiryColorKey, expiryInfo, fileCountLabel,
  resolveThreshold,
} from '../../../shared/utils/vault';
import { ColorTokens, fonts, radius, spacing } from '../../../theme';

type Styles = ReturnType<typeof createStyles>;

/**
 * Documents here span every category, so a row is badged by what the document
 * *is* rather than by the shelf it sits on — a flight and a passport filed
 * under the same category should still be tellable apart at a glance.
 */
const TYPE_EMOJI: Record<DocumentType, string> = DOCUMENT_TYPES.reduce(
  (acc, { type, emoji }) => ({ ...acc, [type]: emoji }),
  {} as Record<DocumentType, string>
);

function DocumentRow({ document, settings, onOpen, styles, colors }: {
  document: VaultDocument;
  settings: VaultSettings;
  onOpen: () => void;
  styles: Styles;
  colors: ColorTokens;
}) {
  const expiry = expiryInfo(document.expiryDate, resolveThreshold(document, settings));
  const fileCount = fileCountLabel(document);

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onOpen}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${document.title}. ${expiry?.label ?? ''} ${fileCount ?? ''}`.trim()}
    >
      <View style={styles.emojiCircle}>
        <Text style={styles.emojiCircleText}>
          {TYPE_EMOJI[document.documentType] ?? '📄'}
        </Text>
      </View>

      <View style={styles.cardText}>
        <Text style={styles.cardTitle} numberOfLines={1}>{document.title}</Text>

        {!!expiry && (
          <Text
            style={[styles.cardExpiry, { color: colors[expiryColorKey(expiry.status)] }]}
            numberOfLines={1}
          >
            {expiry.label}
          </Text>
        )}

        {!!fileCount && <Text style={styles.cardFiles}>{fileCount}</Text>}
      </View>

      <Text style={styles.chevron}>›</Text>
    </TouchableOpacity>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * Everything filed against one trip — the shortcut from a trip to its own
 * paperwork, so a booking imported into it is reachable without going through
 * Settings and picking the right category.
 *
 * Deliberately not behind the vault's biometric gate. This is the screen
 * someone opens at a check-in desk, and it only ever lists documents already
 * tied to the trip they were looking at.
 */
export default function TripDocumentsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { id } = useLocalSearchParams<{ id?: string }>();
  const tripId = id ?? '';

  const [trips] = useStorage<Trip[]>('we_trips', []);
  const [documents, isLoaded] = useVaultDocuments();
  const [settings] = useVaultSettings();

  const trip = trips.find(t => t.id === tripId) ?? null;

  const tripDocuments = useMemo(
    () => documentsForTrip(documents, tripId),
    [documents, tripId]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Documents"
        onBack={() => router.back()}
        right={
          tripDocuments.length > 0 ? (
            <Text style={styles.headerCount}>{tripDocuments.length}</Text>
          ) : undefined
        }
      />

      <FlatList
        data={tripDocuments}
        keyExtractor={document => document.id}
        contentContainerStyle={[
          styles.list,
          tripDocuments.length === 0 && styles.listEmpty,
        ]}
        ListHeaderComponent={
          trip && tripDocuments.length > 0 ? (
            <Text style={styles.tripName} numberOfLines={1}>{trip.name}</Text>
          ) : null
        }
        renderItem={({ item }) => (
          <DocumentRow
            document={item}
            settings={settings}
            onOpen={() =>
              router.push({
                pathname: '/settings/vault/document/[id]',
                params: { id: item.id },
              })
            }
            styles={styles}
            colors={colors}
          />
        )}
        ListEmptyComponent={
          // Nothing until the first read lands, or this flashes up on the way in.
          isLoaded ? (
            <EmptyState
              emoji="🗂️"
              title="No documents yet"
              body="Bookings you import into this trip are filed here, along with anything you add to the vault against it."
            />
          ) : null
        }
      />
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    headerCount: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textMuted },

    list: { padding: spacing.lg, paddingBottom: 40 },
    // Lets the empty state centre itself in whatever height is left over.
    listEmpty: { flexGrow: 1 },

    tripName: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.md,
    },

    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.md,
      marginBottom: spacing.sm,
    },
    emojiCircle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.wash,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emojiCircleText: { fontSize: 18, lineHeight: 22 },
    cardText: { flex: 1, minWidth: 0, gap: 2 },
    cardTitle: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    cardExpiry: { fontFamily: fonts.body, fontSize: 12 },
    cardFiles: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },
    chevron: { fontSize: 20, color: colors.textMuted },
  });
}
