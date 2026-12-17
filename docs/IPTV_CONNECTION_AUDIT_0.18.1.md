# IPTV connection audit — MUGEN 0.18.1

Checked 2026-12-17T15:13:40.758Z. Every one of the 12,553 unique HTTPS signals in the 8,554-channel catalog was reviewed. Network/time-limit failures were rechecked before closing the report. The catalog snapshot was built from the current iptv-org API and excludes blocked, adult, closed and custom-header-dependent entries.

| Result | Signals |
| --- | ---: |
| media_responded | 7,781 |
| unavailable | 875 |
| restricted | 902 |
| invalid_content | 231 |
| encrypted_media_responded | 1,346 |
| invalid_playlist | 49 |
| http_error | 167 |
| empty_playlist | 32 |
| unsafe_destination | 29 |
| rate_limited | 30 |
| media_unidentified | 3 |
| invalid_media | 10 |
| protected_media | 9 |
| network_error | 651 |
| timeout | 438 |

5,604 channels had at least one recognizable media sample; 5,380 had a responding sample with CORS headers compatible with the PWA origin. These are observations from this connection, not worldwide availability claims. HTTP 401/403/451 is recorded as restricted, HTTP 404/410 as unavailable in this check, and transport errors/timeouts remain inconclusive. AES-encrypted media is listed separately; no DRM keys or credentials were obtained.

The Free-TV/IPTV source supplied 304 new compatible candidates matched to known non-adult channel metadata. 79 signals returned recognizable media samples without credentials and were accepted, covering 79 channels, including 31 channels with no previously compatible signal. Duplicate URLs, standalone website links, insecure destinations, custom headers and unmatched station IDs were excluded.

New channel IDs: 9Rush.au, BNTV.ba, PlavaVinkovacka.hr, PrahaTV.cz, TVSYD.dk, KotiTV.fi, StarChannel.gr, DTV.hu, KossuthRadio.hu, BartokRadio.hu, AlmaTV.it, Radio105TV.it, R101TV.it, Canale21.it, Canale21Extra.it, VirginRadioTV.it, RadioMonteCarloTV.it, TGNorba24.it, Telenorba.it, VideoCalabria.it, QuieroTV.mx, AdvocateBroadcastingNetwork.ng, BelsatTV.pl, RTP1.pt, BlicTV.rs, Kanal10.se, Sundskanalen.se, JewelleryMaker.uk, PervyygorodskoyOdessa.ua, MoconomyEconomyFinanceInfotainment.us, Yakutiya24.ru.

## What the check proves

The audit reads a bounded HTTPS manifest, follows up to two HLS variant levels, and reads at most 4 KiB of an initialization fragment or media segment. Recognizable MPEG-TS, MP4, WebM or audio headers are recorded. It does not decode every codec or watch every program, validate an entire encrypted stream, or establish licensing. All redirects and DNS results are restricted to public HTTPS destinations. No proxy, provider login, spoofed referrer, local-network scan or TLS bypass is used.

Recently responding URLs are prioritized only while they remain in the current upstream catalog, with evidence expiring after 72 hours. New supplemental signals still pass current channel/blocklist checks. APK and PWA allow up to three automatic same-language signal attempts, with manual selection retained. Cached catalogs refresh after source revisions while remaining usable offline.

## Reproduce

Run from the repository with Node 24:

```powershell
node --experimental-strip-types scripts/audit-tv.mjs C:/path/to/audit
# Retry only inconclusive transport results; checkpoints preserve completed checks.
node --experimental-strip-types scripts/audit-tv.mjs C:/path/to/audit --retry-transient
# Download the official Free-TV playlist to audit/free-tv.m3u8, then:
node scripts/discover-tv.mjs C:/path/to/audit
node scripts/export-tv-audit.mjs C:/path/to/audit
```

The audit writes report.json, channels.csv and resumable signals.ndjson to the chosen output directory. Do not run it as a unit test or on every client launch. It limits concurrent checks to 48 overall and four per initial hostname; each HTTPS request is bounded and does not download full programs.

Sources: [iptv-org API](https://github.com/iptv-org/api), [iptv-org public playlists](https://github.com/iptv-org/iptv), [Free-TV/IPTV](https://github.com/Free-TV/IPTV).
