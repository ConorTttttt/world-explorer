import { TransportMode } from '../types';

export const TRANSPORT_MODES: { value: TransportMode; label: string; icon: string }[] = [
  { value: '', label: 'Not set', icon: '·' },
  { value: 'plane', label: 'Plane', icon: '✈️' },
  { value: 'train', label: 'Train', icon: '🚆' },
  { value: 'bus', label: 'Bus', icon: '🚌' },
  { value: 'car', label: 'Car', icon: '🚗' },
  { value: 'boat', label: 'Boat / Ferry', icon: '⛴️' },
  { value: 'bike', label: 'Bike', icon: '🚲' },
  { value: 'walk', label: 'Walk', icon: '🚶' },
  { value: 'other', label: 'Other', icon: '🧭' },
];

export function getTransportMeta(mode: TransportMode | undefined) {
  return TRANSPORT_MODES.find(t => t.value === (mode || '')) || TRANSPORT_MODES[0];
}
