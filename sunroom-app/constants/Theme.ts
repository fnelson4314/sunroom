/**
 * Layout, shape, elevation and motion tokens.
 *
 * Colors live in `Colors.ts` and text sizes in `Typography.ts`; this file owns
 * everything else the UI is built from. Import a token instead of writing a
 * raw number, for the same reason `FontSize` exists: the whole app can be
 * retuned from one place.
 */

/** 4pt grid. `md` (12) is the default gap between stacked elements. */
export const Space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16, //  screen gutter
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

/**
 * THE RADIUS RULE (four steps, no free-hand values):
 *
 *   sm   (6)   inputs, tags, checkboxes, thumbnails, swatches
 *   md   (9)   buttons, option tiles, panels - the default
 *   lg   (14)  sheets, modals, large surfaces, image frames
 *   pill (999) avatars and round icon buttons ONLY
 *
 * Tightened in the 2026-10 redesign: 12/18 plus pills on every badge and nav
 * control is the soft, bubbly shape language every generated app has. Work
 * tools sit closer to square.
 *
 * Previously buttons drifted between 8, 10 and 12 across screens because every
 * screen hand-rolled its own; there is now one Button primitive and one ladder.
 */
export const Radius = {
  sm: 6,
  md: 9,
  lg: 14,
  pill: 999,
} as const;

/** Hairline seams. Borders are a seam, not a frame (see DESIGN.md). */
export const Hairline = {
  thin: 0.5, //   resting card / divider
  base: 1, //     inputs, secondary buttons
  thick: 1.5, //  selected state - weight is part of how "selected" reads
} as const;

/**
 * Elevation is reserved for things that genuinely float above content
 * (menus, modals, floating controls). Docked surfaces stay flat and rely on a
 * hairline border. This is DESIGN.md's Flat-At-Rest rule, expressed as tokens.
 */
export const Shadow = {
  /** Small floating controls resting just above content. */
  ambient: {
    shadowColor: "#0B1A30",
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  /** Dropdown menus and lifted cards. */
  lift: {
    shadowColor: "#0B1A30",
    shadowOpacity: 0.16,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  /** Modals and bottom sheets - the strongest lift in the system. */
  modal: {
    shadowColor: "#0B1A30",
    shadowOpacity: 0.24,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 10 },
    elevation: 20,
  },
} as const;

/**
 * Motion. Everything here degrades to instant under reduced motion - see
 * `hooks/useReducedMotion.ts`, which every animating component consults.
 *
 * Durations are deliberately short: this is a tool a salesperson drives in
 * front of a customer, so motion confirms a touch or covers a wait. It never
 * makes anyone stand there watching it.
 */
export const Motion = {
  /** Press feedback, toggles. */
  fast: 120,
  /** Enters, fades, step transitions. */
  base: 220,
  /** Larger reveals (a render arriving, a sheet opening). */
  slow: 340,
  /** Skeleton shimmer, indeterminate progress. */
  loop: 1400,
  /** Scale applied to a control while it is held down. */
  pressScale: 0.97,
} as const;

/**
 * The flow is a single column on a tablet held in portrait or a browser
 * window, not a desktop-wide dashboard.
 */
export const Layout = {
  maxWidth: 820,
  gutter: Space.lg,
} as const;
