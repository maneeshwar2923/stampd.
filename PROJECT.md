# stampd. — Offline batch watermarking for property photography

## Instructions for Claude Code or Antigravity

Act as the lead desktop engineer, image-processing engineer and product designer. Read the entire brief, inspect the repository and its instructions, preserve existing work, then implement the application through the phases below. Deliver working code, tests, packaging and documentation. Continue beyond scaffolding. Run checks after each phase. If a native dependency or platform is unavailable, implement the fallback, document the limitation and continue other work. Never fabricate benchmark results, model capabilities or successful builds.

Use **stampd.** as the display name from the owner's rename. The original working title was imprint. Keep display branding in one configuration module. Use stampd for package names and filesystem-safe identifiers. RoomAdda is a client preset, separate from the application brand. Never bundle client photographs or logos in a public build.

## 1. The job to be done

A photographer returns from several paying guest accommodation shoots with hundreds of bedroom, washroom, kitchen, lounge, corridor and exterior photographs. They choose one parent directory and a client logo, define placement by orientation, inspect exceptions, and export full-resolution branded copies with the same subfolders. Keep listing details visible and branding consistent. Every operation must work offline after installation, including first launch. No accounts, telemetry, remote fonts, external inference, runtime downloads or image-count paywalls.

The most important success criteria are untouched originals, legible branding, predictable placement, fast exception review and trustworthy exports. Preserve the room exactly as photographed. Never remove objects, retouch surfaces, modify lighting or change framing.

## 2. First-run workflow and preset

1. Open a native folder picker or accept a dropped folder. Enable recursive scanning by default. Start showing thumbnails and counts while scanning. Allow cancellation and directory exclusions.
2. Choose a shared watermark file. Show it against checkerboard, white and dark backgrounds with original dimensions, trimmed dimensions and a quality warning if applicable. Allow a different asset in each orientation tab. Optional secondary input supports plain text rendered with a bundled licensed font and the same placement engine.
3. Configure Landscape, Portrait and Square separately. Keep the last state of every tab. Show an actual matching photograph and previous/next controls. When a category is empty, show a labelled neutral canvas. Changes are independent unless the user explicitly copies settings.
4. Choose a destination outside the input tree, show the proposed hierarchy, export format, metadata policy and potential conflicts. Default to a new sibling folder named after the source plus “ — stampd”.
5. Analyse, review flagged frames, approve changes and export ready images. Allow exporting a selected subset. Explicitly list pending exclusions before starting. Finish with counts, warnings, retry failed and reveal output folder.

Use these editable starting values for the RoomAdda preset. They are design defaults awaiting review on real shoots.

| Orientation | Visible logo width | Anchor | Padding | Opacity | Mode |
| --- | ---: | --- | ---: | ---: | --- |
| Landscape | 15% | Bottom right | 3% | 100% | Adaptive |
| Portrait | 20% | Bottom right | 3% | 100% | Adaptive |
| Square | 17% | Bottom right | 3% | 100% | Adaptive |

Offer nine anchors in a 3 × 3 grid plus a custom point. Provide percentage or pixel width, edge padding in percent or pixels, opacity, trim switch, mode, preview zoom and reset. Pair sliders with precise numerical fields. Save named presets locally as versioned JSON, with duplicate, rename, delete, import and export. Persist an asset reference and digest. Prompt to relink missing or changed logos. Never silently substitute another client's mark.

## 3. File handling and coordinates

- Accept single-frame JPEG/JPG, PNG, WebP and TIFF photographs. Support the same logo formats plus SVG. Detect type from content, handle mixed-case extensions, and report corrupt, animated, multipage and unsupported files individually. Treat camera RAW as unsupported in v1. Never process embedded JPEG previews as originals.
- Read EXIF orientation before classifying. Apply all eight transformations, including reflections, exactly once. Work in visually upright full-resolution coordinates W × H. W > H is landscape, W < H is portrait, equality is square. Reset exported orientation to 1 or remove it. A stored 6000 × 4000 frame tagged 6 becomes 4000 × 6000 portrait.
- Derive the raster logo trim box from all pixels with alpha greater than zero. Use inclusive minimum and exclusive maximum coordinates. Preserve faint shadows, antialiasing, detached symbols and taglines. Reject fully transparent files. Leave opaque backgrounds intact. Trim only the processing copy. When trim is disabled, size the entire canvas.
- Use roomaddaa_logo.webp if provided privately. The previously reported example is 2048 × 2048 with visible bounds [140,740,1937,1197), giving 1797 × 457. Measure actual bytes at runtime. Never hardcode these bounds. Generate an equivalent synthetic test fixture without reproducing the client artwork.
- Sanitize SVG before rasterization. Disallow scripts, external resources, foreign objects and unsafe references. Bound input size, dimensions and decode work. Compute trimmed vector bounds with an alpha probe and map back to vector coordinates. Render the original vector at export density, preserving its viewBox and avoiding clipping. Warn about missing fonts.
- Compute width as round(W × percentage / 100) or requested pixels. Compute height from the source aspect ratio. Percentage padding equals round(min(W,H) × percentage / 100) on every edge. Reserve that inset on all sides. Scale proportionally to fit if necessary and display the effective size. Reject impossible padding. Cap raster enlargement at native visible width by default and warn. Offer an explicit per-job override with a softness warning.
- For anchor fractions ax, ay in {0, 0.5, 1}, use x = round(p + ax × (W − 2p − w)) and the corresponding y formula with H, h and ay. Custom points use continuous fractions of available travel. Clamp both axes. Persist resolved integer x,y,w,h plus source dimensions. Preview transforms must account for zoom, letterboxing, pan and display density. Export uses the reviewed coordinates without re-running placement.
- Example for the measured logo on 6000 × 4000 at 15% with 3% padding gives 900 × 229 at (4980,3651) for strict bottom right. On 4000 × 6000 at 20% expect 800 × 203 at (3080,5677).

## 4. Placement engine

Implement a pure deterministic planner with three modes. Never silently change logo size, colour, opacity or artwork to improve a score. A user may explicitly supply approved light and dark variants and opt into automatic selection. Record the chosen variant.

**Strict** always uses the configured anchor or custom point. Surface warnings without moving it. Allow explicit approval of warnings.

**Adaptive** evaluates the preferred rectangle first. Keep it when safe and within 0.06 of the best local score. Otherwise sample offsets of ±4%, ±8% and ±12% of each image axis, including zero, around the preferred position. Clamp and deduplicate. If local candidates fail, show the best distant alternative for review. Never silently jump across the image.

**Intelligent** searches the full legal area using the nine anchors, custom preference and a 13 × 13 grid of travel fractions. Refine the best five candidates at quarter-grid intervals. Break ties by distance to preference, then y, then x. Favour consistent anchoring across a property when scores are close.

### Local analysis

Build an upright sRGB analysis proxy with a maximum long edge of 1280 px. Keep the export path separate. Use Sharp raw buffers with typed arrays or packaged OpenCV.js/WASM in a worker. Compute linear luminance, Sobel edge magnitude, local variance and saliency from multiscale luminance differences. Use integral images for rapid rectangular statistics. Evaluate the actual logo footprint including transparent holes for contrast and overlap. Use a narrow surrounding band to detect distracting nearby edges.

Prefer clean light walls for dark artwork, uncluttered ceiling areas, plain floor or tiles. Penalize busy patterns, grout lines, strong seams, blown highlights and heavy texture. Protect people, faces, text, signage, room numbers, windows, mirrors, beds, mattresses, wardrobes, desks, seating, appliances, basins, toilets, taps, sockets and amenities where detectable. Treat a blank wardrobe or mirror as a potential false positive for negative space.

Provide an optional local ONNX Runtime segmentation adapter with CPU execution, model manifest, class mapping, preprocessing, letterbox reversal, model checksum and licensing notes. Support a user-selected local model with documented compatible inputs and outputs. Expose only classes the model can detect. Map confident masks into proxy coordinates and slightly dilate protected boundaries. Permit manually painted exclusion rectangles even without a model. If weights are missing or inference fails, continue with classical scoring, show “Texture and contrast only” and record the fallback. Never claim semantic recognition from texture alone.

### Scoring contract

Use the following initial calibration, configurable and covered by deterministic tests. Normalize each term to [0,1]. Scores are ranking heuristics, never probabilities.

| Term | Calculation |
| --- | --- |
| N | 1 minus the mean of edge density and normalized local luminance deviation. Start with deviation divided by 0.20 and clamped. Use normalized Sobel magnitude above 0.12 for edge density. |
| C | Fraction of visible logo coverage with local contrast ratio at least 3 to 1. Compare simulated composited luminance to underlying luminance using (lighter + 0.05)/(darker + 0.05). Weight by source alpha and account for selected opacity in the simulation. |
| P | 1 minus the fraction of visible logo coverage intersecting protected semantic masks. Omit this term if unavailable. |
| A | 1 minus distance from preferred position divided by the legal travel diagonal. Use 1 for zero travel. |
| S | 1 minus normalized mean saliency in the footprint. |

Adaptive score = 0.25N + 0.30C + 0.20P + 0.20A + 0.05S.
Intelligent score = 0.30N + 0.30C + 0.25P + 0.05A + 0.10S.
Renormalize active weights when a term is missing. Guard against empty masks, tiny proxies and constant images. Use a finer crop from the original to verify finalists when small lettering vanishes in the proxy.

Reject automatic approval for any overlap with a manual exclusion, detected face or protected sign, over 5% overlap with other protected objects, C below 0.70 or score below 0.68. Flag an unreadable tagline separately when detectable. If no candidate passes, offer the three best suggestions with reasons and require review. Manual approval may resolve a warning. Keep all thresholds in one module. Evaluate on representative labelled PG photos before treating them as production settings.

## 5. Review and editorial interface

Design a quiet professional photo workspace. Use a small lowercase stampd. wordmark, graphite canvas (#161719), slightly lighter inspector (#202124), off-white text, restrained sage selection and amber warning accents. Use locally bundled Inter or equivalent, 14 px controls, tabular figures, generous spacing, hairline dividers and small radii. Let the photography dominate. Avoid ornamental cards, stock hero panels, gradients and decorative animations. Keep the UI neutral around photographs.

- At 1440 × 900 use a slim top bar for project, preset and export, a collapsible folder tree on the left, a large fit-to-window preview, a 310 px right inspector and virtualized bottom filmstrip. At 1280 × 720 collapse the tree and allow the inspector to scroll. Support high DPI. Keep export and review actions reachable.
- Show empty, scanning, analysing, ready, review, exporting, cancelled, error and completed states with real progress. Use 120–180 ms transitions and respect reduced motion. Include keyboard focus, accessible labels and textual status beyond colour.
- Toggle grid and single-photo review. Filter by folder, orientation, ready, needs review, manually changed, excluded and failed. Show a reason such as “Low contrast on dark tiles” or “Overlaps detected bed” only when supported by analysis. Offer a mask overlay and ranked alternatives.
- Allow drag, proportional corner resize, anchor snap, opacity adjustment, alternate logo, reset to preset, lock, exclude, undo and redo. Support fit, 100% crop inspection and hold-to-compare original. Map arrow keys to one source pixel and Shift+arrow to ten when the logo has focus. Support Ctrl/Cmd+Z, Enter to approve and next, and Escape to cancel the current edit. Do not intercept typing in fields.
- Manual adjustments take priority over automated results. Lock edited frames by default. Preset changes reanalyse only affected unlocked items. Preserve locked plans and identify outdated settings. Allow applying edits to selected images by normalized coordinates with a preview and explicit confirmation. Invalidate stale results using revision IDs. If the source or logo bytes change, require revalidation even for locked frames.

## 6. Full-resolution export and colour fidelity

Read original assets afresh or from an immutable master cache. Never export a preview, screenshot or previously resized derivative. Process photographs at full upright dimensions without crop or global resizing. Resize the trimmed logo once per requested output size from its master. Use high-quality Lanczos3 downsampling with alpha-aware filtering. Test thin lettering on white and black backgrounds for halos. Multiply alpha by opacity exactly once. Use source-over compositing in a consistent colour-managed working space. Keep the original logo colours unless the user explicitly selects a variant. Cache by asset digest, trim, dimensions, profile and opacity.

Preserve source ICC profiles where supported. Convert logo colours into the correct working space before blending. Never simply attach the original ICC profile to converted sRGB pixels. Preserve unmodified source samples outside the overlay on supported lossless paths. Verify bit depth after writing. If Sharp cannot preserve a particular profile or 16-bit path, implement a tested high-precision path or show the limitation and require explicit conversion. Never silently downconvert. Handle alpha-bearing photos with an alpha-capable format or request an explicit flattening background.

| Export choice | Behaviour |
| --- | --- |
| Match source, default | Keep the supported input format and extension. Apply the quality policies below. |
| Maximum-quality JPEG | Encode once at quality 100 and 4:4:4 chroma sampling. Explain JPEG recompression before export. Never guarantee identical pixels. |
| PNG | Lossless compression, no palette reduction. Preserve supported alpha and depth. |
| TIFF | Lossless LZW or Deflate compression. Verify bit depth and colour profile. |
| WebP | Lossless mode by default. Warn that file size can increase. |

Preserve supported EXIF, capture date, camera and lens fields, copyright, IPTC, XMP, density and ICC. Normalize dimensions and orientation, including duplicate XMP fields. Remove or regenerate stale embedded previews. Keep the logo's metadata out of the photo. Offer Preserve, Remove GPS and Strip descriptive metadata policies. Preserve is the default with a visible location-data warning for public PG listings. Remove GPS must handle redundant XMP and EXIF locations. Keep necessary colour data in every mode. Verify with independent metadata inspection in tests and list unsupported fields by output type. Never imply that lossless output restores detail previously lost in JPEG.

## 7. Architecture and operational safety

Use Electron, React, strict TypeScript, Vite, Sharp/libvips, Zustand or equivalent, schema validation and electron-builder. Use a supported Node toolchain, pin compatible versions, commit a lockfile and document clean installation. Prefer a small dependency surface. Native modules and optional model assets must resolve in packaged builds.

~~~text
src/
  main/          window, dialogs, jobs, filesystem, atomic writes, IPC
  preload/       typed contextBridge API
  renderer/      workspace, inspector, review, presets, export
  shared/        schemas, types, geometry, defaults, brand
  workers/       scan, analysis, export, optional inference
  imaging/       orientation, alpha, colour, composite, metadata
  placement/     candidates, features, scoring, masks, explanations
tests/           unit, integration, desktop, generated fixtures
resources/       local fonts, icons, model manifests, licences
~~~

Keep context isolation and sandboxing enabled, Node integration disabled and navigation restricted. Use local assets and a restrictive CSP. Expose typed, validated IPC for chooseSource, chooseLogo, chooseDestination, scan, getPreview, analyse, updateOverride, exportBatch, cancel and progress events. Use opaque IDs bound to main-process selections. Reject arbitrary renderer paths. Keep image buffers out of React state. Dispose object URLs and subscriptions.

Store versioned local manifests with relative path, source fingerprint, upright dimensions, orientation, preset revision, logo digest, analysis version, mode, rectangle, scores, warning codes, approval, lock and output status. Keep local paths private. Support resuming a cancelled job by validating inputs and finished outputs. Allow clearing local history and previews.

Scan lazily. Skip symlinks, junctions, loops, selected logo files and temporary files. Resolve canonical paths and reject unsafe root overlap or traversal. Map each file by its path relative to the chosen source. For example, Koramangala/Bedrooms/01.JPG and HSR/Bedrooms/01.JPG remain distinct. Preflight case-insensitive and extension-conversion collisions. Offer skip or deterministic suffixes. Never overwrite originals or silently replace exports.

Use a bounded worker pool with an initial two concurrent exports, reducing to one under memory pressure. Coordinate libvips concurrency and cache limits. Estimate full decode memory from dimensions, channels, depth and intermediate buffers. Use a bounded thumbnail LRU and prioritize the visible frame. Avoid loading the full batch into RAM. Pause stops dispatch, cancel cleans only owned partial files, and failures remain isolated. Write unique temporary files beside the destination, validate decode and metadata, then publish with a no-clobber operation. Handle disk full, missing permissions and disconnected drives. Count success only after publication. Offer a local CSV or JSON report with relative paths, decisions, warnings, timings and errors.

## 8. Implementation sequence

1. **Foundation** — Bootstrap the secure desktop shell, typed bridge, local assets, settings and scripts. Open a real folder and render an upright thumbnail in a packaged smoke build.
2. **Fidelity first** — Implement trimming, orientation, sizing, strict placement, colour management and safe single-image export. Pass geometry and image round-trip tests before scaling out.
3. **Batch workflow** — Add recursive scanning, bounded queues, independent presets, destination planning, cancellation and recovery. Demonstrate nested exports with repeated filenames.
4. **Smart placement** — Implement proxy analysis, scoring, adaptive and intelligent search, exclusion masks, explanations and optional ONNX adapter. Test the no-model path independently.
5. **Review** — Complete grid, filters, locking, alternatives, manual controls, zoom, keyboard navigation and accessible error states. Verify preview/export agreement.
6. **Release** — Profile large batches, inspect real outputs, build Windows x64 NSIS first and configure macOS DMG on a Mac runner. Verify packaged native dependencies offline. Report signing and platform test status truthfully.

## 9. Acceptance tests and release evidence

Use Vitest or equivalent for pure logic, temporary directories with real Sharp outputs for integration, and Playwright Electron or equivalent for desktop flows. Generate fixtures deterministically. Never require private photos for automated tests.

| ID | Test and required outcome |
| --- | --- |
| A01 | All eight EXIF transforms of an asymmetric labelled-corner image render upright, classify correctly and reopen without a second rotation. Include an exact square. |
| A02 | Synthetic padded 2048 px logo trims to 1797 × 457. Preserve a detached one-alpha pixel, reject empty alpha and keep opaque JPEG backgrounds. |
| A03 | Verify both worked coordinate examples, all nine anchors, extreme aspect ratios, tiny frames and native-width caps. No clipping or stretching. |
| A04 | Set portrait top left and landscape bottom right with different files. Switch tabs, save, restart and reload. Neither preset leaks into the other. |
| A05 | Strict stays fixed over a busy corner. Adaptive shifts to a safe nearby patch. Intelligent finds a distant clean region. Repeated runs yield identical geometry. |
| A06 | On split black/white backgrounds a dark logo favours white. Transparent padding cannot inflate contrast. A uniformly unreadable frame requires review. |
| A07 | Inject labelled bed, sign, face and mirror masks. Verify rejection thresholds and manual exclusions. Remove model weights and confirm the honest offline fallback. |
| A08 | Drag at multiple zoom levels and display scales. Exported placement differs by at most one source pixel from the resolved plan. Locked edits survive reanalysis and undo works. |
| A09 | Export nested Unicode folders, duplicate basenames, mixed extensions and a corrupt file. Preserve hierarchy, prevent traversal, report the failed item and verify unchanged input hashes. |
| A10 | Compare decoded lossless sRGB output to the upright source outside the overlay. Require exact sample equality on the supported path. Test semi-transparent edges against a reference blend and inspect small logo text at 100%. |
| A11 | Inspect JPEG sampling, dimensions, orientation, ICC, camera, copyright and GPS policies independently. Validate supported high-depth fixtures or confirm explicit conversion warnings. |
| A12 | Cancel mid-export, restart and resume. No partial final files, duplicate completed exports or overwritten targets. Simulate disk full, absent logo and permission failure. |
| A13 | Run packaged app without networking. Complete scan through export. Verify zero external requests, functional keyboard navigation and usable layout at 1280 × 720. |
| A14 | Stress test 500 mixed images including 24 MP files on documented hardware. Record peak memory, elapsed time, median analysis/export latency and UI responsiveness. Confirm bounded queues, no crash and reconciled totals. |
| A15 | Change logo bytes after review, trigger stale worker results and attempt conflicting output names. Require fresh review where necessary and preserve existing files. |

For field validation, use permission-cleared photos from multiple properties, including glossy bathrooms, blank mirrors, patterned bedding, dark corridors, ceiling fans and daylight windows. Separate tuning and evaluation by property. Ask a photographer to label acceptable zones and inspect small text. Report the number of photos, acceptable automatic placements, important-object overlaps, review rate and manual corrections by room type and mode. Compare adaptive with strict on the same frames. Include failure examples and threshold adjustments. If real photos are unavailable, provide a reproducible evaluation checklist and mark field accuracy unverified.

## 10. Delivery contract

Provide source, lockfile, setup guide, architecture notes, preset schema, generated test fixtures, test results, privacy and metadata notes, model setup and licence information, packaging configuration and a tested installer wherever the host supports it. Include working npm scripts for dev, lint, typecheck, test, test:integration, test:e2e, build, dist:win and dist:mac. Document host prerequisites and native rebuild steps. Keep client files, caches, local manifests and signing credentials out of version control.

Finish with a concise handoff covering how to launch, how to load the RoomAdda logo, how to review a first batch, tests actually executed, artifact locations and limitations. Clearly distinguish verified functionality from pending platform checks. Do not leave dummy controls, fabricated photo counts or simulated export success in the shipped UI.
