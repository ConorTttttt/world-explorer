import { useCallback, useMemo, useRef, useState } from 'react';
import { Animated, LayoutChangeEvent } from 'react-native';

/**
 * Drives a header that slides away as the content under it scrolls.
 *
 * The header floats over the content rather than sitting above it in flow, and
 * the content is padded by the header's own height to compensate. That's what
 * keeps the movement honest: a header shrinking in flow would move the content
 * up by its own collapse *and* by the scroll, so everything would travel at
 * twice the speed of your finger.
 *
 * Only `translateY` is animated, so the whole thing runs on the native driver
 * and never has to wait on JS — an animated height could not.
 */
export interface CollapsingHeader {
  /** Pass to the scrollable, along with `scrollEventThrottle`. */
  onScroll: (...args: unknown[]) => void;
  /** Measures the header. Pass as the header's `onLayout`. */
  onHeaderLayout: (event: LayoutChangeEvent) => void;
  /** How far to inset the content so it starts below the header at rest. */
  headerHeight: number;
  translateY: Animated.AnimatedInterpolation<number>;
  /** Snaps the header back open. Call when the content underneath is replaced. */
  reset: () => void;
}

export function useCollapsingHeader(
  /** How far the header travels before it stops — usually the collapsing part's height. */
  collapseDistance: number,
  /**
   * Stand-in height for the first frame, before the real one is measured.
   * Without it the content starts under the header and jumps down once the
   * layout pass lands.
   */
  estimatedHeight: number
): CollapsingHeader {
  const scrollY = useRef(new Animated.Value(0)).current;
  const [headerHeight, setHeaderHeight] = useState(estimatedHeight);

  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: true,
      }),
    [scrollY]
  );

  const onHeaderLayout = useCallback((event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    // Guarded: re-measuring to the same value on every re-render would loop.
    setHeaderHeight(prev => (Math.abs(prev - height) > 0.5 ? height : prev));
  }, []);

  const translateY = useMemo(() => {
    const distance = Math.max(1, collapseDistance);
    return scrollY.interpolate({
      inputRange: [0, distance],
      // Clamped at both ends: past the distance the header stays put, and an
      // overscroll bounce at the top must not push it down off the screen.
      outputRange: [0, -distance],
      extrapolate: 'clamp',
    });
  }, [scrollY, collapseDistance]);

  const reset = useCallback(() => scrollY.setValue(0), [scrollY]);

  return { onScroll, onHeaderLayout, headerHeight, translateY, reset };
}
