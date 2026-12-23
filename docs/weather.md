# RCTV19 Weather Center

## Broadcast and website links

| Purpose | URL |
| --- | --- |
| Public website | https://rctv19.com/weather/ |
| Unattended weather rotation | https://rctv19.com/weather/broadcast/rotating/ |
| Presenter controls open | https://rctv19.com/weather/broadcast/rotating/?studio=1 |
| Radar and alert view | https://rctv19.com/weather/broadcast/fixed/ |
| Tippah County radar hold | https://rctv19.com/weather/broadcast/rotating/?county=Tippah&wide=1 |
| Responsive website embed | https://rctv19.com/weather/broadcast/rotating/?embed=1 |

For unattended output, add the rotating address to a 1920 × 1080 Web Browser input in vMix, with zoom at 100%. The page renders graphics. vMix handles the microphone, video encoding and destination. The station's existing community broadcast at /broadcast/ remains separate.

For a presenter, open the presenter link in Chrome or Edge. Select **Move controls to separate window** and capture only the main weather window. Keep the controls on another screen or outside the capture. If pop-ups are unavailable, use the keyboard in the output page. In a vMix browser input, enable keyboard input on that specific browser before using shortcuts. Check commands in Preview before putting the input on air.

| Key | Action |
| --- | --- |
| H | Show or hide the control panel |
| W | Hold the highest priority warning |
| N or ] | Next warning |
| [ | Previous warning |
| R | Hold radar |
| B | Expand the map or restore the standard broadcast layout |
| 0 | Frame Mississippi |
| + / − | Zoom in or out |
| P | Enable or disable drag to pan |
| D | Enable or disable drawing on radar |
| Z / C | Undo the last mark or clear all marks |
| Space / L | Pause or resume the loop, or hold the latest scan |
| V | Switch between base velocity and the regional reflectivity mosaic |
| F | Toggle full screen |
| A | Return to automatic coverage and the regional mosaic |

Select a county or any alert in the presenter panel. The panel also exposes the original NWS bulletin and the radar station selector. The automatic view prioritizes tornado, severe thunderstorm, extreme wind and flash flood warnings. When an operator selects a warning, the selection follows an explicit NWS replacement where available. The program resumes automatic coverage when the selected alert ends, is removed or cannot be verified. An explicit radar or county hold stays in place until changed. Alerts continue to update during a hold. Check the ticker for additional areas. A regional loop includes earlier scans, so use Latest when discussing current position.

Solid lines follow NWS polygons. Dashed lines indicate affected counties using simplified Census boundaries. If no shape is available, the map stays statewide. Scans always show their own time. Single-site velocity shows movement toward and away from one radar. It cannot confirm a tornado or indicate surface winds by itself. Check a second source before describing any suspected rotation. When the panel reports a delayed or missing feed, check radar.weather.gov and the issuing NWS office.

For other news sites, copy the responsive iframe from **Website and broadcast links** in the panel. It runs the automatic graphics independently on each site. To carry the presenter's commentary and map changes, embed your produced vMix program feed instead. No remote commands are accepted from another viewer.

## Operations

The public and broadcast pages use the same local weather code. No paid API, additional cron job or database is required. The extra single-site data is requested only when selected. The function at /api/weather-station returns recent NOAA scan times for a fixed set of radar sites and the browser requests the actual map images directly from NOAA. Existing Cloudflare, data transfer and distribution plan limits still apply.

Use `node --test weather/*.test.*` to run weather tests. Review both on-air layouts and the public page at phone and desktop sizes when changing a template.

## Architecture and deployment

The existing site is `wallyrebel/rctv19`, built with Eleventy. Its README documents Cloudflare Pages builds on pushes to `main`. `.github/workflows/build.yml` validates the site; it does not deploy the existing standalone broadcast worker. The weather API is a root Pages Function in `functions/api/weather.js`, compiled automatically by the existing Pages Git integration. It requires no new credentials, database bindings or schedules. Every other route continues to use existing static assets. The existing `/broadcast/` worker, its D1 database, one-minute cron, source intervals and all RSS/obituary workflows are unchanged.

The weather function uses Cloudflare's Cache API, a disjoint cache namespace, and source-specific collection times. Cache entries retain the last good payload and the latest failed attempt. The edge cache can be evicted; a cold cache or failed first request is explicitly unavailable. Last-good retention is not guaranteed durable storage. Active vMix/browser clients poll the same-site API every 30 seconds; polling drives collection only when a source is due. Provider requests are cached per Cloudflare location, with a short-lived cache of successful snapshots. If the station endpoint fails, the browser attempts a direct NWS and NOAA refresh using the original timestamps. The next poll checks the station endpoint again. Provider refreshes do not reload the page or interrupt radar playback. No assistant automation is needed. Regular mode stops fetching NHC and Isaias-only news.

| Source | Minimum interval | Display checks |
| --- | --- | --- |
| NHC CurrentStorms + discovered products | 5 minutes | Exact `al092026` / Isaias / 2026 match; official issuance at most 6 hours old; no future issue time |
| NWS alerts | 60 seconds | Actual messages only; active effective/expiry windows; Mississippi first; delayed after 3 minutes |
| NOAA QCd base reflectivity capabilities | 5 minutes | Actual frame instants; latest frame at most 15 minutes old |
| NWS forecasts: Biloxi, Jackson, Tupelo, Ripley | 15 minutes | Official `updateTime` at most 24 hours old; missing measurements remain unavailable |
| Tippah News Isaias headlines | 10 minutes | Title includes Isaias; publication cannot be future-dated; dated publisher attribution |

Radar uses the official NOAA WMS `conus_bref_qcd` service, not NWS's forecast API. It preloads up to 18 actual available frames at roughly six-minute spacing, loops at 700 ms/frame, and retains the previous loop while new frames load. Failed frame/map requests show a conspicuous delayed label; fewer than two frames never masquerade as animation. Geographic bounds are identical for the Esri basemap, label layer and NOAA image and match the output aspect ratio. The official reflectivity legend, latest frame time and per-frame time remain visible. The public view offers pause/play and Mississippi-region controls. Reduced motion pauses the public radar by default. No third-party iframe is required.

NHC product URLs are discovered from the matched storm's current feed, then verified again against the storm ID. Supplementary advisory/track failures are independent of valid storm measurements. The public advisory is shown verbatim with the original NHC link; the image retains its own legend and issue time. News is attributed publisher coverage, not official measurements. Outage totals and closures are not copied from the article or invented. Satellite imagery is not included in this first implementation.

## Coastal traffic cameras

The public hub embeds FDOT’s official Panhandle camera map using the code generated by https://www.fl511.com/Map/EmbeddedMapSetup (Panhandle, Cameras). Users select a camera marker and choose Show Video when available. Snapshots are not labeled live video. Capture time is provider-owned and cannot be verified from the cross-origin viewer; the UI states it is unavailable here and directs viewers to the provider timestamp. There is no recording, proxy, stream extraction or camera freshness claim.

The public hub plays the public HLS streams referenced by MDOT’s official streamcam players for Biloxi (050303), Gulfport (050204) and Bay St. Louis (052618), discovered through the official camera list and Switch to Video control. The owner confirmed MDOT permission for Mississippi on October 9, 2026. A muted inline video starts automatically using native HLS or locally served hls.js 1.7.3. Streams are fetched directly from MDOT with public CORS support; no credentials, proxy or recording are used. Playback interruptions are labeled, retries are bounded to one per 20 seconds, and removed players release their connections. A selector uses only those reviewed player IDs. Capture time and interruptions are explicitly disclosed rather than claimed as verified fresh.

Rotating coverage suspends cameras for urgent warnings or whenever a presenter holds radar. Both broadcast routes support ?panel=cameras for a persistent camera panel, optionally &camera=050204 or &camera=052618. Official links cover MDOT’s Mississippi coastal presets and ALDOT’s Mobile/Baldwin coastal cameras. ALDOT’s explicit retransmission restriction (https://www.algotraffic.com/cameras) means ALDOT video remains link-only until the owner obtains permission. FDOT’s supported embedded map remains available in the public hub. All three MDOT streams have official-player fallback links. Playback progress is monitored, but source capture timestamps remain unavailable and the UI does not claim verified capture freshness.
