# Privacy & metadata notes

## Offline guarantee

- Zero user accounts, telemetry, crash reporting, analytics, or update pings.
- Zero remote fonts, CDN scripts, or runtime downloads.
- Production Electron sessions actively cancel any non-local `http://` or `https://` requests.
- Export reports (JSON/CSV) and local job manifests store **relative paths** and hashed keys rather than absolute local directory paths.

## Metadata policies

| Policy | Behaviour |
| --- | --- |
| **Preserve** (default) | Retains ICC colour profile, density, orientation normalized to `1`, and supported metadata. Shows a visible warning when GPS data is present for public PG listings. |
| **Remove GPS** | Removes EXIF GPS IFD pointer/contents (tag `0x8825`) and strips `exif:GPS*` attributes/elements from XMP while retaining ICC profile, density, and safe metadata. Container-level stripping runs post-encode for JPEG and WebP. |
| **Strip descriptive** | Strips descriptive metadata while retaining ICC colour profile and density. |

## Format notes

- **Match source**: Retains original format and extension.
- **JPEG**: Encoded once at quality `100`, `4:4:4` chroma sampling. Lossless pixel equality does not apply to JPEG recompression.
- **PNG**: Lossless compression, `palette: false`. Supports bit-exact sample equality outside the watermark on 8-bit sRGB paths.
- **TIFF**: Lossless LZW or Deflate compression. 16-bit sources trigger an explicit notice when converted.
- **WebP**: Lossless mode by default. Output size may exceed lossy inputs.
