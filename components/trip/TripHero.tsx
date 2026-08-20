import { useCallback, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, Image, Platform, TouchableOpacity } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { Trip } from '../../shared/types';
import { groupPlacesByDay } from '../../shared/utils/tripTimeline';
import { buildRouteLegs } from '../../shared/utils/tripPath';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

export const HERO_HEIGHT = 240;

/**
 * The scrim over the bottom half of the picture: darkColors.bg (#0B0F19) faded
 * up to near-opaque. It gives the imagery a soft bottom edge instead of a hard
 * crop, and in the dark theme it lands on the page background exactly, so the
 * photo dissolves into the screen rather than ending on a line.
 */
const HERO_SCRIM = ['transparent', 'rgba(11,15,25,0.95)'] as const;

/**
 * Glass fill for the buttons floating on the picture, a touch more transparent
 * than colors.glassDark so the imagery still shows through. Fixed dark in both
 * themes — it sits on satellite imagery or a photo either way, which is also
 * why the glyphs on it come from darkColors.
 */
const HERO_GLASS = 'rgba(13,21,32,0.85)';

/** Degrees of padding around a lone stop, since one point has no extent to fit. */
const SINGLE_STOP_SPAN = 2;

/**
 * Whether a Google Maps basemap can actually be drawn here.
 *
 * react-native-maps has no non-Google provider on Android, so the Maps SDK
 * needs `android.config.googleMaps.apiKey` from app.json — Expo's config plugin
 * strips the manifest's API_KEY entry outright when that field is missing.
 * Expo Go is the exception: it lends the map its own key, which is why an
 * unkeyed project looks fine in development and only fails once it is built.
 *
 * Mounting the map without a key takes the whole screen down rather than
 * degrading, and a native failure is below anything an error boundary can
 * catch, so the check has to happen before MapView is ever rendered.
 */
const canRenderMap =
  Platform.OS !== 'android' ||
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
  !!Constants.expoConfig?.android?.config?.googleMaps?.apiKey;

interface HeroCoordinate {
  latitude: number;
  longitude: number;
  label: string;
  transportMode?: string;
}

/** Stroke width of the route. Heavy enough to hold its own over the basemap at
 * hero size, where a hairline just reads as noise. */
const ROUTE_WIDTH = 4;

/** Dash pattern for legs that fly or sail. */
const ROUTE_DASH = [10, 8];

/**
 * A pale, label-light basemap, built from the theme's map tints.
 *
 * Points of interest, transit and road labels are all turned off: at the zoom a
 * whole trip is framed at they collapse into unreadable clutter, and the only
 * thing the hero is trying to say is where the route went.
 */
function buildMapStyle(colors: ColorTokens) {
  return [
    { elementType: 'geometry', stylers: [{ color: colors.mapLand }] },
    { elementType: 'labels.text.fill', stylers: [{ color: colors.mapLabel }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: colors.mapLabelStroke }] },
    { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
    { featureType: 'poi', stylers: [{ visibility: 'off' }] },
    { featureType: 'transit', stylers: [{ visibility: 'off' }] },
    { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: colors.mapLand }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: colors.mapRoad }] },
    { featureType: 'road', elementType: 'labels', stylers: [{ visibility: 'off' }] },
    {
      featureType: 'administrative',
      elementType: 'geometry.stroke',
      stylers: [{ color: colors.mapBorder }],
    },
    // Country names stay: they're the one label that helps read a route.
    {
      featureType: 'administrative.locality',
      elementType: 'labels',
      stylers: [{ visibility: 'off' }],
    },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: colors.mapWater }] },
    { featureType: 'water', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  ];
}

interface TripHeroProps {
  trip: Trip;
  onBack: () => void;
  onOpenCoverMenu: () => void;
  onOpenImport: () => void;
  onOpenDocuments: () => void;
  onOpenOptions: () => void;
}

function formatDateRange(start: string, end: string): string {
  if (!start && !end) return 'No dates set';
  const fmt = (d: string) =>
    new Date(d + 'T00:00:00').toLocaleDateString(undefined, {
      month: 'short', day: 'numeric', year: 'numeric',
    });
  if (start && end) return `${fmt(start)} — ${fmt(end)}`;
  return fmt(start || end);
}

/** The route as a pale vector map, framed to the trip's stops. */
function RouteMap({ coordinates, colors, styles }: {
  coordinates: HeroCoordinate[];
  colors: ColorTokens;
  styles: ReturnType<typeof createStyles>;
}) {
  const mapRef = useRef<MapView>(null);

  const mapStyle = useMemo(() => buildMapStyle(colors), [colors]);
  const legs = useMemo(() => buildRouteLegs(coordinates), [coordinates]);

  const fit = useCallback(() => {
    // fitToCoordinates on a single point zooms to street level, which on
    // satellite is an unreadable patch of roof — initialRegion frames that case
    // instead, so only a real extent goes through the fit.
    if (coordinates.length < 2) return;
    mapRef.current?.fitToCoordinates(coordinates, {
      edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
      animated: false,
    });
  }, [coordinates]);

  // Editing a stop's coordinates changes the frame without remounting the map.
  useEffect(fit, [fit]);

  const initialRegion = useMemo(() => {
    const first = coordinates[0];
    return {
      latitude: first.latitude,
      longitude: first.longitude,
      latitudeDelta: SINGLE_STOP_SPAN,
      longitudeDelta: SINGLE_STOP_SPAN,
    };
  }, [coordinates]);

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      mapType="standard"
      customMapStyle={mapStyle}
      initialRegion={initialRegion}
      onMapReady={fit}
      scrollEnabled={false}
      zoomEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      // The hero is decoration wrapped around its own controls; letting a
      // screen reader walk a non-interactive map's pins adds nothing.
      importantForAccessibility="no-hide-descendants"
    >
      {/* Legs before stops, so a pin is never buried under the line arriving
          at the next one. */}
      {legs.map(leg => (
        <Polyline
          key={leg.key}
          coordinates={leg.points}
          strokeColor={leg.color}
          strokeWidth={ROUTE_WIDTH}
          lineCap="round"
          lineJoin="round"
          lineDashPattern={leg.dashed ? ROUTE_DASH : undefined}
        />
      ))}

      {coordinates.map((coordinate, i) => (
        <Marker
          key={`${coordinate.latitude},${coordinate.longitude},${i}`}
          coordinate={coordinate}
          title={coordinate.label}
          // Centres the dot on the coordinate — the default anchors a pin by
          // its point, which would sit the circle above the place.
          anchor={{ x: 0.5, y: 0.5 }}
          // The dots never change after layout, and leaving this on makes
          // Android re-rasterise every marker on each frame of the fit.
          tracksViewChanges={false}
        >
          <View style={styles.stopDot}>
            <Text style={styles.stopDotText}>{i + 1}</Text>
          </View>
        </Marker>
      ))}
    </MapView>
  );
}

/**
 * The top 240px of the trip screen: the route on satellite or a chosen cover
 * photo, with the trip's headline details floating over the bottom of it.
 */
export function TripHero({
  trip, onBack, onOpenCoverMenu, onOpenImport, onOpenDocuments, onOpenOptions,
}: TripHeroProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  // groupPlacesByDay is the app's travel order — dated stops in calendar order,
  // undated ones trailing — so the polyline runs the way the timeline reads.
  const coordinates = useMemo<HeroCoordinate[]>(
    () =>
      groupPlacesByDay(trip.places)
        .flatMap(day => day.places)
        .filter(place => Number.isFinite(place.lat) && Number.isFinite(place.lng))
        .map(place => ({
          latitude: place.lat,
          longitude: place.lng,
          label: place.label,
          // Colours and dashes the leg arriving at this stop.
          transportMode: place.transportMode,
        })),
    [trip.places]
  );

  // A photo hero with no photo has nothing to show, so it falls back to the map
  // rather than rendering an empty frame.
  const showPhoto = trip.heroMode === 'photo' && !!trip.coverPhotoUri;
  const hasRoute = coordinates.length > 0 && canRenderMap;

  return (
    // Two stacked blocks rather than one wrapper: the collapsing header above
    // lays them out, and the picture is what slides away from under the card.
    <>
      <View style={styles.picture}>
        {showPhoto ? (
          <Image
            source={{ uri: trip.coverPhotoUri as string }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            accessibilityLabel={`Cover photo for ${trip.name}`}
          />
        ) : hasRoute ? (
          <RouteMap coordinates={coordinates} colors={colors} styles={styles} />
        ) : (
          <LinearGradient
            colors={[colors.bg, colors.sidebar]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        )}

        <LinearGradient
          colors={HERO_SCRIM}
          style={styles.scrim}
          pointerEvents="none"
        />

        <View style={[styles.topRow, { top: insets.top + spacing.sm }]}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
          >
            <Text style={styles.backIcon}>‹</Text>
          </TouchableOpacity>

          <View style={styles.topActions}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={onOpenCoverMenu}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Change the cover"
              hitSlop={8}
            >
              <Text style={styles.iconBtnText}>📷</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={onOpenImport}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Add a booking by scanning or pasting it"
              hitSlop={8}
            >
              <Text style={styles.iconBtnText}>📄</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={onOpenDocuments}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="This trip's documents"
              hitSlop={8}
            >
              <Text style={styles.iconBtnText}>🗂️</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={onOpenOptions}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="More options"
              hitSlop={8}
            >
              <Text style={styles.optionsIcon}>⋮</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.title} numberOfLines={2}>{trip.name}</Text>
        <Text style={styles.dates}>{formatDateRange(trip.startDate, trip.endDate)}</Text>
      </View>
    </>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // Fixed height, and the only thing that clips: the map, the photo and the
    // scrim all fill it absolutely, while the card below sits in normal flow.
    picture: { height: HERO_HEIGHT, overflow: 'hidden' },

    /**
     * A stop, as a numbered disc on the route rather than a dropped pin. The
     * ring is the map's own land colour, not white, so the dot reads as sitting
     * in the map instead of on top of it — and it keeps its edge in either
     * theme without a second style.
     */
    stopDot: {
      minWidth: 22,
      height: 22,
      paddingHorizontal: 5,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.route,
      borderWidth: 2,
      borderColor: colors.mapLand,
      elevation: 3,
    },
    stopDotText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      lineHeight: 14,
      color: darkColors.textPrimary,
    },
    scrim: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: HERO_HEIGHT / 2,
    },

    topRow: {
      position: 'absolute',
      left: spacing.lg,
      right: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    topActions: { flexDirection: 'row', gap: spacing.sm },
    iconBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: HERO_GLASS,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconBtnText: { fontSize: 15 },
    // Both glyphs are optically off-centre in their line box at this size.
    backIcon: {
      color: darkColors.textPrimary,
      fontSize: 24,
      lineHeight: 26,
      marginTop: -3,
    },
    optionsIcon: {
      color: darkColors.textPrimary,
      fontSize: 20,
      lineHeight: 22,
      marginTop: -2,
    },

    // Sits on the page background rather than on the imagery, so unlike the
    // buttons above it this one is fully themed — a fixed dark card would be a
    // hole in the light theme.
    card: {
      marginHorizontal: spacing.lg,
      marginTop: 10,
      marginBottom: 10,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    title: { fontFamily: fonts.headingMedium, fontSize: 16, color: colors.textPrimary },
    dates: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 1,
    },
  });
}
