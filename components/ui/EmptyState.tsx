import { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, spacing } from '../../theme';

interface EmptyStateProps {
  emoji: string;
  title: string;
  body: string;
}

/** Centred emoji + title + explanation, for empty lists and unbuilt screens. */
export function EmptyState({ emoji, title, body }: EmptyStateProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.wrap}>
      <Text style={styles.emoji}>{emoji}</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    wrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.xxl,
      paddingBottom: 60,
    },
    // Android clips tall glyphs without an explicit lineHeight.
    emoji: { fontSize: 44, lineHeight: 52, marginBottom: spacing.md },
    title: {
      fontFamily: fonts.heading,
      fontSize: 17,
      color: colors.textPrimary,
      marginBottom: 6,
    },
    body: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      textAlign: 'center',
    },
  });
}
