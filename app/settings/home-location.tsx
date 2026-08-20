import { Redirect } from 'expo-router';

/**
 * Home city/country and the searched home pin used to live on separate
 * screens; they're combined on /settings/home now so the two can never
 * drift apart. Kept as a redirect for any stale link or back-stack entry
 * still pointing here.
 */
export default function HomeLocationRedirect() {
  return <Redirect href="/settings/home" />;
}
