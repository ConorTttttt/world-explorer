import { ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { BottomSheetBackdrop, BottomSheetModal } from '@gorhom/bottom-sheet';
import type { BottomSheetModalProps } from '@gorhom/bottom-sheet';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface GorhomSheetProps {
  /** Heights the sheet snaps to, e.g. ['50%', '85%']. */
  snapPoints: string[];
  onClose: () => void;
  /**
   * Pinned to the bottom of the sheet and lifted by the keyboard — where a
   * form's Save button belongs, so it can't scroll out of reach.
   */
  footerComponent?: BottomSheetModalProps['footerComponent'];
  /**
   * How this sheet treats one already open. Defaults to the library's 'switch',
   * which minimises the one below; 'push' stacks on top of it instead, which is
   * what a picker opened *from* a sheet wants — the sheet underneath is still
   * the thing being filled in.
   */
  stackBehavior?: BottomSheetModalProps['stackBehavior'];
  /** 'restore' snaps back to the pre-keyboard height when an input blurs. */
  keyboardBlurBehavior?: BottomSheetModalProps['keyboardBlurBehavior'];
  children: ReactNode;
}

/**
 * The @gorhom/bottom-sheet setup shared by the packing sheets: opens at its
 * first snap point, dims what's behind it, and closes on a tap outside or a
 * pan down.
 *
 * A BottomSheetModal rather than a plain BottomSheet, because the packing UI is
 * only one pane of the trip screen: a plain sheet lays itself out inside its
 * parent, so it would dim the pane it opened from and leave the cover above it
 * untouched. The modal renders into the BottomSheetModalProvider at the screen
 * root instead, and covers the lot.
 *
 * The rest of the app's sheets are plain RN Modals from formControls, because
 * the screens opening them have no provider above them.
 */
export function GorhomSheet({
  snapPoints, onClose, footerComponent, stackBehavior, keyboardBlurBehavior, children,
}: GorhomSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const sheetRef = useRef<BottomSheetModal>(null);

  // Callers mount these conditionally, so mounting is the cue to open.
  useEffect(() => {
    sheetRef.current?.present();
  }, []);

  const renderBackdrop = useCallback(
    (props: any) => (
      <BottomSheetBackdrop
        {...props}
        disappearsOnIndex={-1}
        appearsOnIndex={0}
        opacity={0.5}
        onPress={onClose}
      />
    ),
    [onClose]
  );

  return (
    <BottomSheetModal
      ref={sheetRef}
      snapPoints={snapPoints}
      // snapPoints are the whole point here; leaving dynamic sizing on lets the
      // content fight them for the sheet's height.
      enableDynamicSizing={false}
      enablePanDownToClose
      onDismiss={onClose}
      footerComponent={footerComponent}
      stackBehavior={stackBehavior}
      keyboardBlurBehavior={keyboardBlurBehavior}
      // The library's own default (adjustPan) just shoves the whole screen up
      // without resizing it, so a field lower in the sheet can still end up
      // under the keyboard. Resizing lets the sheet's own ScrollView do the
      // job it already knows how to do — scroll a focused field into the
      // shorter space that's left.
      android_keyboardInputMode="adjustResize"
      backdropComponent={renderBackdrop}
      backgroundStyle={styles.sheet}
      handleIndicatorStyle={styles.handle}
    >
      {children}
    </BottomSheetModal>
  );
}

/** Title row inside a GorhomSheet, matching the Modal sheets' SheetHeader. */
export function GorhomSheetHeader({ title, onClose }: { title: string; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.header}>
      <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
      <TouchableOpacity
        style={styles.closeBtn}
        onPress={onClose}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Close"
      >
        <Text style={styles.closeBtnText}>✕</Text>
      </TouchableOpacity>
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    sheet: { backgroundColor: colors.modalBg },
    handle: { backgroundColor: colors.textMuted },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.lg,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    headerTitle: {
      flex: 1,
      fontFamily: fonts.heading,
      fontSize: 18,
      color: colors.textPrimary,
    },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeBtnText: { color: colors.textSecondary, fontSize: 16 },
  });
}
