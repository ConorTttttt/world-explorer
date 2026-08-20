import { useEffect, useRef, useState } from 'react';
import * as LocalAuthentication from 'expo-local-authentication';
import { VaultSettings } from '../shared/types';
import { useVaultSettings } from './useVault';

/**
 * `checking` covers both the settings read and the prompt itself — the vault
 * renders nothing in this state, so a scan can't flash up behind the prompt.
 */
export type VaultGateState = 'checking' | 'unlocked' | 'denied';

/** Whether a previous unlock is still inside its session window. */
export function isAuthSessionValid(settings: VaultSettings, now: number = Date.now()): boolean {
  if (!settings.lastAuthTime) return false;

  const last = Date.parse(settings.lastAuthTime);
  if (Number.isNaN(last)) return false;

  // A timestamp in the future means the clock moved, not that the session is
  // fresh, so it's treated as expired rather than trusted.
  const elapsedMinutes = (now - last) / 60_000;
  return elapsedMinutes >= 0 && elapsedMinutes < settings.authSessionDurationMinutes;
}

/**
 * Reports whether biometrics can actually run. Checked before prompting
 * because `authenticateAsync` on a device with nothing enrolled just fails,
 * which is indistinguishable from a wrong finger.
 */
async function biometricsAvailable(): Promise<boolean> {
  try {
    const [hasHardware, isEnrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return hasHardware && isEnrolled;
  } catch {
    return false;
  }
}

/**
 * The vault's biometric gate. Prompts at most once per mount, and only when
 * the lock is on and the last unlock has aged out; a successful prompt stamps
 * `lastAuthTime` so moving between vault screens doesn't re-prompt.
 *
 * If the lock is on but biometrics have become unavailable — hardware gone,
 * fingerprints removed since the toggle was flipped — this unlocks rather than
 * denying. Being permanently shut out of your own passport scans abroad is a
 * worse failure than a lock that quietly stops applying, and there is no
 * passcode fallback to fall back to.
 */
export function useVaultGate(): VaultGateState {
  const [settings, setSettings, isLoaded] = useVaultSettings();
  const [state, setState] = useState<VaultGateState>('checking');

  // Read through a ref so the effect doesn't depend on `settings` — stamping
  // lastAuthTime below changes it, and re-running would prompt again.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const prompted = useRef(false);

  useEffect(() => {
    if (!isLoaded || prompted.current) return;
    prompted.current = true;

    const current = settingsRef.current;
    if (!current.biometricEnabled || isAuthSessionValid(current)) {
      setState('unlocked');
      return;
    }

    (async () => {
      if (!(await biometricsAvailable())) {
        setState('unlocked');
        return;
      }

      try {
        const result = await LocalAuthentication.authenticateAsync({
          promptMessage: 'Unlock Document Vault',
          cancelLabel: 'Cancel',
          // Keeps the whole flow inside the biometric prompt: the system
          // passcode sheet would otherwise unlock the vault with the same code
          // that already unlocked the phone.
          disableDeviceFallback: true,
        });

        if (!result.success) {
          setState('denied');
          return;
        }

        setState('unlocked');
        setSettings(prev => ({ ...prev, lastAuthTime: new Date().toISOString() }));
      } catch {
        setState('denied');
      }
    })();
  }, [isLoaded, setSettings]);

  return state;
}
