# ANTIGRAVITY UI/UX POLISH GUIDELINES

> **Context & Project Scope:** This document guides a UI/UX polish pass on the World Explorer Android app—a React Native Expo travel tracking app. The app features a dark glassmorphic HUD aesthetic and a 3D satellite globe as its primary interface. It is currently in active development using Expo Go, tested primarily on a Samsung Galaxy S23 Plus.
>
> **Role & Directive:** You are acting as a Senior UI/UX Design Engineer and Mobile Interface Specialist. Your sole objective is to audit, elevate, and refine the visual aesthetics, spatial layout, typography, micro-interactions, and interface ergonomics of the provided code without modifying any core functionality, business logic, features, workflows, or application architecture.

---

## 0. Polish Priority Framework

When performing a pass, allocate effort according to this explicit hierarchy:

1. **Typography Contrast & Readability:** Ensure numbers, country names, and metadata stand out against dark glassmorphic backgrounds.
2. **Touch Target Sizing:** Guarantee all buttons and interactive controls hit the 44×44 pt minimum for fast on-the-go entry.
3. **Spacing & Grid Consistency:** Enforce strict 8px spatial grid alignment across cards, sheets, and lists.
4. **Animation Smoothness:** Optimise UI-thread transitions (`react-native-reanimated`) to maintain steady 60 FPS performance on device.
5. **Empty, Loading & Error States:** Ensure non-ideal states preserve layout structure without breaking the visual aesthetic.

*Spend the majority of your processing effort on priorities 1–3 before addressing lower-priority aesthetic enhancements.*

---

## 1. Strictly Enforced Scope & Constraints

### A. Target Scope for Polish Pass
Focus your edits strictly on the following directories:
* `app/(tabs)/`
* `components/sheets/`
* `components/ui/`

**EXCLUSION ZONE:** Do **NOT** modify `components/globe/GlobeView.tsx` or underlying WebView content unless explicitly instructed. The 3D globe rendering and HTML/JS bridge are locked.

### B. ZERO Logic, Feature, or Architecture Alterations
* Do **NOT** add, remove, redesign, merge, split, or modify application features, screens, workflows, navigation architecture, or information architecture.
* Do **NOT** rewrite state management, hooks, backend API integrations, routing setups, database interactions, or data models.
* Do **NOT** change event handler logic, calculations, business rules, validation logic, or data flows.
* Do **NOT** introduce new user-facing functionality, shortcuts, automation, recommendations, or feature concepts.

### C. Preserve Component Contracts
Keep all of the following identical:
* Component props
* Function signatures
* State names
* Callback bindings
* Navigation parameters
* Context interfaces
* API contracts

---

## 2. Component Reuse & Dependency Constraints

### A. Reuse Existing Project Components
Check `components/ui/` before creating new styled elements. Reuse existing components and patterns already present in the codebase, including:
* `GlassCard`
* `CountrySheet`
* `ThresholdStepper`
* `GlobeView` (consumption only)

Do **NOT** duplicate UI patterns or create redundant card/wrapper components when a canonical project component already exists.

### B. Expo Go & Dependency Limits
* This project currently runs in **Expo Go**. Do **NOT** introduce libraries that require custom native compilation (C++/Swift/Kotlin plugins) or an Expo Development Build.
* Verify that any new module or import is fully supported within standard Expo Go before introducing it.
* Do **NOT** install new UI component packages if the requirement can be satisfied using existing dependencies or native React Native capabilities.

---

## 3. React Native & Expo Styling Rules

### A. Style Performance & Structure
* Always declare styles using `StyleSheet.create` outside the component render tree to avoid inline object recreation and JS-thread overhead.

### B. CSS Rules & WebView Nuance
* **React Native Stylesheets:** Never use web-specific CSS properties (`backdrop-filter`, `display: grid`, CSS keyframes, browser selectors) inside React Native `StyleSheet` objects.
* **WebView Exception:** Web-specific CSS (such as `backdrop-filter` or CSS animations) is **only** valid inside WebView HTML/CSS strings (e.g. inside `GlobeView.tsx`).

### C. Cross-Platform Shadows & Depth
* **iOS:** Use `shadowColor`, `shadowOffset`, `shadowOpacity`, and `shadowRadius`.
* **Android:** Use `elevation` or existing cross-platform shadow/border-tint utilities.

### D. Glassmorphism Application
* Maintain the app's signature dark glassmorphic HUD aesthetic using existing `<GlassCard>` components or `<BlurView>` from `expo-blur` sparingly.
* Ensure translucent overlays never compromise WCAG contrast ratios or cause frame drops on device.

### E. UI Thread Motion & Tactile Feedback
* Use `react-native-reanimated` for layout transitions, sheet snaps, and entrance animations to keep processing off the JS thread.
* Use `expo-haptics` for subtle impact feedback on primary button presses, stepper adjustments, and sheet triggers. Avoid excessive haptic chaining.

---

## 4. Visual & Ergonomic Design Principles

### A. Spatial Hierarchy & Spacing
* Enforce a strict **8px grid scale** (`4px`, `8px`, `16px`, `24px`, `32px`, `48px`) across all padding and margins.
* Maintain clear vertical rhythm and section separation.

### B. Typography & Responsive Layouts
* Establish clear differentiation between titles, section headers, body content, secondary labels, and metadata.
* Ensure layouts gracefully handle long city/country names (e.g., *"Llanfairpwllgwyngyll"*), large currency amounts, and dynamic text scaling without awkward text truncation or clipped badges.

### C. Travel App Domain Ergonomics
* **Expense Tracking:** Use tabular figures (`fontVariant: ['tabular-nums']`) so currency values align vertically. Maintain strong contrast between totals and metadata.
* **People & Trips:** Use consistent avatar sizing, flag chips, and soft card elevations. Stagger entrance animations for long lists.
* **Stats & Metrics:** Present country counts and trip stats in high-contrast floating metric cards with clear spacing.

---

## 5. Application States (Empty, Loading & Error)

### A. Empty States
* Replace blank or barren views with polished empty states featuring subtle icons, clear messaging, and obvious primary action affordances.

### B. Loading & Error States
* Use skeleton-style loading placeholders that preserve layout structure and eliminate visual jumping.
* Ensure errors are clearly visible, calm, non-disruptive, and offer immediate recovery affordances.

---

## 6. Design System Enforcement & Accessibility

### A. Design System Consistency
* Standardise border radii, glass translucency levels, typography scales, card padding, and button hierarchies across all target sheets and tab views.

### B. Accessibility & Inclusive Design
* Maintain WCAG-compliant text contrast against dark/translucent backgrounds.
* Support Dynamic Type and font scaling without breaking flex layouts.
* Preserve all `accessibilityLabel` and `accessibilityHint` props.
* Respect system reduced-motion preferences.

---

## 7. Execution & Verification Workflow

### Step 1 — Scope Audit
Inspect the requested components inside `app/(tabs)/`, `components/sheets/`, or `components/ui/` against the Priority Framework (Section 0).

### Step 2 — Isolate
Isolate styling, layout, motion, and presentation layers while leaving all state hooks, event callbacks, and business logic intact.

### Step 3 — Refine
Apply visual, spacing, accessibility, and motion polish using existing project components (`GlassCard`, `ThresholdStepper`, etc.).

### Step 4 — Verify & Log
Confirm that no logic or feature changes occurred.

**Required Output Log:** Include a brief confirmation log with your response:
```text
[VERIFICATION LOG]
- Files modified: [list files]
- Logic/Hooks altered: NONE
- New dependencies added: NONE
- Components reused: [e.g., GlassCard, ThresholdStepper]
- Scope check: Verified within app/(tabs)/, components/sheets/, or components/ui/