import { useEffect, useMemo, useState } from 'react';
import {
  Modal, View, Text, StyleSheet, TouchableOpacity, Image as RNImage,
  ActivityIndicator, useWindowDimensions,
} from 'react-native';
import Animated, {
  useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as ImageManipulator from 'expo-image-manipulator';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface ImageCropSheetProps {
  /** The just-picked image, before it's been cropped or persisted anywhere. */
  uri: string;
  /** width / height of the box the cropped image will be shown in. */
  aspect: number;
  /** Resolves with the cropped image's (temporary, cache) URI. */
  onConfirm: (uri: string) => void;
  onCancel: () => void;
}

/**
 * Lets the person pinch and drag a picked photo into place before it becomes
 * a cover or an avatar, instead of leaving it to whatever `resizeMode="cover"`
 * happens to centre — the box is almost never the photo's own aspect ratio,
 * so without this the part that actually gets shown is a guess.
 *
 * The image always fills the frame (like `resizeMode="cover"`, but
 * draggable): scale never drops low enough to reveal empty space at the
 * edges, so there's no way to end up with letterboxing by accident.
 */
export function ImageCropSheet({ uri, aspect, onConfirm, onCancel }: ImageCropSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width: screenWidth } = useWindowDimensions();

  const boxWidth = Math.min(screenWidth - spacing.xl * 2, 480);
  const boxHeight = boxWidth / aspect;

  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    RNImage.getSize(
      uri,
      (width, height) => { if (isCurrent) setNatural({ width, height }); },
      // A source RNImage can't read (an odd format, a dead file) — fall back to
      // the box's own ratio so the sheet still shows something croppable
      // rather than spinning forever.
      () => { if (isCurrent) setNatural({ width: boxWidth, height: boxHeight }); }
    );
    return () => { isCurrent = false; };
  }, [uri, boxWidth, boxHeight]);

  // The scale at which the image exactly covers the box — the floor scale can
  // never go under this, or a gap would open up along one edge.
  const baseScale = natural
    ? Math.max(boxWidth / natural.width, boxHeight / natural.height)
    : 1;

  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);

  // Explicitly a worklet — it's called from inside the gesture callbacks,
  // which run on the UI thread, and a plain closure isn't safe to invoke there.
  const clamp = (value: number, limit: number) => {
    'worklet';
    return limit <= 0 ? 0 : Math.min(limit, Math.max(-limit, value));
  };

  const pan = Gesture.Pan().onUpdate(e => {
    if (!natural) return;
    const displayedWidth = natural.width * baseScale * scale.value;
    const displayedHeight = natural.height * baseScale * scale.value;
    const maxX = (displayedWidth - boxWidth) / 2;
    const maxY = (displayedHeight - boxHeight) / 2;
    translateX.value = clamp(savedTranslateX.value + e.translationX, maxX);
    translateY.value = clamp(savedTranslateY.value + e.translationY, maxY);
  }).onEnd(() => {
    savedTranslateX.value = translateX.value;
    savedTranslateY.value = translateY.value;
  });

  const pinch = Gesture.Pinch().onUpdate(e => {
    if (!natural) return;
    const nextScale = Math.max(1, Math.min(4, savedScale.value * e.scale));
    scale.value = nextScale;

    // Re-clamp translation immediately — zooming out can strand the image
    // short of the edge it was pinned to.
    const displayedWidth = natural.width * baseScale * nextScale;
    const displayedHeight = natural.height * baseScale * nextScale;
    const maxX = (displayedWidth - boxWidth) / 2;
    const maxY = (displayedHeight - boxHeight) / 2;
    translateX.value = clamp(translateX.value, maxX);
    translateY.value = clamp(translateY.value, maxY);
  }).onEnd(() => {
    savedScale.value = scale.value;
    savedTranslateX.value = translateX.value;
    savedTranslateY.value = translateY.value;
  });

  const gesture = Gesture.Simultaneous(pan, pinch);

  const imageStyle = useAnimatedStyle(() => ({
    width: (natural?.width ?? boxWidth) * baseScale,
    height: (natural?.height ?? boxHeight) * baseScale,
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  const reset = () => {
    scale.value = withTiming(1);
    savedScale.value = 1;
    translateX.value = withTiming(0);
    savedTranslateX.value = 0;
    translateY.value = withTiming(0);
    savedTranslateY.value = 0;
  };

  const confirm = async () => {
    if (!natural || saving) return;
    setSaving(true);
    try {
      const effectiveScale = baseScale * scale.value;
      // The box's top-left corner, expressed in the displayed image's own
      // coordinate space, then converted back to the source image's pixels.
      const cropX = (natural.width * baseScale - boxWidth) / 2 / baseScale
        - translateX.value / effectiveScale;
      const cropY = (natural.height * baseScale - boxHeight) / 2 / baseScale
        - translateY.value / effectiveScale;
      const cropWidth = boxWidth / effectiveScale;
      const cropHeight = boxHeight / effectiveScale;

      const result = await ImageManipulator.manipulateAsync(
        uri,
        [{
          crop: {
            originX: Math.max(0, Math.min(natural.width - cropWidth, cropX)),
            originY: Math.max(0, Math.min(natural.height - cropHeight, cropY)),
            width: Math.min(natural.width, cropWidth),
            height: Math.min(natural.height, cropHeight),
          },
        }],
        { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG }
      );
      onConfirm(result.uri);
    } catch {
      // The crop math above is defensive, but a corrupt or unreadable source
      // image can still fail here — fall back to the untouched original
      // rather than leaving the sheet stuck on a spinner.
      onConfirm(uri);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <Text style={styles.title}>Reposition Photo</Text>
        <Text style={styles.hint}>Drag and pinch to choose what shows</Text>

        <View style={[styles.box, { width: boxWidth, height: boxHeight }]}>
          {!natural ? (
            <ActivityIndicator color={colors.textMuted} />
          ) : (
            <GestureDetector gesture={gesture}>
              <Animated.View style={styles.clip}>
                <Animated.Image source={{ uri }} style={imageStyle} />
              </Animated.View>
            </GestureDetector>
          )}
        </View>

        <TouchableOpacity onPress={reset} style={styles.resetBtn} accessibilityRole="button">
          <Text style={styles.resetText}>Reset</Text>
        </TouchableOpacity>

        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.actionBtn, styles.cancelBtn]}
            onPress={onCancel}
            disabled={saving}
            accessibilityRole="button"
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, styles.confirmBtn, { backgroundColor: colors.contacts }]}
            onPress={confirm}
            disabled={saving || !natural}
            accessibilityRole="button"
          >
            {saving ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.confirmText}>Use Photo</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.92)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
    },
    title: { fontFamily: fonts.headingMedium, fontSize: 17, color: '#fff' },
    hint: { fontFamily: fonts.body, fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 4, marginBottom: spacing.xl },
    box: {
      borderRadius: radius.md,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.25)',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255,255,255,0.05)',
    },
    clip: { width: '100%', height: '100%', overflow: 'hidden' },
    resetBtn: { marginTop: spacing.md, padding: spacing.sm },
    resetText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: 'rgba(255,255,255,0.7)' },
    actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl, width: '100%' },
    actionBtn: {
      flex: 1,
      minHeight: 48,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cancelBtn: { backgroundColor: 'rgba(255,255,255,0.1)' },
    cancelText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: '#fff' },
    confirmBtn: {},
    confirmText: { fontFamily: fonts.bodyBold, fontSize: 15, color: '#fff' },
  });
}
