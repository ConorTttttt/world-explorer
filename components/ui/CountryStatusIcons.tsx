import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';

interface CountryStatusIconProps {
  active: boolean;
  color: string;
  size?: number;
}

export function BeenHereIcon({ active, color, size = 26 }: CountryStatusIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" fill="none" opacity={active ? 1 : 0.48}>
      {active && (
        <Defs>
          <RadialGradient id="beenHereGlow" cx="14" cy="14" rx="13" ry="13" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={color} stopOpacity="0.34" />
            <Stop offset="1" stopColor={color} stopOpacity="0" />
          </RadialGradient>
        </Defs>
      )}
      {active && <Circle cx="14" cy="14" r="13" fill="url(#beenHereGlow)" />}
      <Circle cx="14" cy="14" r="9.5" stroke={color} strokeWidth="1.8" />
      <Circle cx="14" cy="14" r="6.1" stroke={color} strokeWidth="1" strokeDasharray="2 1.6" />
      <Path d="m10.1 14.2 2.5 2.5 5.4-5.5" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function WantToGoIcon({ active, color, size = 26 }: CountryStatusIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" fill="none" opacity={active ? 1 : 0.48}>
      {active && <Path d="M8 4.5h12v18l-6-3.7-6 3.7v-18Z" fill={color} opacity={0.18} />}
      <Path d="M8 4.5h12v18l-6-3.7-6 3.7v-18Z" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
      <Path d="m14 8.2 1.1 2.5 2.7.2-2 1.8.6 2.7-2.4-1.4-2.4 1.4.6-2.7-2-1.8 2.7-.2L14 8.2Z" fill={active ? color : 'none'} stroke={color} strokeWidth="1.25" strokeLinejoin="round" />
    </Svg>
  );
}

export function NotVisitedIcon({ active, color, size = 26 }: CountryStatusIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" fill="none" opacity={active ? 0.9 : 0.48}>
      {active && <Circle cx="14" cy="14" r="12" fill={color} opacity={0.1} />}
      <Circle cx="14" cy="14" r="9.5" stroke={color} strokeWidth="1.7" strokeDasharray="3 2.5" />
      <Circle cx="14" cy="14" r="3.3" stroke={color} strokeWidth="1.5" />
      <Path d="M14 2.5v3M14 22.5v3M2.5 14h3M22.5 14h3" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  );
}
