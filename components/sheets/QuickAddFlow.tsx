import { useMemo, useState } from 'react';
import { Alert } from 'react-native';
import { useStorage } from '../../hooks/useStorage';
import { CityMark, Person, Trip } from '../../shared/types';
import { getTripStatus } from '../../shared/utils/tripStatus';
import { ActionSheet } from './ActionSheet';
import type { ActionSheetOption } from './ActionSheet';
import { ContactFormSheet } from './ContactFormSheet';
import { ExpenseSheet } from './ExpenseSheet';
import { TripFormSheet } from './TripFormSheet';
import { TripPickerSheet } from './TripPickerSheet';

interface QuickAddFlowProps {
  /** Called when the flow is finished or backed out of. */
  onClose: () => void;
}

/**
 * Where the flow is up to. An expense carries its trip, since it can't be
 * logged without one and the trip is chosen a step earlier.
 */
type Step =
  | { kind: 'menu' }
  | { kind: 'trip' }
  | { kind: 'contact' }
  | { kind: 'pickTrip' }
  | { kind: 'expense'; trip: Trip };

/**
 * The tab bar's quick-add: one button for the three things worth logging on the
 * spot, wherever you happen to be in the app.
 *
 * The forms are the same sheets the Trips and Contacts tabs open, so a trip
 * added here is identical to one added there — this only saves the trip of
 * navigating to the right tab first.
 *
 * Expenses are the odd one out: they belong to a trip, and quick-add has no
 * trip around it to inherit one from. One active trip is a safe guess and skips
 * the question; anything else asks.
 */
export function QuickAddFlow({ onClose }: QuickAddFlowProps) {
  const [trips, setTrips] = useStorage<Trip[]>('we_trips', []);
  const [people, setPeople] = useStorage<Person[]>('we_people', []);
  const [cities] = useStorage<CityMark[]>('we_cities', []);

  const [step, setStep] = useState<Step>({ kind: 'menu' });

  // Trips today falls inside. Usually one; two overlapping trips are unusual
  // enough that guessing between them would be worse than asking.
  const activeTrips = useMemo(
    () => trips.filter(trip => getTripStatus(trip) === 'active'),
    [trips]
  );

  const startExpense = () => {
    if (trips.length === 0) {
      Alert.alert(
        'No trips yet',
        'Expenses belong to a trip. Create one first, then you can log spend against it.'
      );
      onClose();
      return;
    }

    if (activeTrips.length === 1) {
      setStep({ kind: 'expense', trip: activeTrips[0] });
      return;
    }

    setStep({ kind: 'pickTrip' });
  };

  const options: ActionSheetOption[] = [
    { key: 'trip', label: 'New Trip', icon: '🧳', hint: 'Plan where you\'re going' },
    { key: 'contact', label: 'New Contact', icon: '👤', hint: 'Someone you met on the road' },
    {
      key: 'expense',
      label: 'New Expense',
      icon: '💰',
      hint:
        trips.length === 0
          ? 'Add a trip first'
          : activeTrips.length === 1
            ? `To ${activeTrips[0].name}`
            : 'Choose which trip',
    },
  ];

  const handleSelect = (key: string) => {
    if (key === 'trip') setStep({ kind: 'trip' });
    else if (key === 'contact') setStep({ kind: 'contact' });
    else if (key === 'expense') startExpense();
  };

  if (step.kind === 'trip') {
    return (
      <TripFormSheet
        people={people}
        cities={cities}
        onSave={trip => {
          setTrips(prev => [...prev, trip]);
          onClose();
        }}
        onClose={onClose}
      />
    );
  }

  if (step.kind === 'contact') {
    return (
      <ContactFormSheet
        onSave={person => {
          setPeople(prev => [...prev, person]);
          onClose();
        }}
        onClose={onClose}
      />
    );
  }

  if (step.kind === 'pickTrip') {
    return (
      <TripPickerSheet
        title="Expense on which trip?"
        trips={trips}
        onSelect={trip => setStep({ kind: 'expense', trip })}
        onClose={onClose}
      />
    );
  }

  if (step.kind === 'expense') {
    // Saves itself against the trip's own expense key; every screen reading
    // that key picks it up through useStorage's shared cache.
    return <ExpenseSheet expense={null} trip={step.trip} people={people} onClose={onClose} />;
  }

  return <ActionSheet title="Quick Add" options={options} onSelect={handleSelect} onClose={onClose} />;
}
