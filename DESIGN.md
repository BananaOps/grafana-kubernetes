---
name: Kubernetes Explorer
description: Flat, quiet Grafana app where color is kept for what needs attention
colors:
  usage-blue-dark: '#3987e5'
  usage-blue-light: '#1f62e0'
  healthy-green-dark: '#3f8a60'
  healthy-green-light: '#1f8a4c'
  warning-amber-dark: '#fbb315'
  warning-amber-light: '#c78200'
  critical-coral-dark: '#ff7376'
  critical-magenta-light: '#d10e5c'
  ink-dark: '#111217'
  ink-light: '#ffffff'
  bar-track-dark: '#2f333b'
  canvas-dark: '#111217'
  panel-dark: '#181b1f'
  raised-dark: '#22252b'
  canvas-light: '#fbfbfb'
  panel-light: '#ffffff'
  raised-light: '#f4f5f5'
typography:
  headline:
    fontFamily: 'Inter, Helvetica, Arial, sans-serif'
    fontSize: '26px'
    fontWeight: 500
    lineHeight: 1.15
  title:
    fontFamily: 'Inter, Helvetica, Arial, sans-serif'
    fontSize: '15px'
    fontWeight: 500
  body:
    fontFamily: 'Inter, Helvetica, Arial, sans-serif'
    fontSize: '14px'
    fontWeight: 400
  label:
    fontFamily: 'Inter, Helvetica, Arial, sans-serif'
    fontSize: '12px'
    fontWeight: 400
rounded:
  sm: '2px'
spacing:
  xs: '4px'
  sm: '8px'
  md: '12px'
  lg: '16px'
components:
  panel:
    backgroundColor: '{colors.panel-dark}'
    rounded: '{rounded.sm}'
    padding: '16px'
  map-card:
    backgroundColor: '{colors.canvas-dark}'
    rounded: '{rounded.sm}'
    padding: '16px'
  topology-box:
    backgroundColor: '{colors.raised-dark}'
    rounded: '{rounded.sm}'
    padding: '6px 8px'
  usage-bar:
    backgroundColor: '{colors.usage-blue-dark}'
    rounded: '{rounded.sm}'
    height: '5px'
---

# Design System: Kubernetes Explorer

## 1. Overview

**Creative North Star: "The Quiet Instrument"**

An instrument panel at rest: when the cluster is healthy, nothing asks for attention. The app must pass for a
first-party Grafana app, so native `@grafana/ui` components keep the theme of the instance, and only the custom visuals
(hexagon maps, topology, timeline, usage bars) follow the tokens above.

It rejects the "wall of dashboards" of PRODUCT.md: panels connect facts instead of piling up charts.

**Key Characteristics:**

- Flat panels, thin borders, almost square corners
- The hexagon stands for a pod or a node, everywhere
- Dense but aligned, with tabular figures
- Light and dark themes are equals

## 2. Colors

Neutral surfaces from the Grafana theme, one blue for usage, three status colors. Each has a dark and a light value;
`src/components/Common/tokens.ts` is the source.

### Primary

- **Usage Blue**: fill of usage bars and mark of rollouts. Not a status.

### Secondary

- **Healthy Green**: muted on purpose, so that a healthy map recedes.
- **Warning Amber**: degraded, pending, restarting. Also usage bars from 85%.
- **Critical Coral / Magenta**: failing or unavailable. Also usage bars from 100%.

### Tertiary

- **Value scales**: usage runs from blue to red, restarts from green to red, with colors of the Grafana visualization
  palette. `HEAT_SCALE` and `RESTART_SCALE` in `src/utils/colors.ts` feed both the cells and their legend.

### Neutral

- **Canvas, Panel, Raised**: map cards sit on canvas in the dark theme, sections on panel, topology boxes on raised.
- Text uses the primary and secondary text colors of the theme.

### Named Rules

**The Second Signal Rule.** Color never carries a status alone: add a symbol, a number or a word.

**The One Scale Rule.** A legend is generated from the scale that colors the cells, never written by hand.

**The Readable Ink Rule.** Text on a colored fill goes through `inkOn()` and reaches 4.5:1. Grafana's `getContrastText`
settles for 3:1.

## 3. Typography

**Body Font:** the font of the Grafana theme (Inter)
**Label/Mono Font:** the monospace font of the Grafana theme

**Character:** one family, few sizes. Weight and the secondary text color make the hierarchy.

### Hierarchy

- **Headline**: key figures of the overview strip.
- **Title**: section headings.
- **Body**: names and values.
- **Label**: metadata, units, hints, table text. Hints stay under 75 characters per line.
- **Mono**: images, log lines, event times and kind tags.

### Named Rules

**The Tabular Rule.** Numbers that are compared use tabular figures, and are right-aligned in tables.

**The Exact Name Rule.** Kubernetes names and reasons are never rewritten or re-cased. Long names are truncated with an
ellipsis, with the full name within reach.

## 4. Elevation

Flat. Depth comes from the three neutral surfaces and 1px borders. Only what floats has a shadow: map tooltips
(`theme.shadows.z3`), and Grafana's own drawer and menus.

### Named Rules

**The One Frame Rule.** A panel never contains another panel. A map inside a section uses the `plain` option of `HexMap`.

## 5. Components

### Buttons

- Use `@grafana/ui` buttons for actions.
- Text that opens an object uses `textButton()`: it looks like the text around it, turns to the link color on hover and
  gets a 2px focus outline.

### Chips

- **Kind tag**: uppercase monospace abbreviation (DEPLOY, SVC) with a thin border. Never colored.

### Cards / Containers

- **Section**: panel surface, 1px weak border, 2px corners, 16px padding.
- **Key figures strip**: one frame split by thin dividers, not separate cards.

### Inputs / Fields

- Always `@grafana/ui`. Button groups turn into dropdowns when the longest one no longer fits.

### Navigation

- The Grafana side menu and tabs. The view, its options and the open object live in the URL. Back closes the drawer.

### Hexagon map

- One tab stop per group, arrow keys inside. Hover and focus scale the cell and show the same tooltip.
- Status mode draws a symbol. Value modes write the value in large cells. Touch screens start with large cells.

### Usage bar

- 5px bar; a 2px vertical marker shows requests. Missing usage leaves the bar empty and shows "–", never 0%.

### Topology lane

- Three columns joined by curves; dashed when inferred. Under 660px of lane width the columns stack and links are
  written as "Routes to…".

### Timeline

- Newest first, one row per event. Rollouts get a light blue background, problems a status icon.

## 6. Do's and Don'ts

### Do:

- **Do** check every change in both themes, at 375, 768 and 1440px.
- **Do** make each clickable element reachable and named for the keyboard and screen readers.
- **Do** keep previous data on screen while refreshing.
- **Do** say what is missing and which metric would provide it.
- **Do** limit motion to state changes (80 to 120ms) and respect reduced motion.

### Don't:

- **Don't** build "a wall of dashboards": a panel that relates to nothing around it is left out.
- **Don't** mark rows with a colored side stripe. Use a background tint or an icon.
- **Don't** use a status color for decoration.
- **Don't** restyle native Grafana components.
- **Don't** use gradients, glows or oversized figures.
