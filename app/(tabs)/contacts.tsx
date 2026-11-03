import { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, Image, ScrollView,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ActionSheet } from '../../components/sheets/ActionSheet';
import { ContactFormSheet } from '../../components/sheets/ContactFormSheet';
import { ContactDetailSheet } from '../../components/sheets/ContactDetailSheet';
import { ContactFilterSheet } from '../../components/sheets/ContactFilterSheet';
import { GradientButton } from '../../components/ui/GradientButton';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { EmptyState } from '../../components/ui/EmptyState';
import { TabBarSpacer } from '../../components/ui/TabBar';
import { useHideTabBarOnScroll } from '../../hooks/useTabBarVisibility';
import { SharedCountries } from '../../components/ui/SharedCountries';
import { TravelAvatar, isTravelAvatarId } from '../../components/ui/TravelAvatar';
import { useStorage } from '../../hooks/useStorage';
import { useTheme } from '../../hooks/useTheme';
import { Person, Trip } from '../../shared/types';
import {
  BIRTHDAY_SOON_DAYS, daysUntilBirthday, formatBirthdayCountdown,
} from '../../shared/utils/birthdays';
import { getSharedPlacesWithPerson, groupSharedPlacesByCountry } from '../../shared/utils/people';
import { getFlagUrlForCountryName } from '../../shared/utils/flags';
import {
  CONTACT_SORT_OPTIONS, ContactFilterKey, ContactFilters, ContactSort, DEFAULT_CONTACT_SORT,
  EMPTY_CONTACT_FILTERS, buildContactFilterOptions, countActiveContactFilters, filterPeople,
  getAvailableContactFilterKeys, getContactFilterDimension, sortPeople,
} from '../../shared/utils/contactFilters';
import { ColorTokens, spacing, radius } from '../../theme';

function ContactCard({ person, trips, onPress, onLongPress, index = 0, styles }: {
  person: Person; trips: Trip[]; onPress: () => void; onLongPress: () => void;
  index?: number; styles: ReturnType<typeof createStyles>;
}) {
  const sharedCountries = groupSharedPlacesByCountry(
    getSharedPlacesWithPerson(person.id, trips)
  );

  const metTag = person.city
    ? `Met in ${person.city}${person.countryName ? `, ${person.countryName}` : ''}`
    : person.countryName ? `Met in ${person.countryName}` : '';

  const livesTag = person.livesInCity || person.livesInCountry
    ? `Lives in ${[person.livesInCity, person.livesInCountry].filter(Boolean).join(', ')}`
    : '';
  const livesFlagUrl = getFlagUrlForCountryName(person.livesInCountry, 'w40');

  // Only surfaced while it's close enough to act on — the full date lives on
  // their detail sheet.
  const birthdayDays = daysUntilBirthday(person.birthday);
  const birthdaySoon =
    birthdayDays !== null && birthdayDays <= BIRTHDAY_SOON_DAYS ? birthdayDays : null;

  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index * 30, 200)).duration(200)}>
      <TouchableOpacity
        style={styles.card}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={400}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Open ${person.name}`}
        accessibilityHint="Long press to edit this contact"
      >
        <View style={styles.cardRow}>
          <View style={styles.avatar}>
            {person.photoUri ? (
              <Image source={{ uri: person.photoUri }} style={styles.avatarImage} />
            ) : isTravelAvatarId(person.avatarId) ? (
              <TravelAvatar variant={person.avatarId} size={44} />
            ) : (
              <Text style={styles.avatarEmoji}>{person.emoji}</Text>
            )}
          </View>
          <View style={styles.personDetails}>
            <View style={styles.nameRow}>
              <Text style={styles.personName} numberOfLines={1}>{person.name}</Text>
              {birthdaySoon !== null && (
                <View style={styles.birthdayChip}>
                  {/* The cake sits in its own Text: emoji carry taller metrics
                      than the label, and inline they drag the whole line's
                      height around and clip against the chip. */}
                  <Text style={styles.birthdayChipEmoji}>🎂</Text>
                  <Text style={styles.birthdayChipText} numberOfLines={1}>
                    {formatBirthdayCountdown(birthdaySoon)}
                  </Text>
                </View>
              )}
            </View>
            {!!metTag && (
              <Text style={styles.personMeta} numberOfLines={1}>{metTag}</Text>
            )}
            {!!livesTag && (
              <View style={styles.livesRow}>
                {livesFlagUrl && (
                  <Image
                    source={{ uri: livesFlagUrl }}
                    style={styles.livesFlag}
                    accessibilityLabel={person.livesInCountry}
                  />
                )}
                <Text style={styles.livesText} numberOfLines={1}>{livesTag}</Text>
              </View>
            )}
            {!!person.nationality && (
              <Text style={styles.nationality}>{person.nationality}</Text>
            )}
          </View>
          <Ionicons name="chevron-forward" size={16} color={styles.chevron.color} />
        </View>

        {sharedCountries.length > 0 && (
          <View style={styles.sharedPlaces}>
            <Text style={styles.sharedLabel}>Travelled together</Text>
            <SharedCountries countries={sharedCountries} maxVisible={3} compact />
          </View>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function ContactsScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tabBarScroll = useHideTabBarOnScroll();

  const router = useRouter();
  // Set when the Trips tab links here to show one of a trip's companions.
  const { personId } = useLocalSearchParams<{ personId?: string }>();

  const [people, setPeople] = useStorage<Person[]>('we_people', []);
  const [trips] = useStorage<Trip[]>('we_trips', []);
  const [sort, setSort] = useStorage<ContactSort>('we_contacts_sort', DEFAULT_CONTACT_SORT);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ContactFilters>(EMPTY_CONTACT_FILTERS);
  /** Which filter's picker is open, if any. */
  const [pickingFilter, setPickingFilter] = useState<ContactFilterKey | null>(null);
  const [pickingSort, setPickingSort] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [openPersonId, setOpenPersonId] = useState<string | null>(null);
  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);

  useEffect(() => {
    if (personId) setOpenPersonId(personId);
  }, [personId]);

  const closeDetail = () => {
    setOpenPersonId(null);
    // Clear the link param too, so arriving on the same contact a second time
    // still counts as a change and reopens the sheet.
    if (personId) router.setParams({ personId: '' });
  };

  const handleCreate = (person: Person) => {
    setPeople(prev => [...prev, person]);
    setIsAdding(false);
  };

  const handleUpdate = (person: Person) => {
    setPeople(prev => prev.map(p => (p.id === person.id ? person : p)));
    setEditingPersonId(null);
  };

  const handleDelete = (id: string) => {
    setPeople(prev => prev.filter(p => p.id !== id));
    closeDetail();
  };

  const handleSelectTrip = (id: string) => {
    closeDetail();
    router.navigate({ pathname: '/trips', params: { tripId: id } });
  };

  // Looked up by id rather than held as an object, so the sheets re-read the
  // person if the underlying list changes while they're open.
  const openPerson = openPersonId
    ? people.find(p => p.id === openPersonId) ?? null
    : null;
  const editingPerson = editingPersonId
    ? people.find(p => p.id === editingPersonId) ?? null
    : null;

  const filtered = useMemo(
    () => sortPeople(filterPeople(people, filters, search), sort),
    [people, filters, search, sort]
  );

  // Only offer a pill for a dimension somebody has actually filled in, and keep
  // that decision on the full list so pills don't appear and vanish as you filter.
  const filterKeys = useMemo(() => getAvailableContactFilterKeys(people), [people]);
  const activeFilterCount = countActiveContactFilters(filters);

  const pickerOptions = useMemo(
    () => (pickingFilter ? buildContactFilterOptions(people, filters, pickingFilter) : []),
    [people, filters, pickingFilter]
  );

  const setFilter = (key: ContactFilterKey, value: string | null) => {
    setFilters(prev => ({ ...prev, [key]: value }));
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Travel Rolodex</Text>
        <View style={styles.headerActions}>
          <ThemeToggle />
          <GradientButton
            title="+ Add"
            onPress={() => setIsAdding(true)}
            style={styles.addBtn}
            textStyle={styles.addBtnText}
          />
        </View>
      </View>

      <View style={styles.searchRow}>
        <View style={styles.searchField}>
          <Ionicons name="search-outline" size={16} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search contacts..."
            placeholderTextColor={colors.textMuted}
            value={search}
            onChangeText={setSearch}
          />
        </View>

        <TouchableOpacity
          style={styles.sortBtn}
          onPress={() => setPickingSort(true)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Sort contacts: ${
            CONTACT_SORT_OPTIONS.find(o => o.value === sort)?.label ?? ''
          }. Change`}
        >
          <Ionicons name="swap-vertical-outline" size={16} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {filterKeys.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.filterScroll}
          contentContainerStyle={styles.filterRow}
        >
          {filterKeys.map(key => {
            const dimension = getContactFilterDimension(key);
            const value = filters[key];
            return (
              <TouchableOpacity
                key={key}
                style={[styles.filterPill, !!value && styles.filterPillActive]}
                onPress={() => setPickingFilter(key)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: !!value }}
                accessibilityLabel={
                  value
                    ? `${dimension.label}: ${value}. Change`
                    : `Filter by ${dimension.label.toLowerCase()}`
                }
              >
                <Text
                  style={[styles.filterPillText, !!value && styles.filterPillTextActive]}
                  numberOfLines={1}
                >
                  {value ? `${dimension.shortLabel} ${value}` : dimension.label}
                </Text>
                {value ? (
                  <TouchableOpacity
                    onPress={() => setFilter(key, null)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={`Clear ${dimension.label.toLowerCase()} filter`}
                  >
                    <Text style={styles.filterPillClear}>✕</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.filterPillChevron}>▾</Text>
                )}
              </TouchableOpacity>
            );
          })}

          {activeFilterCount > 0 && (
            <TouchableOpacity
              style={styles.clearAllPill}
              onPress={() => setFilters(EMPTY_CONTACT_FILTERS)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Clear all filters"
            >
              <Text style={styles.clearAllText}>Clear all</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}

      <Animated.FlatList
        {...tabBarScroll}
        data={filtered}
        keyExtractor={p => p.id}
        renderItem={({ item, index }) => (
          <ContactCard
            person={item}
            trips={trips}
            onPress={() => setOpenPersonId(item.id)}
            onLongPress={() => setEditingPersonId(item.id)}
            index={index}
            styles={styles}
          />
        )}
        contentContainerStyle={styles.list}
        ListFooterComponent={<TabBarSpacer />}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <EmptyState
              emoji="👥"
              title={
                search
                  ? `No results for "${search}"`
                  : activeFilterCount > 0
                    ? 'No contacts match these filters'
                    : 'No contacts yet'
              }
              body={
                activeFilterCount > 0
                  ? 'Try clearing a filter or widening your search'
                  : search
                    ? 'Try a different name, city, or country'
                    : 'Tap + Add to save someone you met, or import your data from the web app'
              }
            />
          </View>
        }
      />

      {pickingFilter && (
        <ContactFilterSheet
          title={getContactFilterDimension(pickingFilter).label}
          options={pickerOptions}
          selected={filters[pickingFilter]}
          onSelect={value => {
            setFilter(pickingFilter, value);
            setPickingFilter(null);
          }}
          onClose={() => setPickingFilter(null)}
        />
      )}

      {pickingSort && (
        <ActionSheet
          title="Sort Contacts"
          options={CONTACT_SORT_OPTIONS.map(option => ({
            key: option.value,
            label: option.label,
            icon: option.value === sort ? '✓' : undefined,
          }))}
          onSelect={value => {
            setSort(value as ContactSort);
            setPickingSort(false);
          }}
          onClose={() => setPickingSort(false)}
        />
      )}

      {isAdding && (
        <ContactFormSheet onSave={handleCreate} onClose={() => setIsAdding(false)} />
      )}

      {/* Hidden while editing so the two sheets don't stack on top of each
          other; reopens on the updated contact once the edit is done. */}
      {openPerson && !editingPerson && (
        <ContactDetailSheet
          person={openPerson}
          trips={trips}
          onEdit={() => setEditingPersonId(openPerson.id)}
          onDelete={() => handleDelete(openPerson.id)}
          onSelectTrip={handleSelectTrip}
          onClose={closeDetail}
        />
      )}

      {editingPerson && (
        <ContactFormSheet
          person={editingPerson}
          onSave={handleUpdate}
          onClose={() => setEditingPersonId(null)}
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    title: { fontSize: 20, fontWeight: '700', color: colors.textPrimary, letterSpacing: -0.3 },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    addBtn: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.md },
    addBtnText: { fontSize: 13, fontWeight: '600' },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
    },
    searchField: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
    },
    searchInput: {
      flex: 1,
      paddingVertical: 10,
      color: colors.textPrimary,
      fontSize: 14,
    },
    sortBtn: {
      width: 38,
      height: 38,
      borderRadius: radius.md,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filterScroll: { flexGrow: 0, flexShrink: 0 },
    filterRow: {
      gap: spacing.xs,
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
    },
    filterPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 0,
      maxWidth: 220,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
    },
    filterPillActive: {
      backgroundColor: colors.contactsTint,
      borderColor: colors.contacts + '88',
    },
    filterPillText: { color: colors.textSecondary, fontSize: 12, flexShrink: 1 },
    filterPillTextActive: { color: colors.contacts, fontWeight: '600' },
    filterPillChevron: { color: colors.textMuted, fontSize: 10 },
    filterPillClear: { color: colors.contacts, fontSize: 11, fontWeight: '700' },
    clearAllPill: {
      justifyContent: 'center',
      flexShrink: 0,
      borderRadius: radius.full,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
    },
    clearAllText: { color: colors.textMuted, fontSize: 12, textDecorationLine: 'underline' },
    list: { padding: spacing.lg, gap: spacing.sm },
    card: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.md,
    },
    cardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.contactsTint,
      borderWidth: 1,
      borderColor: colors.contacts + '44',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      overflow: 'hidden',
    },
    avatarImage: { width: '100%', height: '100%' },
    avatarEmoji: { fontSize: 22 },
    personDetails: { flex: 1, minWidth: 0 },
    // The name shrinks before the badge does, so a long name truncates rather
    // than pushing the birthday off the row.
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    personName: {
      flexShrink: 1,
      fontSize: 15,
      fontWeight: '600',
      color: colors.textPrimary,
      letterSpacing: -0.2,
    },
    // flexShrink 0 so the chip keeps its full width against a long name — left
    // to shrink, it squeezed the countdown into a wrapped or clipped line.
    birthdayChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      flexShrink: 0,
      backgroundColor: colors.wantTint,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    // Explicit lineHeights on both halves, so the chip is the same height
    // wherever the platform's emoji font differs from the label's.
    birthdayChipEmoji: { fontSize: 10, lineHeight: 14 },
    birthdayChipText: {
      fontSize: 10,
      lineHeight: 14,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    personMeta: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
    livesRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
    livesFlag: { width: 14, height: 14, borderRadius: 7, flexShrink: 0 },
    livesText: { flexShrink: 1, fontSize: 12, color: colors.textMuted },
    nationality: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
    chevron: { color: colors.textMuted },
    sharedPlaces: { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 0.5, borderTopColor: colors.hairline },
    sharedLabel: {
      fontSize: 10, fontWeight: '600', color: colors.textMuted,
      textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6,
    },
    emptyContainer: { paddingTop: 40 },
  });
}
