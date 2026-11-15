# QareebGo brand assets

The product name is **QareebGo** (one word, capital Q and G). Never "QasbaGo" or "Qareeb Go".

## Files

| File                                       | Use                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| `qareebgo-symbol.svg`                      | Symbol only (pin + shop + speed lines + wheels). Favicon, app icon, header       |
| `qareebgo-logo-horizontal.svg`             | Symbol left, wordmark right. Admin panel, legal pages, documents, emails         |
| `qareebgo-logo-stacked.svg`                | Symbol above wordmark. Splash, store graphics, posters                           |
| `png/play-store-icon-512.png`              | Google Play listing icon (512×512, opaque)                                       |
| `png/app-icon-1024.png`                    | Expo `icon` (1024×1024, opaque)                                                  |
| `png/android-adaptive-foreground-1024.png` | Expo `android.adaptiveIcon.foregroundImage` (background colour `#FFFFFF`)        |
| `png/android-adaptive-monochrome-1024.png` | Expo `android.adaptiveIcon.monochromeImage` (Android 13+ themed icons)           |
| `png/splash-icon-1024.png`                 | Expo splash image on `#FFFFFF`                                                   |
| `png/qareebgo-logo-*.png`                  | Raster logos for places that can't take SVG                                      |
| `archive/original-logo-qasbago.png`        | The originally supplied artwork with the wrong name. Reference only — do not use |

The website uses copies in `apps/web/public/brand/` and `apps/web/app/icon.svg` / `apple-icon.png`
(`pnpm --filter @qareebgo/brand sync:web` refreshes them). The mobile app (task 1.10) uses `png/`.

## Colours

| Token      | Hex       | Use                                                                                  |
| ---------- | --------- | ------------------------------------------------------------------------------------ |
| Logo green | `#16921B` | Logo artwork only                                                                    |
| Text green | `#188342` | "Go" in text, links, buttons — darker so small text passes WCAG AA contrast on white |
| Ink        | `#222F2C` | Wordmark "Qareeb", door, wheels                                                      |
| White      | `#FFFFFF` | Backgrounds                                                                          |

Wordmark font: Noto Sans ExtraBold (SIL Open Font License), converted to outlines.

## Regenerating

```bash
# from the monorepo root
python3 -m pip install fonttools                 # once (for build:svg)
pnpm --filter @qareebgo/brand build:svg          # rebuild the three SVGs
pnpm --filter @qareebgo/brand export:png         # rebuild png/
pnpm --filter @qareebgo/brand sync:web           # copy SVGs into apps/web
```
