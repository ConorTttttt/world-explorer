import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useTheme } from '../../hooks/useTheme';
import { Person } from '../../shared/types';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface ExpenseSplitSheetProps {
  /** Contacts tagged on this trip — the only people who could have been there. */
  people: Person[];
  personIds: string[];
  /** Who paid; null means the user. */
  payerId: string | null;
  onTogglePerson: (personId: string) => void;
  onSelectPayer: (payerId: string | null) => void;
  onClose: () => void;
}

/**
 * Who an expense is shared with, and who actually paid for it.
 *
 * The two questions live on one sheet because the second only makes sense in
 * terms of the first: the payer options are the user plus whoever the expense
 * has just been split with.
 */
export function ExpenseSplitSheet({
  people, personIds, payerId, onTogglePerson, onSelectPayer, onClose,
}: ExpenseSplitSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const sharers = people.filter(person => personIds.includes(person.id));

  return (
    <GorhomSheet snapPoints={['55%', '90%']} onClose={onClose} stackBehavior="push">
      <GorhomSheetHeader title="Split" onClose={onClose} />

      <BottomSheetScrollView contentContainerStyle={styles.content}>
        {people.length === 0 ? (
          <Text style={styles.empty}>
            No contacts on this trip yet. Add them to the trip and they'll show up
            here to split expenses with.
          </Text>
        ) : (
          <>
            <Text style={styles.sectionLabel}>Split with</Text>
            {people.map(person => {
              const checked = personIds.includes(person.id);
              return (
                <TouchableOpacity
                  key={person.id}
                  style={styles.row}
                  onPress={() => onTogglePerson(person.id)}
                  activeOpacity={0.7}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  accessibilityLabel={person.name}
                >
                  <View style={[styles.checkbox, checked && styles.checkboxOn]}>
                    {checked && <Text style={styles.checkboxMark}>✓</Text>}
                  </View>

                  {person.photoUri ? (
                    <Image source={{ uri: person.photoUri }} style={styles.avatar} />
                  ) : (
                    <View style={[styles.avatar, styles.avatarFallback]}>
                      <Text style={styles.avatarEmoji}>{person.emoji}</Text>
                    </View>
                  )}

                  <Text style={styles.name} numberOfLines={1}>{person.name}</Text>
                </TouchableOpacity>
              );
            })}

            <Text style={styles.sectionLabel}>Who paid?</Text>
            {/* The user is always an option — they're on every expense on their
                own trip, whether or not they're one of the contacts. */}
            <TouchableOpacity
              style={styles.row}
              onPress={() => onSelectPayer(null)}
              activeOpacity={0.7}
              accessibilityRole="radio"
              accessibilityState={{ selected: payerId === null }}
              accessibilityLabel="Me"
            >
              <View style={[styles.radio, payerId === null && styles.radioOn]}>
                {payerId === null && <View style={styles.radioDot} />}
              </View>
              <Text style={styles.name}>Me</Text>
            </TouchableOpacity>

            {sharers.map(person => {
              const selected = payerId === person.id;
              return (
                <TouchableOpacity
                  key={person.id}
                  style={styles.row}
                  onPress={() => onSelectPayer(person.id)}
                  activeOpacity={0.7}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={person.name}
                >
                  <View style={[styles.radio, selected && styles.radioOn]}>
                    {selected && <View style={styles.radioDot} />}
                  </View>
                  <Text style={styles.name} numberOfLines={1}>{person.name}</Text>
                </TouchableOpacity>
              );
            })}

            {sharers.length === 0 && (
              <Text style={styles.hint}>
                Tick someone above and they can be the one who paid.
              </Text>
            )}
          </>
        )}
      </BottomSheetScrollView>
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { paddingHorizontal: spacing.xl, paddingBottom: 40 },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: spacing.lg,
      marginBottom: spacing.xs,
    },

    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.sm,
      paddingVertical: 10,
      borderRadius: radius.md,
    },

    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 1.5,
      borderColor: colors.hairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: colors.contacts, borderColor: colors.contacts },
    // Always the dark theme's near-white: this tick sits on the blue fill in
    // both themes, where the light theme's near-black would vanish.
    checkboxMark: { fontFamily: fonts.bodyBold, fontSize: 12, color: darkColors.textPrimary },

    radio: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: colors.hairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioOn: { borderColor: colors.contacts },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.contacts },

    avatar: { width: 28, height: 28, borderRadius: 14 },
    avatarFallback: {
      backgroundColor: colors.contactsTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarEmoji: { fontSize: 14 },
    name: { flex: 1, minWidth: 0, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },

    hint: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, paddingHorizontal: spacing.sm },
    empty: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      paddingTop: spacing.md,
    },
  });
}
