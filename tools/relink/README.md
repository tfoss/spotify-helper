# relink — fix grayed-out Spotify playlist tracks

Playlists created years ago often show tracks "grayed out": the exact track ID
in the playlist is no longer playable in your market, even though the same song
is still available under a different ID. `relink` finds those grayed tracks and
swaps them for a playable equivalent — by default into a **new copy** of the
playlist, leaving your original untouched.

It's a standalone CLI (no web app needed) built for the two ways you'll use it:
a big one-time sweep of old playlists, then the occasional fix as you find more.

## How it works

1. **Detect** — reads each playlist with a `market` so Spotify reports
   `is_playable`; entries with `is_playable: false` are the grayed ones.
   (Local files and fully-removed tracks are reported but can't be relinked.)
2. **Match** — for each grayed track it searches in tiers and picks the best
   playable replacement:
   1. **ISRC** (`isrc:…`) — the same recording; highest confidence.
   2. **track + artist + album** — nails the same release (e.g. a remaster).
   3. **track + artist** — album dropped (the old album is often the dead one).
   Candidates are scored on artist, title, duration (±2 s), and album, with
   live/remix/acoustic/cover versions penalized so a studio track isn't swapped
   for a live one.
3. **Bucket** — `✅ auto` (ISRC + high score, applied automatically),
   `⚠️ review` (plausible but uncertain — you approve these), `❌ no match`.
4. **Apply** — creates `"<name> (fixed)"` (default) or edits in place.

## Setup

From the repo root (uses the workspace):

```sh
npm install
```

Auth is self-contained PKCE using the existing `PUBLIC_SPOTIFY_CLIENT_ID` and the
already-registered loopback redirect (`http://127.0.0.1:5174/auth/callback`). On
first run a browser opens for a one-time consent (read + playlist-modify scopes);
the token is cached to `tools/relink/.token.json` (gitignored) and refreshed
automatically afterward.

## Usage

```sh
# Dry run (default): report only, writes nothing to Spotify
npm run relink -- --all
npm run relink -- --playlist https://open.spotify.com/playlist/<id>

# Apply: create "(fixed)" copies with high-confidence swaps
npm run relink -- --all --apply

# Edit the original playlist in place instead of copying
npm run relink -- --playlist <id> --apply --in-place

# Approve specific uncertain matches from the review bucket
npm run relink -- --playlist <id> --apply --approve spotify:track:AAA,spotify:track:BBB

# Apply every review-bucket match too (use with care)
npm run relink -- --all --apply --include-review

# Skip local files (they're scanned by default)
npm run relink -- --playlist <id> --exclude-local
```

Every run writes a timestamped JSON report to `tools/relink/reports/` for review;
existing reports are never overwritten.

### Flags

| Flag | Effect |
| --- | --- |
| `--all` | Process every playlist you own |
| `--playlist <ref>` | A specific playlist (id, URI, or URL); repeatable |
| `--apply` | Actually write changes (default is a dry run) |
| `--in-place` | Edit the original instead of creating a `(fixed)` copy |
| `--include-review` | Also apply uncertain (review) matches |
| `--exclude-local` | Skip local files (scanned by default, always need review/approve) |
| `--approve <uris>` | Comma-separated replacement URIs to approve |
| `--market <CC>` | Override market (default: your account country) |

## Tests

```sh
cd tools/relink && npm test
```

The matching/detection/apply logic lives in the shared
[`@spotify-helper/relink-core`](../../packages/relink-core) package (pure and
unit-tested, also used by the web app); this CLI only adds the Node-specific
auth (`auth.ts`), HTTP client (`client.ts`), env loading, and arg parsing.

## Local files

Some old playlists also contain **local files** (`spotify:local:…`) — tracks you
added from your own computer rather than the Spotify catalog. These are scanned
for catalog replacements by default; pass `--exclude-local` to skip them.

- Local matches are **never auto-applied** — they have no ISRC and rely on
  (often messy) ID3 metadata, so they always land in the ⚠️ review bucket. Apply
  them with `--include-review` or by approving specific URIs via `--approve`.
- The Spotify Web API **cannot add local-file URIs back** to a playlist. So in
  any `--apply` run, a local file with no chosen replacement is **dropped** from
  the new copy (the report and apply output say how many).
- For that reason `--in-place` **refuses to run** when a playlist has local files
  that aren't being replaced, rather than silently deleting them from your
  original. Use the default new-playlist mode, or replace them first.

## Notes & limits

- **Only playlists you own** can be modified; `--all` skips others'.
- **In-place** rebuilds the playlist's track list, so manual track ordering is
  preserved but `added_at` timestamps reset for replaced tracks.
- **Always dry-run first.** Matching is heuristic; the review bucket exists for
  the ambiguous cases (live vs studio, explicit vs clean, re-recordings).
