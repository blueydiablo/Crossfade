# Crossfade

Your Spotify, Apple Music, ListenBrainz and Last.fm listening history merged into one set of stats, plus music discovery built on open listening data instead of a platform's algorithm.

- **Overview**: total listening, a month-by-month chart split by source, all-time artists and songs, the last 7 days, artists you've played in the most different years, and favourites you've forgotten.
- **Wrapped**: any year, the last 12 months, or "since switching platforms". Includes top artists, songs and albums, new discoveries, your most obsessive day, and a weekday-by-hour listening chart.
- **Explore**: every artist, song and album, with any date range or source as a filter.
- **Discover**:
  - *New artists*: similar artists from ListenBrainz (plus Last.fm if you have a Pro key), weighted by your history, with freshness and popularity dials.
  - *New releases*: recent and upcoming releases from your artists.
  - *Unheard songs*: popular tracks by your favourites that you've never played.
  - *Rediscover*: artists and songs you used to play a lot.

## Privacy

There's no server and no accounts. Imported files are parsed in the browser and stored in that browser's IndexedDB. The only outside requests go to public music databases:

- ListenBrainz and MusicBrainz: artist names and IDs, plus your ListenBrainz username if you add one.
- Last.fm: only if you add a key.

Use **Data → Download backup** to move your data to another device. Backups never include keys or tokens.

## Getting your data

| Source | Where | Notes |
|---|---|---|
| Spotify | Account → Privacy settings → Download your data → **Extended streaming history** | Up to 30 days. The default package only covers about a year. |
| Apple Music | privacy.apple.com → Request a copy → **Apple Media Services information** | Usually under a week. Drop every zip part together. |
| ListenBrainz | listenbrainz.org → Settings → Export | Free. Can also import your Last.fm history via Settings → Connect services. |
| Last.fm | API key + username | Optional. Since 1 Dec 2026, API keys require Last.fm Pro. |

Plays that show up in more than one source (e.g. Spotify scrobbles that also landed in Last.fm/ListenBrainz) are only counted once: same song title within 15 minutes.

## Hosting

It's a static site with no build step, so any static host works. On GitHub Pages: repo **Settings → Pages → Deploy from a branch → `main` / root**.

On a phone, open the site and use **Share → Add to Home Screen**. It then runs full-screen and works offline for stats.

## Development

Plain HTML, CSS and JavaScript (no framework). Load order: `core.js` → `sources.js` → `views.js` → `discover.js` → `data.js` → `main.js`. JSZip and PapaParse are included as local files. After changing any shell file, bump `V` in `sw.js` so installed copies pick up the update.
