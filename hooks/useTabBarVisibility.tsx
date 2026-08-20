import { ReactNode, createContext, useContext, useMemo } from 'react';
import {
  SharedValue, useAnimatedScrollHandler, useSharedValue, withTiming,
} from 'react-native-reanimated';

/**
 * How far the finger has to travel in one direction before the bar reacts.
 * Hiding asks for more than showing: losing the bar by accident is far more
 * annoying than having it come back a few pixels early.
 */
const HIDE_AFTER = 14;
const SHOW_AFTER = 8;

/** Within this much of the top the bar is always out, whichever way you moved. */
const TOP_ZONE = 16;

export const TAB_BAR_TIMING = { duration: 180 };

interface TabBarVisibility {
  /** 1 = fully out, 0 = fully tucked away. Driven from the UI thread. */
  shown: SharedValue<number>;
}

const TabBarVisibilityContext = createContext<TabBarVisibility | null>(null);

/**
 * Holds the tab bar's visibility for the whole navigator.
 *
 * It lives above both the bar and the screens because neither owns it alone:
 * the scroll position belongs to whichever screen is on top, and the bar has no
 * way to subscribe to it. A shared value rather than React state — this is
 * written on every scroll frame, and a state update per frame would re-render
 * the navigator for the length of every flick.
 */
export function TabBarVisibilityProvider({ children }: { children: ReactNode }) {
  const shown = useSharedValue(1);
  const value = useMemo(() => ({ shown }), [shown]);

  return (
    <TabBarVisibilityContext.Provider value={value}>
      {children}
    </TabBarVisibilityContext.Provider>
  );
}

export function useTabBarVisibility(): TabBarVisibility {
  const value = useContext(TabBarVisibilityContext);
  if (!value) {
    throw new Error('useTabBarVisibility must be used inside a TabBarVisibilityProvider');
  }
  return value;
}

/**
 * Hides the tab bar while the list is scrolled down and brings it back on the
 * way up. Spread onto a Reanimated scroller — the handler is a worklet, so a
 * plain ScrollView or FlatList will not run it:
 *
 *   const tabBarScroll = useHideTabBarOnScroll();
 *   <Animated.ScrollView {...tabBarScroll} />
 */
export function useHideTabBarOnScroll() {
  const { shown } = useTabBarVisibility();
  const lastOffset = useSharedValue(0);
  /** Distance covered since the scroll last changed direction. */
  const travel = useSharedValue(0);

  const onScroll = useAnimatedScrollHandler({
    onScroll: event => {
      const y = event.contentOffset.y;
      const delta = y - lastOffset.value;
      lastOffset.value = y;

      // Near the top the bar always shows. This also absorbs iOS rubber-banding,
      // where settling back from a negative offset reads as a downward scroll.
      if (y <= TOP_ZONE) {
        travel.value = 0;
        shown.value = withTiming(1, TAB_BAR_TIMING);
        return;
      }

      // Travel accumulates while the direction holds and resets when it flips,
      // so the bar answers a deliberate drag rather than one jittery frame.
      const sameDirection = (delta > 0) === (travel.value > 0);
      travel.value = sameDirection ? travel.value + delta : delta;

      if (travel.value > HIDE_AFTER) {
        shown.value = withTiming(0, TAB_BAR_TIMING);
      } else if (travel.value < -SHOW_AFTER) {
        shown.value = withTiming(1, TAB_BAR_TIMING);
      }
    },
  });

  return { onScroll, scrollEventThrottle: 16 };
}
