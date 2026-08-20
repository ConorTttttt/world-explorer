import { useMemo, useState } from 'react';
import {
  View, Text, TouchableOpacity, Image, StyleSheet, ScrollView, Modal, Pressable,
  ActivityIndicator, FlatList, useWindowDimensions,
} from 'react-native';
import { pickPhotos, deletePhoto } from '../../shared/utils/photos';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius } from '../../theme';

interface PhotoGalleryProps {
  photos: string[];
  onChange?: (photos: string[]) => void;
  maxPhotos?: number;
  /** View-only: no add tile, no remove badges — just thumbnails and the tap-to-preview viewer. */
  readOnly?: boolean;
  thumbSize?: number;
}

/** Horizontal thumbnail strip with add/remove and a tap-to-preview full-screen viewer, used for a trip stop's photos. */
export function PhotoGallery({
  photos, onChange, maxPhotos = 12, readOnly = false, thumbSize = 72,
}: PhotoGalleryProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width: screenWidth } = useWindowDimensions();
  const [loading, setLoading] = useState(false);
  // Index rather than uri, so the viewer knows where it sits in the set and can
  // page to its neighbours.
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const handleAdd = async () => {
    if (!onChange) return;
    setLoading(true);
    try {
      const remaining = Math.max(1, maxPhotos - photos.length);
      const picked = await pickPhotos(remaining);
      if (picked.length > 0) onChange([...photos, ...picked]);
    } finally {
      setLoading(false);
    }
  };

  const handleRemove = (uri: string) => {
    if (!onChange) return;
    deletePhoto(uri);
    onChange(photos.filter(p => p !== uri));
  };

  if (photos.length === 0 && readOnly) return null;

  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {photos.map((uri, index) => (
          <View key={`${uri}-${index}`} style={styles.thumbWrap}>
            <TouchableOpacity onPress={() => setPreviewIndex(index)} activeOpacity={0.85}>
              <Image source={{ uri }} style={[styles.thumb, { width: thumbSize, height: thumbSize }]} />
            </TouchableOpacity>
            {!readOnly && (
              <TouchableOpacity
                style={styles.removeBadge}
                onPress={() => handleRemove(uri)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Remove photo"
              >
                <Text style={styles.removeBadgeText}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}

        {!readOnly && photos.length < maxPhotos && (
          <TouchableOpacity
            style={[styles.addTile, { width: thumbSize, height: thumbSize }]}
            onPress={handleAdd}
            disabled={loading}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add photos"
          >
            {loading ? (
              <ActivityIndicator size="small" color={colors.route} />
            ) : (
              <Text style={styles.addTileText}>+</Text>
            )}
          </TouchableOpacity>
        )}
      </ScrollView>

      <Modal
        visible={previewIndex !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewIndex(null)}
      >
        <View style={styles.previewBackdrop}>
          {previewIndex !== null && (
            <FlatList
              data={photos}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(uri, i) => `${uri}-${i}`}
              // initialScrollIndex needs getItemLayout to jump without measuring.
              // ScrollView's contentOffset would have been simpler but is
              // iOS-only, so on Android the viewer would always open on photo 1.
              initialScrollIndex={previewIndex}
              getItemLayout={(_, index) => ({
                length: screenWidth,
                offset: screenWidth * index,
                index,
              })}
              onMomentumScrollEnd={e =>
                setPreviewIndex(
                  Math.round(e.nativeEvent.contentOffset.x / screenWidth)
                )
              }
              renderItem={({ item }) => (
                // Tap anywhere to dismiss, as before. A press that turns into a
                // drag is cancelled by the list, so swiping still works.
                <Pressable
                  style={[styles.previewPage, { width: screenWidth }]}
                  onPress={() => setPreviewIndex(null)}
                >
                  <Image
                    source={{ uri: item }}
                    style={[styles.previewImage, { width: screenWidth }]}
                    resizeMode="contain"
                  />
                </Pressable>
              )}
            />
          )}

          {photos.length > 1 && previewIndex !== null && (
            <View style={styles.previewCounter} pointerEvents="none">
              <Text style={styles.previewCounterText}>
                {previewIndex + 1} / {photos.length}
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={styles.previewClose}
            onPress={() => setPreviewIndex(null)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close photo"
          >
            <Text style={styles.previewCloseText}>✕</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    row: { gap: 8, paddingVertical: 2 },
    thumbWrap: { position: 'relative' },
    thumb: {
      width: 72,
      height: 72,
      borderRadius: radius.md,
      backgroundColor: colors.wash,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
    removeBadge: {
      position: 'absolute',
      top: -5,
      right: -5,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: colors.modalBg,
    },
    removeBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
    addTile: {
      width: 72,
      height: 72,
      borderRadius: radius.md,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.route + '66',
      backgroundColor: colors.routeTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addTileText: { color: colors.route, fontSize: 24, fontWeight: '300', lineHeight: 26 },
    previewBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.92)',
      justifyContent: 'center',
    },
    previewPage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    previewImage: { height: '80%' },
    previewCounter: {
      position: 'absolute',
      top: 60,
      alignSelf: 'center',
      backgroundColor: 'rgba(255,255,255,0.15)',
      borderRadius: radius.full,
      paddingHorizontal: 12,
      paddingVertical: 4,
    },
    previewCounterText: { color: '#fff', fontSize: 12, fontWeight: '600' },
    previewClose: {
      position: 'absolute',
      top: 56,
      right: 20,
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: 'rgba(255,255,255,0.15)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    previewCloseText: { color: '#fff', fontSize: 16 },
  });
}
