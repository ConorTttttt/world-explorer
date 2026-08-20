import { Redirect } from 'expo-router';

/**
 * Placeholder behind the tab bar's quick-add button.
 *
 * The button is a raised action, not a destination — it opens the quick-add
 * sheet and never navigates. But a tab needs a route to occupy a slot, so this
 * exists purely to give the middle slot something to be. Anything that reaches
 * it anyway (a deep link to /add) is sent to the map rather than left on a
 * blank screen.
 */
export default function AddPlaceholderScreen() {
  return <Redirect href="/" />;
}
