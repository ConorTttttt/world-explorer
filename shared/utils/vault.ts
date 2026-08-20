import {
  DocumentType, EmergencyCard, ExpiryThreshold, VaultDocument, VaultFile, VaultSettings,
} from '../types';
import { formatDisplayDate } from './calendar';
import { daysUntil } from './dates';
import { todayString } from './tripStatus';

export type ExpiryStatus = 'ok' | 'warning' | 'critical' | 'expired';

/**
 * How much notice each kind of document gives out of the box. A passport takes
 * months to replace and a booking is worth knowing about the week before, so
 * these differ by an order of magnitude rather than around one number.
 *
 * The user's own settings sit on top of these; these stay put as what "Reset to
 * default" resets to.
 */
export const DEFAULT_THRESHOLDS: Record<DocumentType, ExpiryThreshold> = {
  passport: { warningDays: 180, criticalDays: 90 },
  visa: { warningDays: 60, criticalDays: 30 },
  insurance: { warningDays: 30, criticalDays: 14 },
  driving_licence: { warningDays: 90, criticalDays: 30 },
  id_card: { warningDays: 90, criticalDays: 30 },
  booking: { warningDays: 7, criticalDays: 1 },
  other: { warningDays: 90, criticalDays: 30 },
};

/**
 * A fresh, independently mutable copy of the built-ins — what both the initial
 * settings and "Reset All" start from. Handing out DEFAULT_THRESHOLDS itself
 * would let one edit rewrite the thing every reset is measured against.
 */
export function defaultThresholds(): Record<string, ExpiryThreshold> {
  const copy: Record<string, ExpiryThreshold> = {};
  (Object.keys(DEFAULT_THRESHOLDS) as DocumentType[]).forEach(type => {
    copy[type] = { ...DEFAULT_THRESHOLDS[type] };
  });
  return copy;
}

/** Display order and labels for every document type, for pickers and settings. */
export const DOCUMENT_TYPES: { type: DocumentType; label: string; emoji: string }[] = [
  { type: 'passport', label: 'Passport', emoji: '🛂' },
  { type: 'visa', label: 'Visa', emoji: '🔏' },
  { type: 'insurance', label: 'Insurance', emoji: '🏥' },
  { type: 'driving_licence', label: 'Driving Licence', emoji: '🚗' },
  { type: 'id_card', label: 'ID Card', emoji: '🪪' },
  { type: 'booking', label: 'Booking', emoji: '✈️' },
  { type: 'other', label: 'Other', emoji: '📄' },
];

export interface ExpiryInfo {
  status: ExpiryStatus;
  /** Whole days until expiry; negative once it has passed. */
  days: number;
  /** Ready to render, e.g. "⚠️ Expires 5 Aug 2026". */
  label: string;
}

/**
 * Which thresholds actually apply to a document: its own override first, then
 * the user's global setting for its type, then the built-in default. Each step
 * is a fallback rather than an assumption — settings stored before this feature
 * existed have no thresholds at all, and documents stored before it have no
 * type.
 */
export function resolveThreshold(
  document: VaultDocument,
  settings: VaultSettings
): ExpiryThreshold {
  return (
    document.customExpiryThreshold ??
    settings.expiryThresholds?.[document.documentType] ??
    DEFAULT_THRESHOLDS[document.documentType] ??
    DEFAULT_THRESHOLDS.other
  );
}

/**
 * Describes a document's expiry against the thresholds that apply to it, or
 * null when there isn't one — or when the stored string isn't a real date,
 * since a half-parsed expiry is worse than no warning at all.
 */
export function expiryInfo(
  expiryDate: string | null,
  threshold: ExpiryThreshold,
  today: string = todayString()
): ExpiryInfo | null {
  if (!expiryDate) return null;

  const days = daysUntil(expiryDate, today);
  if (days === null) return null;

  const status: ExpiryStatus =
    days < 0
      ? 'expired'
      : days <= threshold.criticalDays
        ? 'critical'
        : days <= threshold.warningDays
          ? 'warning'
          : 'ok';

  // Past tense for a date that's gone: "Expires 5 Aug 2020" reads as a mistake.
  const prefix = status === 'expired' || status === 'critical' ? '🔴 ' : status === 'warning' ? '⚠️ ' : '';
  const verb = status === 'expired' ? 'Expired' : 'Expires';

  return { status, days, label: `${prefix}${verb} ${formatDisplayDate(expiryDate)}` };
}

/**
 * The colour token an expiry should use. Returns the key rather than the value
 * so the theme stays resolved at the call site, where `colors` already is.
 */
export function expiryColorKey(status: ExpiryStatus): 'danger' | 'want' | 'textMuted' {
  if (status === 'expired' || status === 'critical') return 'danger';
  if (status === 'warning') return 'want';
  return 'textMuted';
}

/** True while the pair is the wrong way round — amber must lead red. */
export function isThresholdValid(threshold: ExpiryThreshold): boolean {
  return threshold.warningDays > threshold.criticalDays;
}

/**
 * Display order: the manual sortOrder first, oldest-added breaking ties. New
 * documents can share a sortOrder before anything has been dragged, and
 * createdAt keeps that case stable instead of letting rows swap on re-render.
 */
export function sortDocuments(documents: VaultDocument[]): VaultDocument[] {
  return [...documents].sort((a, b) =>
    a.sortOrder !== b.sortOrder
      ? a.sortOrder - b.sortOrder
      : a.createdAt.localeCompare(b.createdAt)
  );
}

/** "Jane Doe (Mother) — +44 7700 900123", from whichever parts are filled in. */
function contactLine(name: string, relation: string, phone: string): string | null {
  const trimmedName = name.trim();
  const trimmedRelation = relation.trim();
  const trimmedPhone = phone.trim();
  if (!trimmedName && !trimmedPhone) return null;

  const who = trimmedRelation ? `${trimmedName} (${trimmedRelation})` : trimmedName;
  if (!who) return trimmedPhone;
  return trimmedPhone ? `${who} — ${trimmedPhone}` : who;
}

/**
 * The card as plain text, for the clipboard. Empty fields are left out rather
 * than written as blanks: someone pasting this into a message to a doctor or a
 * relative should see only what's actually known, with no gaps to misread as
 * "none".
 */
export function emergencyCardText(card: EmergencyCard): string {
  const lines = ['EMERGENCY CARD'];

  const push = (label: string, value: string | null | undefined) => {
    const trimmed = (value ?? '').trim();
    if (trimmed) lines.push(`${label}: ${trimmed}`);
  };

  push('Blood Type', card.bloodType);
  push('Allergies', card.allergies);
  push('Medications', card.medications);
  push('Medical Notes', card.medicalNotes);
  push(
    'Emergency Contact',
    contactLine(card.emergencyContactName, card.emergencyContactRelation, card.emergencyContactPhone)
  );
  push(
    'Secondary Contact',
    // Written before the secondary relationship field existed, a stored card
    // has no value here at all.
    contactLine(card.secondaryContactName, card.secondaryContactRelation ?? '', card.secondaryContactPhone)
  );

  return lines.join('\n');
}

/** True while nothing at all has been filled in — the header line is all there'd be to copy. */
export function isEmergencyCardEmpty(card: EmergencyCard): boolean {
  return Object.values(card).every(value => (value ?? '').trim() === '');
}

/**
 * "📎 2 files", or null when there's nothing attached.
 *
 * "files" rather than "images" since a booking can be filed as the PDF the
 * airline sent — see VaultFile.mimeType.
 */
export function fileCountLabel(document: VaultDocument): string | null {
  const count = document.files.length;
  if (count === 0) return null;
  return `📎 ${count} file${count === 1 ? '' : 's'}`;
}

/**
 * True for attachments that can go straight into an `<Image>`. A PDF given to
 * one renders as blank space with no error raised, so every thumbnail has to
 * ask first.
 */
export function isImageFile(file: VaultFile): boolean {
  return file.mimeType !== 'application/pdf';
}

/**
 * A trip's own documents, newest shelf order first, archived ones left out.
 *
 * Documents stored before `tripId` existed come back without it, and a booking
 * filed by hand may never have one — both are "not this trip" rather than a
 * case to guess at, so the comparison is deliberately strict about the id
 * matching and lenient about it being absent.
 */
export function documentsForTrip(
  documents: VaultDocument[],
  tripId: string
): VaultDocument[] {
  return sortDocuments(
    documents.filter(document => !document.isArchived && document.tripId === tripId)
  );
}
