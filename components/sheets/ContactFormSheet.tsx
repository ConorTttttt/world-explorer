import { useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView,
  Modal, KeyboardAvoidingView, Platform, Pressable, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CityEntry, Country, Person } from '../../shared/types';
import { getCountryOptions } from '../../shared/utils/countries';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius, spacing } from '../../theme';
import { GradientButton } from '../ui/GradientButton';
import { AvatarPhoto } from '../ui/AvatarPhoto';
import { TravelAvatar, TRAVEL_AVATARS, TravelAvatarId, isTravelAvatarId } from '../ui/TravelAvatar';
import { BirthdayField } from '../ui/BirthdayField';
import {
  CityField, CountryField, CountryPicker, Field, FormScrollView, SheetHeader, useFormStyles,
} from './formControls';

interface ContactFormSheetProps {
  /** Omit to create a new contact; pass one to edit it in place. */
  person?: Person;
  onSave: (person: Person) => void;
  onClose: () => void;
}

const EMOJI_CHOICES = [
  '🧑', '👩', '👨', '🧔', '👱', '👵', '👴', '🧓',
  '😎', '🤠', '🥳', '🤓', '🦊', '🐻', '🐼', '🦁',
];

/** Which field the country picker is currently choosing for. */
type CountryTarget = 'met' | 'lives' | null;

function newId(): string {
  return `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * A Person stores the "met" country as a code and the "lives in" country as a
 * bare name, but the picker works in full Country objects (it needs the
 * centroid). These rebuild one from what was saved, falling back to a
 * zero-centroid stub so an unrecognised value still shows its name rather than
 * silently clearing the field.
 */
function findCountryByCode(code: string, name: string): Country | null {
  if (!code && !name) return null;
  const match = getCountryOptions().find(c => c.code === code);
  return match ?? (name ? { code, name, lat: 0, lng: 0 } : null);
}

function findCountryByName(name: string): Country | null {
  if (!name) return null;
  const match = getCountryOptions().find(c => c.name === name);
  return match ?? { code: '', name, lat: 0, lng: 0 };
}

export function ContactFormSheet({ person, onSave, onClose }: ContactFormSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const isEditing = !!person;

  const [emoji, setEmoji] = useState(person?.emoji || EMOJI_CHOICES[0]);
  const [photoUri, setPhotoUri] = useState(person?.photoUri);
  const [avatarId, setAvatarId] = useState<TravelAvatarId | undefined>(() => {
    if (person) return isTravelAvatarId(person.avatarId) ? person.avatarId : undefined;
    return TRAVEL_AVATARS[Math.floor(Math.random() * TRAVEL_AVATARS.length)].id;
  });
  const [name, setName] = useState(person?.name ?? '');
  const [metCountry, setMetCountry] = useState<Country | null>(() =>
    person ? findCountryByCode(person.countryCode, person.countryName) : null
  );
  const [city, setCity] = useState(person?.city ?? '');
  const [nationality, setNationality] = useState(person?.nationality ?? '');
  const [livesInCountry, setLivesInCountry] = useState<Country | null>(() =>
    person ? findCountryByName(person.livesInCountry) : null
  );
  const [livesInCity, setLivesInCity] = useState(person?.livesInCity ?? '');
  const [birthday, setBirthday] = useState(person?.birthday ?? '');
  const [notes, setNotes] = useState(person?.notes ?? '');
  const [countryTarget, setCountryTarget] = useState<CountryTarget>(null);

  const canSave = name.trim().length > 0;

  // Picking a suggested city carries its country along, so a city typed
  // before the country field is touched fills that in too — as long as the
  // country isn't already set to something else, which the city suggestions
  // are themselves restricted to once it is.
  const handleSelectMetCity = (c: CityEntry) => {
    if (!metCountry) {
      const country = getCountryOptions().find(opt => opt.code === c.countryCode);
      if (country) setMetCountry(country);
    }
  };

  const handleSelectLivesInCity = (c: CityEntry) => {
    if (!livesInCountry) {
      const country = getCountryOptions().find(opt => opt.code === c.countryCode);
      if (country) setLivesInCountry(country);
    }
  };

  // Captured once, on mount, as what "unedited" looks like — a blank contact
  // for a new one, or the contact as it was opened for an edit.
  const initialSnapshot = useRef({
    name: person?.name ?? '',
    city: person?.city ?? '',
    nationality: person?.nationality ?? '',
    livesInCity: person?.livesInCity ?? '',
    livesInCountry: person?.livesInCountry ?? '',
    notes: person?.notes ?? '',
    birthday: person?.birthday ?? '',
    metCountryCode: person?.countryCode ?? '',
    emoji: person?.emoji ?? EMOJI_CHOICES[0],
    photoUri: person?.photoUri,
    avatarId,
  }).current;

  const hasUnsavedChanges =
    name !== initialSnapshot.name ||
    city !== initialSnapshot.city ||
    nationality !== initialSnapshot.nationality ||
    livesInCity !== initialSnapshot.livesInCity ||
    (livesInCountry?.name ?? '') !== initialSnapshot.livesInCountry ||
    notes !== initialSnapshot.notes ||
    birthday !== initialSnapshot.birthday ||
    (metCountry?.code ?? '') !== initialSnapshot.metCountryCode ||
    emoji !== initialSnapshot.emoji ||
    photoUri !== initialSnapshot.photoUri ||
    avatarId !== initialSnapshot.avatarId;

  /** Closing without saving loses real work silently, so it's confirmed first
   *  whenever there's something to lose — a blank form or an untouched edit
   *  can close straight away. */
  const requestClose = () => {
    if (!hasUnsavedChanges) {
      onClose();
      return;
    }
    Alert.alert(
      isEditing ? 'Discard changes?' : 'Discard this contact?',
      isEditing
        ? 'Your edits to this contact have not been saved.'
        : 'This contact has not been saved and will be lost.',
      [
        { text: 'Keep Editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: onClose },
      ]
    );
  };

  const handleSave = () => {
    if (!canSave) return;
    onSave({
      // Identity is preserved when editing so trips that reference this person
      // by id keep matching.
      id: person?.id ?? newId(),
      createdAt: person?.createdAt ?? new Date().toISOString(),
      name: name.trim(),
      countryCode: metCountry?.code ?? '',
      countryName: metCountry?.name ?? '',
      city: city.trim(),
      nationality: nationality.trim(),
      livesInCity: livesInCity.trim(),
      livesInCountry: livesInCountry?.name ?? '',
      notes: notes.trim(),
      emoji,
      photoUri,
      avatarId,
      // Left off entirely when unset, so a contact saved without one doesn't
      // carry an empty string around forever.
      ...(birthday ? { birthday } : {}),
    });
  };

  const handleCountrySelect = (c: Country) => {
    if (countryTarget === 'met') setMetCountry(c);
    else if (countryTarget === 'lives') setLivesInCountry(c);
    setCountryTarget(null);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={requestClose}>
      <Pressable style={formStyles.backdrop} onPress={requestClose} />

      {/* box-none so taps on the empty area above the sheet reach the backdrop */}
      <KeyboardAvoidingView
        style={formStyles.sheetWrap}
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          {countryTarget ? (
            <CountryPicker
              onSelect={handleCountrySelect}
              onCancel={() => setCountryTarget(null)}
            />
          ) : (
            <>
              <SheetHeader title={isEditing ? 'Edit Contact' : 'New Contact'} onClose={requestClose} />

              <FormScrollView
                style={formStyles.body}
                contentContainerStyle={formStyles.bodyContent}
              >
                <Text style={formStyles.fieldLabel}>Photo (optional)</Text>
                <AvatarPhoto
                  photoUri={photoUri}
                  emoji={emoji}
                  avatarId={avatarId}
                  size={72}
                  onChange={setPhotoUri}
                />

                <Text style={[formStyles.fieldLabel, styles.emojiLabel]}>
                  Illustrated avatar {photoUri ? '(shown when there’s no photo)' : ''}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.avatarRow}
                >
                  {TRAVEL_AVATARS.map(option => (
                    <TouchableOpacity
                      key={option.id}
                      style={[
                        styles.avatarOption,
                        avatarId === option.id && styles.avatarOptionActive,
                      ]}
                      onPress={() => setAvatarId(option.id)}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={`Use ${option.label} avatar`}
                      accessibilityState={{ selected: avatarId === option.id }}
                    >
                      <TravelAvatar variant={option.id} size={44} />
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <Text style={[formStyles.fieldLabel, styles.emojiLabel]}>
                  Or choose an emoji
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.emojiRow}
                >
                  {EMOJI_CHOICES.map(e => (
                    <TouchableOpacity
                      key={e}
                      style={[styles.emojiBtn, !avatarId && emoji === e && styles.emojiBtnActive]}
                      onPress={() => { setEmoji(e); setAvatarId(undefined); }}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.emojiBtnText}>{e}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <Field
                  label="Name"
                  value={name}
                  onChangeText={setName}
                  placeholder="Who did you meet?"
                />

                <Text style={formStyles.sectionLabel}>Where you met</Text>
                <CountryField
                  label="Country"
                  country={metCountry}
                  onPress={() => setCountryTarget('met')}
                  onClear={() => setMetCountry(null)}
                />
                <CityField
                  label="City"
                  value={city}
                  onChangeText={setCity}
                  placeholder="e.g. Lisbon"
                  countryCode={metCountry?.code}
                  onSelectCity={handleSelectMetCity}
                />

                <Text style={formStyles.sectionLabel}>About them</Text>
                <BirthdayField value={birthday} onChange={setBirthday} />
                <Field
                  label="Nationality"
                  value={nationality}
                  onChangeText={setNationality}
                  placeholder="e.g. Brazilian"
                />
                <CountryField
                  label="Lives in (country)"
                  country={livesInCountry}
                  onPress={() => setCountryTarget('lives')}
                  onClear={() => setLivesInCountry(null)}
                />
                <CityField
                  label="Lives in (city)"
                  value={livesInCity}
                  onChangeText={setLivesInCity}
                  placeholder="e.g. São Paulo"
                  countryCode={livesInCountry?.code}
                  onSelectCity={handleSelectLivesInCity}
                />
                <Field
                  label="Notes"
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="How you met, what you talked about..."
                  multiline
                />
              </FormScrollView>

              <View style={formStyles.footer}>
                <GradientButton
                  title={isEditing ? 'Save Changes' : 'Save Contact'}
                  onPress={handleSave}
                  disabled={!canSave}
                  style={styles.saveBtn}
                  textStyle={styles.saveBtnText}
                />
              </View>
            </>
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    emojiLabel: { marginTop: spacing.xl, fontWeight: '600', color: colors.textSecondary },
    avatarRow: { gap: spacing.sm, paddingBottom: spacing.sm, paddingRight: spacing.xl },
    avatarOption: {
      width: 50,
      height: 50,
      borderRadius: 25,
      borderWidth: 3,
      borderColor: 'transparent',
      overflow: 'hidden',
      justifyContent: 'center',
      alignItems: 'center',
    },
    avatarOptionActive: { borderColor: colors.contacts },
    emojiRow: { gap: spacing.sm, paddingBottom: spacing.md, paddingRight: spacing.xl },
    emojiBtn: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emojiBtnActive: {
      backgroundColor: colors.contactsTint,
      borderColor: colors.contacts,
    },
    emojiBtnText: { fontSize: 22 },
    saveBtn: { paddingVertical: spacing.md, minHeight: 44, justifyContent: 'center' },
    saveBtnText: { fontSize: 15, fontWeight: '600' },
  });
}
