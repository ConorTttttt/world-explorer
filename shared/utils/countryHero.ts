import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageSourcePropType } from 'react-native';

export type CountryHeroImage = ImageSourcePropType | string;

const HERO_CACHE_PREFIX = 'we_country_hero_';

/**
 * Static requires are intentional: Metro cannot resolve a country code into an
 * asset path at runtime. Add a country here when a curated WebP is bundled in
 * assets/images/countries/; countries without one use the cached remote image.
 */
const LOCAL_COUNTRY_IMAGES: Partial<Record<string, ImageSourcePropType>> = {
  PT: require('../../assets/images/countries/PT.webp')
};

function remoteHeroUrl(countryCode: string): string {
  const code = encodeURIComponent(countryCode.trim().toLowerCase());
  return `https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1400&q=82&country=${code}`;
}

/** Returns a bundled hero immediately when one has been supplied for a country. */
export function getCountryHeroImage(countryCode: string): CountryHeroImage | null {
  return LOCAL_COUNTRY_IMAGES[countryCode.trim().toUpperCase()] ?? null;
}

/**
 * Resolves the remote fallback once per country and retains its URI locally.
 * A failed read leaves the caller with its themed gradient, keeping the sheet
 * useful offline rather than showing a broken image placeholder.
 */
export async function resolveCountryHeroImage(countryCode: string): Promise<CountryHeroImage | null> {
  const local = getCountryHeroImage(countryCode);
  if (local) return local;

  const code = countryCode.trim().toUpperCase();
  if (!code) return null;
  const key = `${HERO_CACHE_PREFIX}${code}`;

  try {
    const cached = await AsyncStorage.getItem(key);
    if (cached) return cached;

    const remote = remoteHeroUrl(code);
    // Only keep a URL after the image host has responded. Without this check an
    // offline first open would cache a dead URL and never reach the gradient.
    const response = await fetch(remote, { method: 'HEAD' });
    if (!response.ok) return null;
    await AsyncStorage.setItem(key, remote);
    return remote;
  } catch {
    return null;
  }
}
