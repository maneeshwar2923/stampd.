# Field evaluation checklist

> **Status: Unverified on real property photographs.** This repository contains synthetic test fixtures only. Complete this checklist with permission-cleared PG photographs before finalizing production thresholds in `src/shared/defaults.ts`.

## Dataset preparation

- Gather shots from **separate properties** for tuning vs. evaluation (never tune and evaluate on the same property).
- Include representative rooms and edge cases:
  - [ ] Glossy washrooms & tile grout lines
  - [ ] Blank mirrors & reflective wardrobes (potential false-positive quiet space)
  - [ ] Patterned bedding & mattresses
  - [ ] Dark corridors & shadowed corners
  - [ ] Ceiling fans & fixtures
  - [ ] Bright daylight windows & blown highlights
  - [ ] Door numbers, rules signage, and amenities

## Review metrics to record

For each mode (**Strict** vs. **Adaptive** vs. **Intelligent**) on the exact same frames:

- Total photographs evaluated
- Acceptable automatic placements (count and %)
- Important-object overlaps (faces, signage, beds, basins, mirrors)
- Review rate (flagged / total)
- Manual adjustments required by room type
- Small tagline legibility inspected at **100% crop** on both light and dark surfaces
- Failure examples with screenshots and recommended threshold adjustments (`minContrastFraction`, `minOverallScore`, `adaptiveKeepMargin`, `sobelEdgeThreshold`, `localDevNormalizer`)

## Sign-off

- [ ] No client photographs or private logos committed to version control
- [ ] Exported originals compared by SHA-256 hash (unchanged)
- [ ] GPS removal verified with an independent EXIF/XMP reader on public-listing exports
