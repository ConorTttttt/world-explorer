import { useState } from 'react';
import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { Ionicons } from '@expo/vector-icons';
import { QuickAddFlow } from '../../components/sheets/QuickAddFlow';
import { TabBar } from '../../components/ui/TabBar';
import { TabBarVisibilityProvider } from '../../hooks/useTabBarVisibility';

/** Outline glyphs, so the bar reads as line art rather than colour emoji. */
type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * `color` and `size` are handed down by the bar, so focus styling and scale
 * stay in one place rather than being re-decided per tab here.
 */
function TabIcon({ name, color, size }: { name: IconName; color: string; size: number }) {
  return <Ionicons name={name} size={size} color={color} />;
}

export default function TabLayout() {
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  return (
    // The quick-add expense sheet is a @gorhom/bottom-sheet, which needs a
    // provider above whatever opens it. The trip detail screen carries its own;
    // it sits outside this navigator.
    <BottomSheetModalProvider>
      {/* Above the navigator, because the bar reads a scroll position that the
          screens inside it write. */}
      <TabBarVisibilityProvider>
        <View style={styles.root}>
          <Tabs
            // A custom bar: the stock one can't float over the screens or slide
            // away on scroll. Height, insets and colours are its own business
            // now, so none of the tabBar* options are set here.
            tabBar={props => <TabBar {...props} onQuickAdd={() => setQuickAddOpen(true)} />}
            screenOptions={{ headerShown: false }}
          >
            <Tabs.Screen
              name="index"
              options={{
                title: 'Map',
                tabBarIcon: props => <TabIcon name="globe-outline" {...props} />,
              }}
            />
            <Tabs.Screen
              name="trips"
              options={{
                title: 'Trips',
                tabBarIcon: props => <TabIcon name="briefcase-outline" {...props} />,
              }}
            />
            {/* Declared third so it takes the middle of the five slots. The
                route behind it is a placeholder: the bar gives this slot the
                quick-add button, which opens a sheet rather than navigating, so
                the tab is never actually visited. */}
            <Tabs.Screen name="add" options={{ title: '' }} />
            <Tabs.Screen
              name="contacts"
              options={{
                title: 'Contacts',
                tabBarIcon: props => <TabIcon name="people-outline" {...props} />,
              }}
            />
            <Tabs.Screen
              name="analytics"
              options={{
                title: 'Analytics',
                tabBarIcon: props => <TabIcon name="stats-chart-outline" {...props} />,
              }}
            />
          </Tabs>

          {quickAddOpen && <QuickAddFlow onClose={() => setQuickAddOpen(false)} />}
        </View>
      </TabBarVisibilityProvider>
    </BottomSheetModalProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
