# Vendored libraries

| File | Version | Source |
|------|---------|--------|
| `phaser.min.js` | Phaser 3.80.1 | https://cdn.jsdelivr.net/npm/phaser@3.80.1/dist/phaser.min.js |

Phaser is vendored (not CDN-loaded) so the game works offline and on `file://`.

**Important constraints for arcade code** (see `arcade/arcade-core.js`):
- Never use `scene.load.*` — Phaser's XHR loader fails on `file://`.
  Use `Arcade.loadTextures()` (DOM `Image`-based) instead.
- The game forces the Canvas renderer on `file://` because WebGL refuses
  cross-origin (file-to-file) texture uploads. http(s) gets WebGL via `AUTO`.
