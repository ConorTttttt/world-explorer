import { useMemo, useState } from 'react';
import {
  View, Text, TouchableOpacity, Image, StyleSheet, Alert, ActivityIndicator,
} from 'react-native';
import { pickRawPhoto, deletePhoto, persistPhoto } from '../../shared/utils/photos';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens } from '../../theme';
import { ImageCropSheet } from './ImageCropSheet';
import { TravelAvatar, isTravelAvatarId } from './TravelAvatar';

interface AvatarPhotoProps {
  photoUri?: string;
  emoji: string;
  avatarId?: string;
  size?: number;
  onChange: (uri: string | undefined) => void;
}

/** Circular photo picker; a saved photo wins over illustration or emoji. */
export function AvatarPhoto({ photoUri, emoji, avatarId, size = 64, onChange }: AvatarPhotoProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [loading, setLoading] = useState(false);
  // The just-picked, not-yet-cropped image. Its presence is what puts the
  // crop sheet on screen.
  const [cropping, setCropping] = useState<string | null>(null);

  const handlePick = async () => {
    setLoading(true);
    try {
      const uri = await pickRawPhoto();
      if (uri) setCropping(uri);
    } finally {
      setLoading(false);
    }
  };

  const handleCropConfirm = (croppedUri: string) => {
    setCropping(null);
    if (photoUri) deletePhoto(photoUri);
    onChange(persistPhoto(croppedUri));
  };

  const handleRemove = () => {
    if (photoUri) deletePhoto(photoUri);
    onChange(undefined);
  };

  const handlePress = () => {
    if (!photoUri) {
      handlePick();
      return;
    }
    Alert.alert('Contact Photo', undefined, [
      { text: 'Choose New Photo', onPress: handlePick },
      { text: 'Remove Photo', style: 'destructive', onPress: handleRemove },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return (
    <>
      <TouchableOpacity
        style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}
        onPress={handlePress}
        activeOpacity={0.8}
        disabled={loading}
        accessibilityRole="button"
        accessibilityLabel={photoUri ? 'Change contact photo' : 'Add contact photo'}
      >
        {loading ? (
          <ActivityIndicator size="small" color={colors.contacts} />
        ) : photoUri ? (
          <Image source={{ uri: photoUri }} style={[styles.image, { borderRadius: size / 2 }]} />
        ) : isTravelAvatarId(avatarId) ? (
          <TravelAvatar variant={avatarId} size={size} />
        ) : (
          <Text style={{ fontSize: size * 0.42 }}>{emoji}</Text>
        )}
        <View style={styles.editBadge}>
          <Text style={styles.editBadgeText}>{photoUri ? '✎' : '+'}</Text>
        </View>
      </TouchableOpacity>

      {cropping && (
        <ImageCropSheet
          uri={cropping}
          aspect={1}
          onConfirm={handleCropConfirm}
          onCancel={() => setCropping(null)}
        />
      )}
    </>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    avatar: {
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '44',
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'flex-start',
    },
    image: {
      width: '100%',
      height: '100%',
    },
    editBadge: {
      position: 'absolute',
      bottom: -2,
      right: -2,
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.contacts,
      borderWidth: 2,
      borderColor: colors.modalBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    editBadgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  });
}
