import { ComponentProps, useEffect, useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Tabs } from 'expo-router';
import { QuickAddButton } from './QuickAddButton';
import { useTabBarVisibility, TAB_BAR_TIMING } from '../../hooks/useTabBarVisibility';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts } from '../../theme';

/** The bar's own height, before the bottom safe-area inset is added on. */
export const TAB_BAR_HEIGHT = 49;

/**
 * Sheer enough that whatever scrolls under the bar stays half-readable, solid
 * enough that the glyphs on it don't have to compete with it. Dark mode only —
 * `colors.sidebar` in light mode is already a translucent glass fill, and
 * stacking this on top of it left the bar washed out against light content.
 */
const BAR_OPACITY = 0.9;

const ICON_SIZE = 23;

/** The middle slot is an action, not a place — see the comment on its render. */
const QUICK_ADD_ROUTE = 'add';

/**
 * The navigator hands its `tabBar` a fixed set of props. Taken from the Tabs
 * component rather than imported from @react-navigation/bottom-tabs, which
 * expo-router keeps nested in its own node_modules and is therefore not
 * resolvable from here.
 */
type NavigatorTabBarProps = Parameters<
  NonNullable<ComponentProps<typeof Tabs>['tabBar']>
>[0];

interface TabBarProps extends NavigatorTabBarProps {
  onQuickAdd: () => void;
}

/** How much of the screen the bar covers, inset included. */
export function useTabBarSpace(): number {
  const insets = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + insets.bottom;
}

/**
 * Fills the height the bar floats over. The bar is out of the layout flow so
 * that content can pass beneath it, which leaves the last row of a list sitting
 * under the bar unless something takes up the space.
 */
export function TabBarSpacer() {
  const height = useTabBarSpace();
  return <View style={{ height }} />;
}

/**
 * The app's bottom bar: the stock one, minus its place in the layout.
 *
 * It floats over the screen instead of sitting below it, so a list scrolls
 * under it rather than stopping short — which is what lets it slide away on a
 * downward scroll and give the whole screen over to the content.
 */
export function TabBar({
  state, descriptors, navigation, insets, onQuickAdd,
}: TabBarProps) {
  const { colors, mode } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { shown } = useTabBarVisibility();
  const barOpacity = mode === 'dark' ? BAR_OPACITY : 1;

  const height = TAB_BAR_HEIGHT + insets.bottom;

  // Each tab keeps its own scroll position, so switching to one says nothing
  // about where the last one was left. The bar starts every tab visible.
  useEffect(() => {
    shown.value = withTiming(1, TAB_BAR_TIMING);
  }, [state.index, shown]);

  const barStyle = useAnimatedStyle(() => ({
    opacity: shown.value * barOpacity,
    // Far enough to clear the screen, so a hidden bar can't take a touch that
    // was meant for the content underneath it.
    transform: [{ translateY: (1 - shown.value) * height }],
  }));

  return (
    <Animated.View style={[styles.bar, { height, paddingBottom: insets.bottom }, barStyle]}>
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const focused = state.index === index;

        // Never navigates: the route behind this slot is a placeholder, and the
        // button opens the quick-add sheet instead.
        if (route.name === QUICK_ADD_ROUTE) {
          return <QuickAddButton key={route.key} onPress={onQuickAdd} />;
        }

        const color = focused ? colors.contacts : colors.textMuted;

        const handlePress = () => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        };

        return (
          <TouchableOpacity
            key={route.key}
            style={styles.tab}
            onPress={handlePress}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? options.title ?? route.name}
          >
            {/* The glyph itself stays declared alongside the screen, in the
                layout — only its size and tint are decided here. */}
            {options.tabBarIcon?.({ focused, color, size: ICON_SIZE })}
            <Text style={[styles.label, { color }]}>{options.title ?? route.name}</Text>
          </TouchableOpacity>
        );
      })}
    </Animated.View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    bar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      backgroundColor: colors.sidebar,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    tab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    // No opacity dimming on the inactive glyphs — the tint already carries
    // that, and in dark mode the bar's own 90% is stacked on top of everything
    // here.
    label: {
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
    },
  });
}
