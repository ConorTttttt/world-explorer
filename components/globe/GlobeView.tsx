import {
  useRef,
  useCallback,
  useEffect,
  useMemo,
  useState,
  forwardRef,
  useImperativeHandle,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { CountryData, GeoFeature, MapProjection } from '../../shared/types';
import geoDataRaw from '../../shared/data/countries.json';
import { getCountryCode } from '../../shared/utils/geo';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import {
  GlobeTripPlace, TRANSPORT_COLORS, TRANSPORT_EMOJI,
} from '../../shared/utils/tripPath';
import { ThemeMode, darkColors, themes } from '../../theme';

/** Why the page couldn't reach the network, or null while everything loaded. */
export type GlobeOfflineReason = 'library' | 'texture' | 'borders';

interface GlobeViewProps {
  countryData: CountryData;
  mode: ThemeMode;
  /** Which renderer to show. Both stay loaded; switching is instant. */
  view: MapProjection;
  onCountryPress: (code: string, name: string) => void;
  /** A stop's pin was tapped. `index` is into the places passed to showTrip. */
  onStopPress?: (index: number, placeIndex: number) => void;
  /** "View journal" was pressed on a pin's callout. */
  onViewJournal?: (index: number, placeIndex: number) => void;
  /** Raised once per failure, so the screen can say what's degraded and why. */
  onOffline?: (reason: GlobeOfflineReason) => void;
}

export interface GlobeHandle {
  /** Animates the camera to a point. `altitude` is in globe radii. */
  flyTo: (lat: number, lng: number, altitude?: number) => void;
  /**
   * Draws a trip as marked stops joined by arcs, in travel order. A trip being
   * opened for the first time draws itself stop by stop; one that's been seen
   * before appears whole, so revisiting it isn't a wait.
   */
  showTrip: (tripId: string, places: GlobeTripPlace[], isFirstView: boolean) => void;
  /** Replays the drawing animation for the trip currently shown. */
  replayTrip: () => void;
  /** Shows the route up to and including one stop, and flies to it. */
  scrubToStop: (stopIndex: number) => void;
  /**
   * Drops thumbnails into the pins of the route already on screen, one entry
   * per stop. Sent separately from showTrip so encoding them never delays the
   * route appearing.
   */
  setStopPhotos: (photos: (string | null)[]) => void;
  /** Closes any open pin callout. */
  dismissCallout: () => void;
  /** Removes any drawn route. */
  clearTrip: () => void;
}

interface GlobePalette {
  pageBg: string;
  statusColors: { visited: string; want: string; none: string };
  hoverFill: string;
  strokeHover: string;
  strokeDefault: string;
  loadingText: string;
  routeColor: string;
  /**
   * Flat-map only. The globe gets its land from a satellite texture, so an
   * unvisited country there needs no fill of its own — `statusColors.none` is
   * fully transparent. The flat map has no texture under it, so it has to paint
   * the sea and the land itself and lay the status tint over the top.
   */
  flatOcean: string;
  flatLand: string;
  flatBorder: string;
  /**
   * The photo pins and their callout. Taken straight from the design tokens
   * rather than written out again here — these are chrome floating over the
   * map, the same glass the React Native overlays are built from.
   */
  chrome: {
    glass: string;
    glassBorder: string;
    textPrimary: string;
    textMuted: string;
    accent: string;
    /** Sits on `accent`, so it takes the dark theme's near-white either way. */
    onAccent: string;
  };
}

/**
 * Chrome colours for both themes. The pins float over satellite imagery in one
 * theme and over a pale flat map in the other, so they follow the theme rather
 * than being pinned dark like the trip hero's — but the label on the accent
 * button stays light, because the accent itself doesn't change.
 */
function getChromePalette(mode: ThemeMode): GlobePalette['chrome'] {
  const tokens = themes[mode];
  return {
    glass: tokens.glassDark,
    glassBorder: tokens.glassBorder,
    textPrimary: tokens.textPrimary,
    textMuted: tokens.textMuted,
    accent: tokens.contacts,
    onAccent: darkColors.textPrimary,
  };
}

// The globe's own dark palette is unchanged from before light mode existed.
// The light palette follows the design tokens exactly (default country stroke
// stays translucent white either way — it sits on the globe texture, not the
// page background).
function getGlobePalette(mode: ThemeMode): GlobePalette {
  if (mode === 'light') {
    return {
      pageBg: '#eef1f6',
      statusColors: {
        visited: 'rgba(16,185,129,0.32)',
        want: 'rgba(245,158,11,0.38)',
        none: 'rgba(255,255,255,0)',
      },
      hoverFill: 'rgba(59,130,246,0.15)',
      strokeHover: 'rgba(96,165,250,0.9)',
      strokeDefault: 'rgba(255,255,255,0.15)',
      loadingText: '#64748b',
      // Deeper pink than the dark-mode route: the lighter globe washes out
      // #EC4899 badly.
      routeColor: '#DB2777',
      flatOcean: '#dbe4f0',
      flatLand: 'rgba(15,23,42,0.10)',
      flatBorder: 'rgba(15,23,42,0.22)',
      chrome: getChromePalette('light'),
    };
  }
  return {
    pageBg: '#0B0F19',
    statusColors: {
      visited: 'rgba(16,185,129,0.5)',
      want: 'rgba(245,158,11,0.48)',
      none: 'rgba(255,255,255,0)',
    },
    hoverFill: 'rgba(59,130,246,0.25)',
    strokeHover: 'rgba(96,165,250,0.9)',
    strokeDefault: 'rgba(255,255,255,0.1)',
    loadingText: '#94a3b8',
    routeColor: '#EC4899',
    flatOcean: '#0d1526',
    flatLand: 'rgba(255,255,255,0.10)',
    flatBorder: 'rgba(255,255,255,0.20)',
    chrome: getChromePalette('dark'),
  };
}

// globe.gl's standalone UMD build. This is the *vanilla* library — it bundles
// Three.js and exposes window.Globe as a factory. (react-globe.gl is the React
// wrapper and needs a React global, and three's own UMD build no longer exists
// as of r160, so neither works in a plain page like this one.)
const GLOBE_JS = 'https://unpkg.com/globe.gl@2.46.1/dist/globe.gl.min.js';
const GEOJSON =
  'https://raw.githubusercontent.com/vasturiano/react-globe.gl/master/example/datasets/ne_110m_admin_0_countries.geojson';
const EARTH_TEXTURE =
  'https://raw.githubusercontent.com/vasturiano/three-globe/master/example/img/earth-blue-marble.jpg';
const EARTH_BUMP =
  'https://raw.githubusercontent.com/vasturiano/three-globe/master/example/img/earth-topology.png';

/**
 * Flag image per country, keyed by the same internal code the page identifies
 * polygons with.
 *
 * Built here rather than read off the GeoJSON's own ISO_A2 inside the page: a
 * handful of countries carry the placeholder "-99" there, and the overrides that
 * fix them live in shared/utils/flags. Going through that keeps the flag on the
 * globe the same as the flag on the country sheet the tooltip opens.
 *
 * Around 10KB, and static, so it's inlined once with the page.
 */
function buildFlagUrlMap(): Record<string, string> {
  const data = geoDataRaw as unknown as { features: GeoFeature[] };
  const out: Record<string, string> = {};

  data.features.forEach(feature => {
    const code = getCountryCode(feature);
    if (!code || out[code]) return;
    const url = getFlagUrlForCountryCode(code, 'w80');
    if (url) out[code] = url;
  });

  return out;
}

// The full globe rendered as a self-contained HTML page inside a WebView.
// We inline everything so there's no server needed. Country status data and
// the color palette are injected once here and then patched via postMessage,
// so marking a country — or flipping light/dark — never reloads the page.
// Taps come back to React Native the same way.
function buildGlobeHTML(
  initialCountryData: CountryData,
  initialPalette: GlobePalette,
  initialView: MapProjection
): string {
  const statusJSON = JSON.stringify(initialCountryData);
  const paletteJSON = JSON.stringify(initialPalette);
  const transportJSON = JSON.stringify(TRANSPORT_COLORS);
  const transportEmojiJSON = JSON.stringify(TRANSPORT_EMOJI);
  const flagJSON = JSON.stringify(buildFlagUrlMap());

  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { width:100%; height:100%; overflow:hidden; }
  #globe { width:100%; height:100%; }
  canvas { outline:none; display:block; }
  /* The flat map. Stacked over the globe rather than replacing it: both
     renderers stay alive, so switching back and forth is instant and never
     re-downloads the library or the borders. Only one is ever displayed. */
  #flat {
    position:absolute; top:0; left:0; width:100%; height:100%;
    display:none; touch-action:none;
  }
  #status {
    position:absolute; top:50%; left:0; right:0; transform:translateY(-50%);
    text-align:center; font-family:sans-serif; font-size:13px;
    padding:0 24px; line-height:1.5;
  }
  #status.error { color:#fca5a5; }

  /* Every colour below comes from the injected palette, which is built from
     theme.ts — see applyChrome(). Nothing here is a literal. */

  /* Stops ride over the globe as real DOM, not sprites, so a photo stays crisp
     at any zoom and the pin can be tapped like an ordinary element. */
  .pin-wrap {
    position:relative; width:36px; height:36px;
    pointer-events:auto; user-select:none; cursor:pointer;
  }
  .pin {
    position:absolute; inset:0; border-radius:50%; overflow:hidden;
    background:var(--glass); border:2px solid var(--glass-border);
    display:flex; align-items:center; justify-content:center;
    font-family:sans-serif; font-size:16px; line-height:1; color:var(--text);
    transition:transform 0.18s ease, border-color 0.18s ease, opacity 0.18s ease;
  }
  .pin img { width:100%; height:100%; object-fit:cover; display:block; }
  /* A leg not yet travelled is still on the map, just clearly not history. */
  .pin-wrap.future .pin { opacity:0.5; }
  .pin-wrap.current .pin { transform:scale(1.15); border-color:var(--accent); }
  /* Keeps the running order readable now the pin itself is a photo. */
  .pin-num {
    position:absolute; right:-3px; bottom:-3px;
    min-width:15px; height:15px; padding:0 3px; border-radius:8px;
    background:var(--glass); border:1px solid var(--glass-border);
    color:var(--text); font-family:sans-serif; font-size:9px; font-weight:700;
    display:flex; align-items:center; justify-content:center;
  }
  /* Two rings offset in time, so the selected stop breathes rather than blinks. */
  .pin-ring {
    position:absolute; inset:-5px; border-radius:50%;
    border:2px solid var(--accent); opacity:0; pointer-events:none;
  }
  .pin-wrap.current .pin-ring { animation:pin-pulse 1900ms ease-out infinite; }
  .pin-wrap.current .pin-ring.delayed { animation-delay:950ms; }
  @keyframes pin-pulse {
    0%   { transform:scale(0.8); opacity:0.7; }
    70%  { transform:scale(1.6); opacity:0; }
    100% { transform:scale(1.6); opacity:0; }
  }

  /* How each leg was travelled, floating over the middle of its arc. */
  .transport-pill {
    background:var(--glass); border:1px solid var(--glass-border);
    border-radius:20px; padding:3px 8px; font-size:14px; line-height:1;
    pointer-events:none; user-select:none; white-space:nowrap;
  }

  /* The mini-card a pin opens. Anchored to the stop, so it travels with the
     globe instead of floating in a corner disconnected from its pin. */
  .callout {
    position:relative; width:190px; border-radius:12px; overflow:hidden;
    background:var(--glass); border:1px solid var(--glass-border);
    font-family:sans-serif; pointer-events:auto; user-select:none;
    transform:translateY(-12px);
  }
  .callout-photo {
    width:100%; height:84px; object-fit:cover; display:block;
    background:var(--glass-border);
  }
  .callout-body { padding:9px 10px 10px; }
  .callout-title {
    display:flex; align-items:center; gap:6px;
    color:var(--text); font-size:13px; font-weight:700; line-height:1.25;
  }
  .callout-flag { width:14px; height:14px; border-radius:7px; object-fit:cover; flex:none; }
  .callout-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .callout-when { color:var(--muted); font-size:11px; margin-top:3px; }
  .callout-btn {
    display:block; width:100%; margin-top:9px; padding:7px 0;
    border:0; border-radius:8px; background:var(--accent); color:var(--on-accent);
    font-family:inherit; font-size:12px; font-weight:600; cursor:pointer;
  }
  .callout-close {
    position:absolute; top:6px; right:6px; width:22px; height:22px;
    border:0; border-radius:11px; background:var(--glass); color:var(--text);
    font-family:inherit; font-size:12px; line-height:1; cursor:pointer;
  }
</style>
</head>
<body>
<div id="globe"></div>
<canvas id="flat"></canvas>
<div id="status">Loading globe…</div>
<script>
  // Surface anything that breaks, instead of leaving a black screen behind.
  function report(message) {
    var el = document.getElementById('status');
    if (el) { el.className = 'error'; el.textContent = message; }
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'GLOBE_ERROR', message: message }));
    }
  }
  window.onerror = function(msg) { report(String(msg)); };

  // Set before the library is even asked for, so the main script can tell the
  // difference between "still loading" and "never arriving".
  window.__globeOffline = null;
  function globeOffline(reason) {
    window.__globeOffline = reason;
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'GLOBE_OFFLINE', reason: reason }));
    }
  }
</script>
<script src="${GLOBE_JS}" onerror="globeOffline('library')"></script>
<script>
(function() {
  /** False when the library never downloaded — the offline cold-launch case. */
  var hasGlobe = typeof window.Globe === 'function';
  if (!hasGlobe && !window.__globeOffline) globeOffline('library');

  var palette = ${paletteJSON};
  document.body.style.background = palette.pageBg;
  var statusEl = document.getElementById('status');
  if (statusEl) statusEl.style.color = palette.loadingText;

  /**
   * Pushes the theme's chrome tokens into CSS custom properties, so the pins
   * and the callout restyle on a theme flip without any of them being rebuilt.
   */
  function applyChrome() {
    var s = document.documentElement.style;
    s.setProperty('--glass', palette.chrome.glass);
    s.setProperty('--glass-border', palette.chrome.glassBorder);
    s.setProperty('--text', palette.chrome.textPrimary);
    s.setProperty('--muted', palette.chrome.textMuted);
    s.setProperty('--accent', palette.chrome.accent);
    s.setProperty('--on-accent', palette.chrome.onAccent);
  }
  applyChrome();

  /** Everything the page tells React Native goes through here. */
  function post(payload) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
  }

  var countryData = ${statusJSON};
  var TRANSPORT_COLORS = ${transportJSON};
  var TRANSPORT_EMOJI = ${transportEmojiJSON};
  var FLAG_URLS = ${flagJSON};
  // Just the country code, not the feature: hover changes are compared by code
  // so a pointer moving within one country does no work at all.
  var hoveredCode = null;

  /** Which renderer is on show: 'globe' or 'flat'. */
  var view = 'globe';
  /** Country borders, kept once fetched so both renderers draw the same data. */
  var features = [];

  // --- Trip path state -------------------------------------------------
  // The trip currently drawn, its per-stop state, and the handles for anything
  // in flight so a replay or a clear can cut it off mid-flight. Shared by both
  // renderers — switching view mid-trip keeps the route exactly where it was.
  var tripPlaces = [];
  var tripStates = [];
  /** -1 shows the whole route; otherwise the last stop the user scrubbed to. */
  var scrubIndex = -1;
  var animTimers = [];
  var dashRaf = null;
  /**
   * Pin thumbnails as data URIs, one slot per stop, filled in by a later
   * message. The route draws immediately with transport icons and the photos
   * drop in behind it, so a trip with twenty photos never blocks its own first
   * paint on encoding them.
   */
  var stopPhotos = [];
  /** Preloaded Image objects for the flat map, which draws to a canvas. */
  var stopImages = [];
  /** The stop whose callout is open, or -1 for none. */
  var calloutIndex = -1;

  var container = document.getElementById('globe');

  /**
   * A no-op stand-in for the globe.gl instance.
   *
   * Every globe.gl accessor is chainable and returns the instance, so a stub
   * that returns itself from any of them lets the eight hundred lines below run
   * untouched when the library never arrived. The flat map is a plain canvas
   * with no dependencies, so it still draws — which is what makes the offline
   * fallback a real map rather than an apology.
   */
  function makeGlobeStub() {
    var stub = {};
    [
      'width', 'height', 'globeImageUrl', 'bumpImageUrl', 'atmosphereColor',
      'atmosphereAltitude', 'backgroundColor', 'showGraticules',
      'polygonsTransitionDuration', 'polygonCapColor', 'polygonStrokeColor',
      'polygonAltitude', 'polygonSideColor', 'onPolygonHover', 'onPolygonClick',
      'polygonLabel', 'polygonsData', 'pointColor', 'pointAltitude', 'pointRadius',
      'pointsTransitionDuration', 'pointLabel', 'pointsData', 'arcColor', 'arcStroke',
      'arcAltitude', 'arcsTransitionDuration', 'arcDashLength', 'arcDashGap',
      'arcDashAnimateTime', 'arcsData', 'htmlElementsData', 'htmlAltitude',
      'htmlElement', 'pointOfView'
    ].forEach(function(name) {
      stub[name] = function() { return stub; };
    });
    stub.controls = function() {
      return { autoRotate: false, addEventListener: function() {} };
    };
    return stub;
  }

  var globe = hasGlobe
    ? window.Globe({ animateIn: false })(container)
    : makeGlobeStub();

  // Size explicitly to the container and keep it in sync — the default sizing
  // is window-based and can leave the canvas at the wrong dimensions.
  function resize() {
    globe.width(container.clientWidth).height(container.clientHeight);
  }
  resize();
  window.addEventListener('resize', resize);

  globe
    .globeImageUrl('${EARTH_TEXTURE}')
    .bumpImageUrl('${EARTH_BUMP}')
    .atmosphereColor('#3b82f6')
    .atmosphereAltitude(0.18)
    .backgroundColor('rgba(0,0,0,0)')
    .showGraticules(false)
    // Polygon updates apply instantly. The default animates them over about a
    // second, which meant the shape under your finger was still moving while
    // you tapped it.
    .polygonsTransitionDuration(0)
    .polygonCapColor(function(f) {
      if (hoveredCode && getCode(f) === hoveredCode) return palette.hoverFill;
      var status = countryData[getCode(f)] || 'none';
      return palette.statusColors[status];
    })
    .polygonStrokeColor(function(f) {
      if (hoveredCode && getCode(f) === hoveredCode) return palette.strokeHover;
      return palette.strokeDefault;
    })
    // Height depends only on status, never on hover. Raising the hovered
    // country moved the tap target out from under the finger that was
    // selecting it, which is what made countries hard to tap.
    .polygonAltitude(function(f) {
      var status = countryData[getCode(f)] || 'none';
      return status === 'none' ? 0 : 0.012;
    })
    .polygonSideColor(function() { return 'rgba(0,0,0,0.3)'; })
    .onPolygonHover(function(f) {
      var next = f ? getCode(f) : null;
      // A pointer moving inside one country fires this continuously; without
      // the guard each event re-evaluated all 177 polygons.
      if (next === hoveredCode) return;
      hoveredCode = next;
      refreshPolygons();
    })
    .onPolygonClick(function(f) {
      if (!f) return;
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'COUNTRY_PRESS',
        code: getCode(f),
        name: f.properties.ADMIN || f.properties.NAME || ''
      }));
    })
    .polygonLabel(function(f) {
      var code = getCode(f);
      var name = f.properties.ADMIN || f.properties.NAME || '';
      var status = countryData[code] || 'none';
      var label = status === 'visited' ? '✅ Visited' : status === 'want' ? '⭐ Want to go' : '○ Not visited';
      var flag = FLAG_URLS[code];
      var c = palette.chrome;

      // Built as a string each time it's asked for, so it picks up the current
      // palette — a theme flip restyles it on the next tap without the layer
      // having to be rebuilt.
      return '<div style="display:flex;align-items:center;gap:9px;'
        + 'background:' + c.glass + ';padding:8px 12px;border-radius:10px;'
        + 'border:1px solid ' + c.glassBorder + ';font-family:sans-serif">'
        // Flags are 4:3, so the circle crops rather than squashing them.
        + (flag
          ? '<img src="' + flag + '" alt="" style="width:26px;height:26px;border-radius:13px;'
            + 'object-fit:cover;flex:none"/>'
          : '')
        + '<div>'
        + '<strong style="color:' + c.textPrimary + ';font-size:14px">' + name + '</strong><br/>'
        + '<span style="color:' + c.textMuted + ';font-size:12px">' + label + '</span>'
        + '</div></div>';
    });

  // Trip route overlay: a marker per stop, joined by arcs in travel order, with
  // a numbered badge over each stop. Every layer stays empty until a trip is
  // pushed in. Styling is carried on the data rather than set globally, because
  // one route mixes travelled and not-yet-travelled legs.
  globe
    .pointColor(function(d) { return d.color; })
    // Visited countries are already raised to 0.012, so a stop marker has to
    // stand clear of that to read as a marker rather than a smudge.
    .pointAltitude(function(d) { return d.altitude; })
    .pointRadius(function(d) { return d.radius; })
    .pointsTransitionDuration(0)
    .pointLabel(function(d) {
      // The inner disc of a hollow future marker is scenery, not a target.
      if (!d.label) return '';
      return '<div style="background:rgba(13,21,32,0.92);padding:6px 10px;border-radius:8px;'
        + 'border:1px solid rgba(255,255,255,0.18);font-family:sans-serif;color:#f8fafc;font-size:12px">'
        + (d.index + 1) + '. ' + d.label
        + '</div>';
    })
    .arcColor(function(d) { return d.color; })
    // Heavy enough that a route reads as a drawn line at the zoom a whole trip
    // is framed at. At 0.5 it thinned into the texture on anything but a
    // close-up, which made short hops all but invisible.
    .arcStroke(function(d) { return d.stroke; })
    // Height per leg rather than one auto-scale for all of them: a flight
    // belongs up in the air and a train belongs on the ground. See arcAltitude.
    .arcAltitude(function(d) { return d.altitude; })
    .arcsTransitionDuration(0)
    .arcDashLength(function(d) { return d.dashLength; })
    .arcDashGap(function(d) { return d.dashGap; })
    // Every leg animates, travelled or not: the dash runs start to end, which
    // is what tells you which way round the trip was travelled.
    .arcDashAnimateTime(function(d) { return d.dashAnimate; })
    // One layer carrying three kinds of overlay — the photo pins, the transport
    // pills and the open callout — since globe.gl offers a single HTML layer.
    // They ride at different heights, so the altitude is per-datum too.
    .htmlElementsData([])
    .htmlAltitude(function(d) { return d.altitude; })
    .htmlElement(function(d) {
      if (d.kind === 'icon') return buildTransportPill(d);
      if (d.kind === 'callout') return buildCallout(d);
      return buildPin(d);
    });

  function buildTransportPill(d) {
    var el = document.createElement('div');
    el.className = 'transport-pill';
    el.textContent = d.emoji;
    return el;
  }

  /**
   * A stop as a photo pin: its own first photo when there is one, and the
   * transport that got you there when there isn't. The selected stop wears a
   * pair of pulsing rings.
   */
  function buildPin(d) {
    var wrap = document.createElement('div');
    wrap.className = 'pin-wrap' + (d.isCurrent ? ' current' : '') + (d.isFuture ? ' future' : '');

    var ringA = document.createElement('div');
    ringA.className = 'pin-ring';
    var ringB = document.createElement('div');
    ringB.className = 'pin-ring delayed';
    wrap.appendChild(ringA);
    wrap.appendChild(ringB);

    var pin = document.createElement('div');
    pin.className = 'pin';

    if (d.photo) {
      var img = document.createElement('img');
      img.src = d.photo;
      // A thumbnail that won't decode leaves the pin blank; drop back to the
      // icon rather than showing a hole where the photo should be.
      img.onerror = function() {
        if (img.parentNode) img.parentNode.removeChild(img);
        pin.textContent = d.emoji;
      };
      pin.appendChild(img);
    } else {
      pin.textContent = d.emoji;
    }

    wrap.appendChild(pin);

    var num = document.createElement('div');
    num.className = 'pin-num';
    num.textContent = String(d.number);
    wrap.appendChild(num);

    wrap.addEventListener('click', function(e) {
      e.stopPropagation();
      openCallout(d.index);
      post({ type: 'STOP_PRESS', index: d.index, placeIndex: d.placeIndex });
    });

    return wrap;
  }

  function buildCallout(d) {
    var card = document.createElement('div');
    card.className = 'callout';

    if (d.photo) {
      var img = document.createElement('img');
      img.className = 'callout-photo';
      img.src = d.photo;
      img.onerror = function() {
        if (img.parentNode) img.parentNode.removeChild(img);
      };
      card.appendChild(img);
    }

    var body = document.createElement('div');
    body.className = 'callout-body';

    var title = document.createElement('div');
    title.className = 'callout-title';
    if (d.flagUrl) {
      var flag = document.createElement('img');
      flag.className = 'callout-flag';
      flag.src = d.flagUrl;
      flag.onerror = function() {
        if (flag.parentNode) flag.parentNode.removeChild(flag);
      };
      title.appendChild(flag);
    }
    var name = document.createElement('span');
    name.className = 'callout-name';
    name.textContent = d.label;
    title.appendChild(name);
    body.appendChild(title);

    var when = document.createElement('div');
    when.className = 'callout-when';
    // Falls back to the country, so the line is never left empty on an
    // undated stop.
    when.textContent = d.when || d.countryName || '';
    body.appendChild(when);

    var btn = document.createElement('button');
    btn.className = 'callout-btn';
    btn.textContent = 'View journal';
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      post({ type: 'VIEW_JOURNAL', index: d.index, placeIndex: d.placeIndex });
    });
    body.appendChild(btn);

    card.appendChild(body);

    var close = document.createElement('button');
    close.className = 'callout-close';
    close.textContent = '✕';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', function(e) {
      e.stopPropagation();
      closeCallout();
    });
    card.appendChild(close);

    return card;
  }

  // Gentle idle spin via the built-in orbit controls, which stops cleanly the
  // moment the user grabs the globe.
  var controls = globe.controls();
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.35;
  controls.addEventListener('start', function() { controls.autoRotate = false; });

  /**
   * The land texture is a remote image, so offline it silently never arrives
   * and the globe renders as a black ball. Probing it first means we can drop
   * to a plain coloured sphere instead — recognisably a globe, just without
   * the satellite imagery.
   */
  if (hasGlobe) {
    var probe = new Image();
    probe.onerror = function() {
      globeOffline('texture');
      try {
        globe.globeImageUrl(null).bumpImageUrl(null);
        var material = globe.globeMaterial && globe.globeMaterial();
        if (material && material.color && material.color.set) {
          material.color.set(palette.flatOcean);
        }
      } catch (e) {}
    };
    probe.src = '${EARTH_TEXTURE}';
  }

  fetch('${GEOJSON}')
    .then(function(r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function(data) {
      features = data.features;
      globe.polygonsData(features);
      if (statusEl) statusEl.remove();
      // The flat map may already be the one on screen — it has nothing to draw
      // until the borders land.
      if (view === 'flat') drawFlat();
    })
    .catch(function() {
      // The app ships the same borders for its flags and analytics. Ask for
      // them rather than leaving an empty ocean; they aren't injected up front
      // because they're half a megabyte nobody online ever needs.
      if (statusEl) statusEl.textContent = 'Offline — loading stored borders…';
      globeOffline('borders');
      post({ type: 'NEED_BORDERS' });
    });

  document.addEventListener('message', handleRNMessage);
  window.addEventListener('message', handleRNMessage);

  function handleRNMessage(e) {
    try {
      var msg = JSON.parse(e.data);
      if (msg.type === 'UPDATE_DATA') {
        countryData = msg.countryData;
        refreshPolygons();
        drawFlat();
      }
      if (msg.type === 'THEME_CHANGE') {
        palette = msg.palette;
        document.body.style.background = palette.pageBg;
        if (statusEl) statusEl.style.color = palette.loadingText;
        applyChrome();
        refreshPolygons();
        refreshRoute();
        drawFlat();
      }
      if (msg.type === 'SET_STOP_PHOTOS') {
        setStopPhotos(msg.photos || []);
      }
      if (msg.type === 'SET_BORDERS') {
        // The offline path: the app's own copy of the borders, sent because the
        // remote fetch couldn't be made.
        if (!features.length && msg.features && msg.features.length) {
          features = msg.features;
          globe.polygonsData(features);
          if (statusEl && statusEl.parentNode) statusEl.remove();
          drawFlat();
        }
      }
      if (msg.type === 'DISMISS_CALLOUT') {
        closeCallout();
      }
      if (msg.type === 'SET_VIEW') {
        setView(msg.view);
      }
      if (msg.type === 'SHOW_TRIP') {
        showTrip(msg);
      }
      if (msg.type === 'REPLAY_TRIP') {
        if (!tripPlaces.length) return;
        if (view === 'flat') animateFlatTrip(800);
        else animateTrip(tripPlaces, 2200);
      }
      if (msg.type === 'SCRUB_TO_STOP') {
        scrubTo(msg.stopIndex);
      }
      if (msg.type === 'CLEAR_TRIP') {
        clearTrip();
      }
      if (msg.type === 'FLY_TO') {
        if (view === 'flat') {
          centreFlat(msg.lat, msg.lng, msg.altitude || 1.8);
          return;
        }
        // Idle spin would drag the camera off-target mid-flight.
        controls.autoRotate = false;
        globe.pointOfView({ lat: msg.lat, lng: msg.lng, altitude: msg.altitude || 1.8 }, 1200);
      }
    } catch (err) {}
  }

  // --- Route styling ---------------------------------------------------

  function transportColor(mode) {
    return TRANSPORT_COLORS[mode || ''] || TRANSPORT_COLORS.other;
  }

  function transportEmoji(mode) {
    return TRANSPORT_EMOJI[mode || ''] || TRANSPORT_EMOJI.other;
  }

  /** The same colour at 30% alpha, for a leg that hasn't been travelled yet. */
  function fadeColor(rgba) {
    var inner = rgba.substring(rgba.indexOf('(') + 1, rgba.lastIndexOf(')'));
    var parts = inner.split(',');
    return 'rgba(' + parts[0] + ',' + parts[1] + ',' + parts[2] + ',0.3)';
  }

  function todayStr() {
    var d = new Date();
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    if (m.length < 2) m = '0' + m;
    if (day.length < 2) day = '0' + day;
    return d.getFullYear() + '-' + m + '-' + day;
  }

  /**
   * Where each stop sits relative to today. Mirrors getStopStates in
   * shared/utils/tripPath.ts — the two have to agree, since that one drives the
   * scrubber showing the same route.
   */
  function computeStates(places) {
    var today = todayStr();
    var hasDates = false;
    var lastDate = null;
    var currentIndex = -1;

    places.forEach(function(p, i) {
      if (!p.date) return;
      hasDates = true;
      if (!lastDate || p.date > lastDate) lastDate = p.date;
      if (p.date <= today) currentIndex = i;
    });

    function all(state) {
      return places.map(function() { return state; });
    }

    if (!hasDates) return all('completed');
    // The last dated stop is behind us, so the whole route is history.
    if (lastDate && today > lastDate) return all('completed');
    if (currentIndex === -1) return all('future');

    return places.map(function(_, i) {
      if (i < currentIndex) return 'completed';
      if (i === currentIndex) return 'current';
      return 'future';
    });
  }

  /** Modes that travel on the ground, and so should hug it. */
  var GROUND_MODES = { train: 1, bus: 1, car: 1, bike: 1, walk: 1 };

  /**
   * How high a leg arcs, in globe radii.
   *
   * The mode sets the character and the distance sets the scale: a railway
   * stays down on the terrain however far it runs, a ferry lifts a little off
   * the sea, and a flight climbs into a real flight path — enough that a
   * long-haul leg reads as crossing the world rather than scraping it.
   */
  function arcAltitude(from, to, mode) {
    var spread = angularDistance(from, to) / 180;
    if (GROUND_MODES[mode]) return Math.min(0.05, 0.006 + spread * 0.06);
    if (mode === 'boat') return Math.min(0.14, 0.02 + spread * 0.16);
    return Math.min(0.5, 0.07 + spread * 0.62);
  }

  /** The leg arriving at stop i, coloured by how that stop was reached. */
  function buildArc(i, state) {
    var from = tripPlaces[i - 1];
    var to = tripPlaces[i];
    if (!from || !to) return null;
    // Consecutive stops can share coordinates — two cities in one country both
    // fall back to that country's centroid. A zero-length arc renders as a
    // speck at the surface, so skip it.
    if (from.lat === to.lat && from.lng === to.lng) return null;

    var base = transportColor(to.transportMode);
    var future = state === 'future';

    return {
      startLat: from.lat, startLng: from.lng,
      endLat: to.lat, endLng: to.lng,
      altitude: arcAltitude(from, to, to.transportMode),
      color: future ? fadeColor(base) : base,
      // A leg still to come is drawn a shade finer than one already travelled,
      // so what actually happened carries the most weight on the globe.
      stroke: future ? 0.75 : 1.1,
      // A travelled leg keeps a near-solid line with one gap running along it;
      // a leg still to come is openly dashed. Both animate start to end, which
      // is what shows which way round the trip goes.
      dashLength: future ? 0.4 : 0.92,
      dashGap: future ? 0.6 : 0.08,
      dashAnimate: future ? 2500 : 4000,
      index: i
    };
  }

  /**
   * The anchor under a stop's pin: a small disc on the surface, tying the
   * floating photo to the ground beneath it.
   *
   * It used to carry the whole marker — a white puck, or a hollow ring for a
   * leg still to come. The pin says all of that now, and in more detail, so
   * this is back to being the tack it holds it on with.
   */
  function markerPoints(i, state) {
    var p = tripPlaces[i];
    return [{
      lat: p.lat, lng: p.lng, label: p.label, index: i,
      color: transportColor(p.transportMode),
      radius: state === 'current' ? 0.28 : 0.2,
      altitude: 0.05,
      isCurrent: state === 'current'
    }];
  }

  /** The photo pin that sits over a stop. */
  function stopPin(i, state) {
    var p = tripPlaces[i];
    return {
      kind: 'pin',
      lat: p.lat, lng: p.lng,
      altitude: 0.07,
      index: i,
      placeIndex: typeof p.placeIndex === 'number' ? p.placeIndex : i,
      number: i + 1,
      label: p.label,
      photo: stopPhotos[i] || null,
      emoji: transportEmoji(p.transportMode),
      isCurrent: state === 'current',
      isFuture: state === 'future'
    };
  }

  /** The mini-card for the stop whose pin was tapped. */
  function stopCallout(i) {
    var p = tripPlaces[i];
    return {
      kind: 'callout',
      lat: p.lat, lng: p.lng,
      // Well above the pin, so the card hangs over the globe rather than
      // sitting on the surface where the pin already is.
      altitude: 0.34,
      index: i,
      placeIndex: typeof p.placeIndex === 'number' ? p.placeIndex : i,
      label: p.label,
      countryName: p.countryName || '',
      flagUrl: p.flagUrl || null,
      when: p.when || '',
      photo: stopPhotos[i] || null
    };
  }

  /**
   * Drops the thumbnails in behind an already-drawn route. Only the HTML layer
   * is rebuilt — the arcs and the camera are untouched, so photos arriving
   * mid-animation never interrupt it.
   */
  function setStopPhotos(photos) {
    stopPhotos = photos;

    // The flat map draws to a canvas, so it needs decoded images rather than
    // URIs. Decoding starts now and each one redraws as it lands.
    stopImages = photos.map(function(src) {
      if (!src) return null;
      var img = new Image();
      img.onload = function() { if (view === 'flat') drawFlat(); };
      img.src = src;
      return img;
    });

    if (tripPlaces.length) refreshRoute();
    drawFlat();
  }

  function openCallout(i) {
    if (i < 0 || i >= tripPlaces.length) return;
    calloutIndex = i;
    refreshRoute();
  }

  function closeCallout() {
    if (calloutIndex === -1) return;
    calloutIndex = -1;
    refreshRoute();
  }

  /**
   * The transport pill for the leg arriving at stop i: parked over the middle
   * of the arc and lifted well clear of it, so it reads as floating above the
   * route rather than sitting on the line.
   */
  function legIcon(i) {
    var from = tripPlaces[i - 1];
    var to = tripPlaces[i];
    if (!from || !to) return null;
    // Co-located stops draw no arc, so there's nothing to badge.
    if (from.lat === to.lat && from.lng === to.lng) return null;

    var mid = arcMidpoint(from.lat, from.lng, to.lat, to.lng);
    return {
      kind: 'icon',
      lat: mid.lat, lng: mid.lng,
      altitude: 0.35,
      emoji: transportEmoji(to.transportMode)
    };
  }

  /**
   * Draws the route up to and including the limit stop (the whole thing when
   * that's omitted).
   * Scrubbed routes render as travelled all the way to the head, which then
   * takes the current styling whatever the calendar says.
   */
  function renderRoute(limit) {
    if (!tripPlaces.length) { clearLayers(); return; }

    var scrubbed = typeof limit === 'number' && limit >= 0;
    var last = scrubbed ? Math.min(limit, tripPlaces.length - 1) : tripPlaces.length - 1;

    var arcs = [];
    var points = [];
    var html = [];
    var hasCurrent = false;

    for (var i = 0; i <= last; i++) {
      var state = scrubbed
        ? (i === last ? 'current' : 'completed')
        : tripStates[i];

      if (i > 0) {
        var arc = buildArc(i, scrubbed ? 'completed' : (tripStates[i] === 'future' ? 'future' : 'completed'));
        if (arc) arcs.push(arc);
        var icon = legIcon(i);
        if (icon) html.push(icon);
      }

      points = points.concat(markerPoints(i, state));
      html.push(stopPin(i, state));
      if (state === 'current') hasCurrent = true;
    }

    // Last, so it stacks over the pins rather than under them. A callout for a
    // stop that's since fallen off the end of a scrub is dropped.
    if (calloutIndex >= 0 && calloutIndex <= last) html.push(stopCallout(calloutIndex));
    else if (calloutIndex > last) calloutIndex = -1;

    globe.arcsData(arcs);
    globe.pointsData(points);
    globe.htmlElementsData(html);

    if (hasCurrent) startPulse(); else stopPulse();
  }

  function clearLayers() {
    globe.arcsData([]);
    globe.pointsData([]);
    globe.htmlElementsData([]);
  }

  // --- Pulse for the current stop --------------------------------------
  // The selected stop breathes through the rings on its pin, which is pure CSS
  // and so runs on the compositor. It used to be a setInterval retracing every
  // point through WebGL twice a second, which is exactly the sort of work that
  // makes a globe stutter while you're dragging it.

  function startPulse() {}
  function stopPulse() {}

  // --- Animated drawing -------------------------------------------------

  function timeout(fn, ms) {
    var id = setTimeout(fn, ms);
    animTimers.push(id);
    return id;
  }

  function cancelAnimation() {
    animTimers.forEach(clearTimeout);
    animTimers = [];
    if (dashRaf) { cancelAnimationFrame(dashRaf); dashRaf = null; }
  }

  var DEG = Math.PI / 180;

  /**
   * Great-circle midpoint — the point the arc actually passes over, which is
   * both where the transport pill belongs and where the camera should sit while
   * a leg draws. Averaging the raw degrees instead would drift off the arc at
   * high latitudes and jump the wrong way across the antimeridian.
   */
  function arcMidpoint(lat1, lng1, lat2, lng2) {
    var dLng = (lng2 - lng1) * DEG;
    var lat1r = lat1 * DEG;
    var lat2r = lat2 * DEG;
    var lng1r = lng1 * DEG;
    var Bx = Math.cos(lat2r) * Math.cos(dLng);
    var By = Math.cos(lat2r) * Math.sin(dLng);
    var latM = Math.atan2(
      Math.sin(lat1r) + Math.sin(lat2r),
      Math.sqrt((Math.cos(lat1r) + Bx) * (Math.cos(lat1r) + Bx) + By * By)
    );
    var lngM = lng1r + Math.atan2(By, Math.cos(lat1r) + Bx);
    return { lat: latM / DEG, lng: lngM / DEG };
  }

  /**
   * The point a fraction f of the way along the great circle from (lat1,
   * lng1) to (lat2,lng2) — f=0 is the start, f=1 the end, f=0.5 the same
   * point arcMidpoint gives. This is the ground track a globe.gl arc actually
   * follows, so walking a marker along it at increasing f is what makes the
   * marker ride the drawn line instead of drifting off to one side of it.
   */
  function arcPointAt(lat1, lng1, lat2, lng2, f) {
    var lat1r = lat1 * DEG, lng1r = lng1 * DEG;
    var lat2r = lat2 * DEG, lng2r = lng2 * DEG;
    var d = Math.acos(Math.min(1, Math.max(-1,
      Math.sin(lat1r) * Math.sin(lat2r) +
      Math.cos(lat1r) * Math.cos(lat2r) * Math.cos(lng2r - lng1r)
    )));
    // Coincident points have no bearing to interpolate along.
    if (d === 0) return { lat: lat1, lng: lng1 };

    var A = Math.sin((1 - f) * d) / Math.sin(d);
    var B = Math.sin(f * d) / Math.sin(d);
    var x = A * Math.cos(lat1r) * Math.cos(lng1r) + B * Math.cos(lat2r) * Math.cos(lng2r);
    var y = A * Math.cos(lat1r) * Math.sin(lng1r) + B * Math.cos(lat2r) * Math.sin(lng2r);
    var z = A * Math.sin(lat1r) + B * Math.sin(lat2r);
    return {
      lat: Math.atan2(z, Math.sqrt(x * x + y * y)) / DEG,
      lng: Math.atan2(y, x) / DEG
    };
  }

  /**
   * Mean position, averaged as unit vectors rather than raw degrees — the same
   * reasoning as getPointsCentroid in shared/utils/geo. A trip crossing the
   * antimeridian averages to +170 and -120, which in plain arithmetic lands in
   * the middle of Africa.
   */
  function centroid(places) {
    var x = 0, y = 0, z = 0;
    places.forEach(function(p) {
      var lat = p.lat * DEG, lng = p.lng * DEG;
      x += Math.cos(lat) * Math.cos(lng);
      y += Math.cos(lat) * Math.sin(lng);
      z += Math.sin(lat);
    });
    x /= places.length; y /= places.length; z /= places.length;

    var hyp = Math.sqrt(x * x + y * y);
    // Points spread evenly enough to cancel out have no mean direction.
    if (hyp < 1e-9 && Math.abs(z) < 1e-9) return places[0];
    return { lat: Math.atan2(z, hyp) / DEG, lng: Math.atan2(y, x) / DEG };
  }

  /** Great-circle separation between two points, in degrees. */
  function angularDistance(a, b) {
    var lat1 = a.lat * DEG, lat2 = b.lat * DEG;
    var cos = Math.sin(lat1) * Math.sin(lat2)
      + Math.cos(lat1) * Math.cos(lat2) * Math.cos((a.lng - b.lng) * DEG);
    return Math.acos(Math.min(1, Math.max(-1, cos))) / DEG;
  }

  /**
   * How high to ride over one leg. Same shape as getFitAltitude in
   * shared/utils/geo but bottoming out far lower: the draw-through should feel
   * like flying the route, so a short hop gets right down onto the surface and
   * only a long-haul leg buys the height it needs to keep both ends in shot.
   */
  function legAltitude(a, b) {
    return Math.min(2.2, Math.max(0.55, 0.55 + angularDistance(a, b) / 2 / 50));
  }

  /** Height that frames the whole route, for the closing shot. */
  function routeAltitude(places, centre) {
    var spread = 0;
    places.forEach(function(p) {
      spread = Math.max(spread, angularDistance(p, centre));
    });
    return Math.min(2.5, Math.max(1.2, 1.2 + spread / 50));
  }

  /** Draws the route leg by leg, walking the camera along it as it goes. */
  function animateTrip(places, speedMs) {
    cancelAnimation();
    stopPulse();
    scrubIndex = -1;
    clearLayers();
    controls.autoRotate = false;

    if (!places.length) return;

    var arcs = [];
    var points = [];
    var html = [];

    // Beat before a leg's travel starts: long enough to read as "arrived and
    // looking at where we're headed from" before it sets off.
    var FOCUS_MS = 700;

    // Everything drawn during the run reads as travelled — the animation is the
    // journey being made, not a forecast. The real past/future styling lands
    // once it finishes.
    function showStop(i) {
      points = points.concat(markerPoints(i, 'completed'));
      html.push(stopPin(i, 'completed'));
      globe.pointsData(points.slice());
      globe.htmlElementsData(html.slice());
    }

    // Stop 1 lands before anything else moves, so there's a fixed point to
    // follow the route out from rather than an empty globe for the first
    // second and a half.
    showStop(0);

    // Open in close on where the trip started, rather than looking down at the
    // hemisphere it happens to be on.
    globe.pointOfView({ lat: places[0].lat, lng: places[0].lng, altitude: 0.9 }, 1000);

    timeout(function() { drawLeg(1); }, 600);

    function drawLeg(i) {
      if (i >= places.length) {
        // Pull back only as far as this route actually needs. A flat 2.5 would
        // leave a couple of stops in one country as a speck after all that.
        var c = centroid(places);
        globe.pointOfView(
          { lat: c.lat, lng: c.lng, altitude: routeAltitude(places, c) },
          1200
        );
        // Settle into the real past/future styling once the story's been told:
        // legs still to come go back to being dashed ghosts.
        timeout(function() { renderRoute(); }, 1200);
        return;
      }

      var from = places[i - 1];
      var to = places[i];
      var altitude = legAltitude(from, to);
      var arc = buildArc(i, 'completed');

      // Land on A and hold there for a beat before the leg starts moving —
      // the "arrived, looking at where we're headed from" pause the travel
      // motion plays off. Even when the camera is already close (it should
      // be, from the previous leg's tracking landing on this same point),
      // the beat still gives the eye a fixed moment to register the stop.
      globe.pointOfView({ lat: from.lat, lng: from.lng, altitude: altitude }, FOCUS_MS);

      if (!arc) {
        // Stops sharing coordinates have no leg to draw; just land on them.
        timeout(function() {
          showStop(i);
          timeout(function() { drawLeg(i + 1); }, speedMs);
        }, FOCUS_MS);
        return;
      }

      arc.dashLength = 0.01;
      arc.dashGap = 1;
      arc.dashAnimate = 0;
      // three-globe anchors a dash pattern to the arc's own *end* coordinate,
      // not its start — growing dashLength from a speck while shrinking
      // dashGap the way this reveal does draws outward from endLat/endLng
      // backwards, not forwards from startLat/startLng. Swapping which
      // geographic point is which on this one animating copy is what makes
      // the reveal fill from A towards B instead of B towards A; it has no
      // lasting effect since dashLength reaches 1 (fully solid, direction no
      // longer visible) by the time this copy is replaced by renderRoute's
      // correctly-oriented one at the end of the whole trip animation.
      var swapLat = arc.startLat, swapLng = arc.startLng;
      arc.startLat = arc.endLat; arc.startLng = arc.endLng;
      arc.endLat = swapLat; arc.endLng = swapLng;
      arcs.push(arc);

      // The icon starts pinned to A and is walked to B frame by frame in
      // animateLeg below, alongside the line growing and the camera tracking
      // it — a single moving object tells the "how" of the leg, rather than
      // a badge that's already waiting at the midpoint before anything moves.
      var iconEntry = {
        kind: 'icon',
        lat: from.lat, lng: from.lng,
        altitude: 0.35,
        emoji: transportEmoji(to.transportMode)
      };
      html.push(iconEntry);
      globe.arcsData(arcs.slice());
      globe.htmlElementsData(html.slice());

      timeout(function() {
        animateLeg(arc, from, to, iconEntry, altitude, speedMs, function() {
          showStop(i);
          timeout(function() { drawLeg(i + 1); }, 400);
        });
      }, FOCUS_MS);
    }

    /**
     * Walks one leg: the dash grows from a speck to the full line, the
     * transport icon rides the same great-circle path the line follows, and
     * the camera stays centred on wherever the icon currently is — the leg
     * reads as being flown from A to B, not just revealed in place.
     */
    function animateLeg(arc, from, to, iconEntry, altitude, duration, done) {
      var start = null;
      function frame(ts) {
        if (start === null) start = ts;
        var t = Math.min(1, (ts - start) / duration);

        arc.dashLength = 0.01 + t * 0.99;
        arc.dashGap = 1 - t;
        globe.arcDashLength(globe.arcDashLength());
        globe.arcDashGap(globe.arcDashGap());

        var tip = arcPointAt(from.lat, from.lng, to.lat, to.lng, t);
        iconEntry.lat = tip.lat;
        iconEntry.lng = tip.lng;
        globe.htmlElementsData(html.slice());
        // Zero-duration: the camera is set directly to this frame's position
        // rather than eased toward it, so it tracks the icon exactly instead
        // of trailing behind on its own transition curve.
        globe.pointOfView({ lat: tip.lat, lng: tip.lng, altitude: altitude }, 0);

        if (t < 1) {
          dashRaf = requestAnimationFrame(frame);
        } else {
          dashRaf = null;
          if (done) done();
        }
      }
      dashRaf = requestAnimationFrame(frame);
    }
  }

  // --- Flat map ---------------------------------------------------------
  // An equirectangular projection drawn straight to a 2D canvas. No library:
  // the maths is two divisions, and the same GeoJSON the globe uses draws as
  // filled paths. That keeps one page, one copy of the borders, and one set of
  // status colours across both views.

  var flatCanvas = document.getElementById('flat');
  var fctx = flatCanvas.getContext('2d');

  /** Pan is in CSS pixels; zoom 1 fits the whole world to the canvas width. */
  var flat = { zoom: 1, panX: 0, panY: 0 };
  /** Pinching out to 1 still shows the whole world, letterboxed — see frameFlat. */
  var MIN_ZOOM = 1;
  var MAX_ZOOM = 8;
  /** False until the flat map has been given its opening framing. */
  var flatFramed = false;

  /** Stops drawn during a replay, or -1 for "draw the whole route". */
  var flatAnimLimit = -1;

  function flatSize() {
    var W = flatCanvas.clientWidth;
    var H = flatCanvas.clientHeight;
    var mapW = W * flat.zoom;
    return { W: W, H: H, mapW: mapW, mapH: mapW / 2 };
  }

  function projectFlat(lat, lng) {
    var m = flatSize();
    return {
      x: (lng + 180) / 360 * m.mapW + flat.panX,
      y: (90 - lat) / 180 * m.mapH + flat.panY
    };
  }

  /**
   * Keeps the map inside the frame: centred on an axis it doesn't fill, and
   * pinned to its own edges on one it overflows. Without this the world can be
   * flicked off into empty space with no way back.
   */
  function clampFlat() {
    var m = flatSize();
    flat.panX = m.mapW <= m.W
      ? (m.W - m.mapW) / 2
      : Math.min(0, Math.max(m.W - m.mapW, flat.panX));
    flat.panY = m.mapH <= m.H
      ? (m.H - m.mapH) / 2
      : Math.min(0, Math.max(m.H - m.mapH, flat.panY));
  }

  /**
   * The zoom at which the map is exactly as tall as the canvas.
   *
   * An equirectangular world is twice as wide as it is tall, so fitting its
   * width to a portrait screen leaves the map a thin band with empty ocean
   * above and below it. mapH is mapW/2 and mapW is W×zoom, so the two meet at
   * 2H/W — around 4× on a phone, which is where the flat map now opens.
   */
  function verticalFillZoom() {
    var W = flatCanvas.clientWidth;
    var H = flatCanvas.clientHeight;
    if (!W || !H) return MIN_ZOOM;
    return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, (2 * H) / W));
  }

  /** The opening shot: the full height of the world, centred on the meridian. */
  function frameFlat() {
    flat.zoom = verticalFillZoom();
    var m = flatSize();
    flat.panX = (m.W - m.mapW) / 2;
    flat.panY = (m.H - m.mapH) / 2;
    clampFlat();
    flatFramed = true;
  }

  function resizeFlat() {
    var ratio = window.devicePixelRatio || 1;
    flatCanvas.width = flatCanvas.clientWidth * ratio;
    flatCanvas.height = flatCanvas.clientHeight * ratio;
    // Framed on the first sizing, when the canvas finally has dimensions to
    // work from. After that it's the user's view to pan and pinch.
    if (!flatFramed) frameFlat();
    else clampFlat();
  }

  /** Puts the canvas into CSS-pixel coordinates, whatever the screen density. */
  function useCssPixels() {
    var ratio = window.devicePixelRatio || 1;
    fctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function eachRing(geometry, fn) {
    if (!geometry) return;
    if (geometry.type === 'Polygon') {
      geometry.coordinates.forEach(fn);
    } else if (geometry.type === 'MultiPolygon') {
      geometry.coordinates.forEach(function(polygon) { polygon.forEach(fn); });
    }
  }

  /**
   * Traces one ring, breaking the path wherever consecutive points jump more
   * than 180° of longitude. Those jumps are the antimeridian: drawn straight
   * through, Russia and Fiji smear a band right across the map.
   */
  function traceRing(ring) {
    var prevLng = null;
    var started = false;

    for (var i = 0; i < ring.length; i++) {
      var lng = ring[i][0];
      var lat = ring[i][1];
      var p = projectFlat(lat, lng);

      if (!started || Math.abs(lng - prevLng) > 180) {
        fctx.moveTo(p.x, p.y);
        started = true;
      } else {
        fctx.lineTo(p.x, p.y);
      }
      prevLng = lng;
    }
  }

  function traceFeature(f) {
    fctx.beginPath();
    eachRing(f.geometry, traceRing);
  }

  function drawFlatCountries() {
    fctx.lineWidth = 0.6;
    fctx.strokeStyle = palette.flatBorder;

    for (var i = 0; i < features.length; i++) {
      var f = features[i];
      var status = countryData[getCode(f)] || 'none';

      traceFeature(f);
      // Land first, then the status tint over it — the status colours are
      // translucent, exactly as they are over the globe's texture.
      fctx.fillStyle = palette.flatLand;
      fctx.fill('evenodd');
      if (status !== 'none') {
        fctx.fillStyle = palette.statusColors[status];
        fctx.fill('evenodd');
      }
      fctx.stroke();
    }
  }

  // --- Flat route -------------------------------------------------------

  /**
   * Points along the great circle between two stops. The globe draws real arcs,
   * so the flat map follows the same path rather than a straight line — which
   * is also the honest picture of a long-haul leg.
   */
  function greatCircle(a, b, steps) {
    var lat1 = a.lat * DEG, lng1 = a.lng * DEG;
    var lat2 = b.lat * DEG, lng2 = b.lng * DEG;
    var d = 2 * Math.asin(Math.sqrt(
      Math.pow(Math.sin((lat1 - lat2) / 2), 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.pow(Math.sin((lng1 - lng2) / 2), 2)
    ));

    // Coincident (or near-coincident) stops have no arc worth interpolating,
    // and dividing by sin(0) would fill the path with NaNs.
    if (!(d > 1e-9)) return [{ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }];

    var out = [];
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      var A = Math.sin((1 - t) * d) / Math.sin(d);
      var B = Math.sin(t * d) / Math.sin(d);
      var x = A * Math.cos(lat1) * Math.cos(lng1) + B * Math.cos(lat2) * Math.cos(lng2);
      var y = A * Math.cos(lat1) * Math.sin(lng1) + B * Math.cos(lat2) * Math.sin(lng2);
      var z = A * Math.sin(lat1) + B * Math.sin(lat2);
      out.push({
        lat: Math.atan2(z, Math.sqrt(x * x + y * y)) / DEG,
        lng: Math.atan2(y, x) / DEG
      });
    }
    return out;
  }

  /** Draws a lat/lng path, splitting it at the antimeridian like the rings. */
  function strokePath(points) {
    fctx.beginPath();
    var prevLng = null;
    var started = false;

    for (var i = 0; i < points.length; i++) {
      var p = projectFlat(points[i].lat, points[i].lng);
      if (!started || Math.abs(points[i].lng - prevLng) > 180) {
        fctx.moveTo(p.x, p.y);
        started = true;
      } else {
        fctx.lineTo(p.x, p.y);
      }
      prevLng = points[i].lng;
    }
    fctx.stroke();
  }

  /** The same photo pin as the globe's, drawn to the canvas. */
  function drawFlatMarker(i, state) {
    var p = projectFlat(tripPlaces[i].lat, tripPlaces[i].lng);
    var current = state === 'current';
    var r = current ? 15 : 12;

    fctx.save();
    if (state === 'future') fctx.globalAlpha = 0.5;

    var img = stopImages[i];
    var ready = img && img.complete && img.naturalWidth > 0;

    if (ready) {
      // Clipped to the circle, then drawn square over it — the thumbnail is
      // already square, so nothing is distorted by the fill.
      fctx.save();
      fctx.beginPath();
      fctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      fctx.clip();
      fctx.drawImage(img, p.x - r, p.y - r, r * 2, r * 2);
      fctx.restore();
    } else {
      fctx.beginPath();
      fctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      fctx.fillStyle = palette.chrome.glass;
      fctx.fill();
      fctx.font = Math.round(r * 1.05) + 'px sans-serif';
      fctx.textAlign = 'center';
      fctx.textBaseline = 'middle';
      fctx.fillStyle = palette.chrome.textPrimary;
      fctx.fillText(transportEmoji(tripPlaces[i].transportMode), p.x, p.y);
    }

    fctx.beginPath();
    fctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    fctx.lineWidth = current ? 3 : 2;
    fctx.strokeStyle = current ? palette.chrome.accent : palette.chrome.glassBorder;
    fctx.stroke();

    // The running order, in the corner where the globe's pins carry it too.
    var bx = p.x + r * 0.72;
    var by = p.y + r * 0.72;
    fctx.beginPath();
    fctx.arc(bx, by, 7, 0, Math.PI * 2);
    fctx.fillStyle = palette.chrome.glass;
    fctx.fill();
    fctx.lineWidth = 1;
    fctx.strokeStyle = palette.chrome.glassBorder;
    fctx.stroke();
    fctx.fillStyle = palette.chrome.textPrimary;
    fctx.font = 'bold 9px sans-serif';
    fctx.textAlign = 'center';
    fctx.textBaseline = 'middle';
    fctx.fillText(String(i + 1), bx, by);

    fctx.restore();
  }

  function drawFlatRoute() {
    if (!tripPlaces.length) return;

    var limit = tripPlaces.length - 1;
    if (flatAnimLimit >= 0) limit = Math.min(flatAnimLimit, limit);
    else if (scrubIndex >= 0) limit = Math.min(scrubIndex, limit);

    var scrubbed = flatAnimLimit >= 0 || scrubIndex >= 0;

    fctx.lineCap = 'round';

    for (var i = 1; i <= limit; i++) {
      var from = tripPlaces[i - 1];
      var to = tripPlaces[i];
      if (from.lat === to.lat && from.lng === to.lng) continue;

      // Anything before the head of a scrub reads as travelled, matching how
      // the globe renders a scrubbed route.
      var future = !scrubbed && tripStates[i] === 'future';
      var base = transportColor(to.transportMode);

      fctx.strokeStyle = future ? fadeColor(base) : base;
      // Matches the trip hero's route weight, so the same journey looks like
      // the same journey on both screens.
      fctx.lineWidth = future ? 3 : 4;
      fctx.setLineDash(future ? [10, 8] : []);
      strokePath(greatCircle(from, to, 48));
      fctx.setLineDash([]);

      // The transport pill, over the middle of the leg.
      var mid = arcMidpoint(from.lat, from.lng, to.lat, to.lng);
      var m = projectFlat(mid.lat, mid.lng);
      fctx.font = '13px sans-serif';
      fctx.textAlign = 'center';
      fctx.textBaseline = 'middle';
      fctx.fillStyle = 'rgba(13,21,32,0.85)';
      fctx.beginPath();
      fctx.arc(m.x, m.y, 11, 0, Math.PI * 2);
      fctx.fill();
      // Back to a light fill before the glyph: some emoji fall back to a
      // monochrome outline, and drawn in the disc's own colour they'd vanish.
      fctx.fillStyle = '#f8fafc';
      fctx.fillText(transportEmoji(to.transportMode), m.x, m.y);
    }

    for (var j = 0; j <= limit; j++) {
      var state = scrubbed
        ? (j === limit ? 'current' : 'completed')
        : tripStates[j];
      drawFlatMarker(j, state);
    }
  }

  function drawFlat() {
    if (view !== 'flat') return;

    useCssPixels();
    var m = flatSize();
    fctx.fillStyle = palette.flatOcean;
    fctx.fillRect(0, 0, m.W, m.H);

    drawFlatCountries();
    drawFlatRoute();
  }

  /** Centres the flat map on a point, at a zoom taken from the globe altitude. */
  function centreFlat(lat, lng, altitude) {
    // Globe altitude runs roughly 0.35 (a city) to 2.5 (the whole world); the
    // flat map's zoom runs the other way, hence the reciprocal.
    var zoom = Math.max(MIN_ZOOM, Math.min(6, 2.4 / (altitude || 1.8)));
    flat.zoom = zoom;

    var m = flatSize();
    flat.panX = m.W / 2 - (lng + 180) / 360 * m.mapW;
    flat.panY = m.H / 2 - (90 - lat) / 180 * m.mapH;
    clampFlat();
    drawFlat();
  }

  /** Frames a whole route, so the flat view opens on all of it rather than one stop. */
  function fitFlat(places) {
    if (!places.length) return;
    var c = centroid(places);
    centreFlat(c.lat, c.lng, routeAltitude(places, c));
  }

  // --- Flat gestures ----------------------------------------------------
  // One finger pans, two pinch. A touch that barely moves is a tap, and taps
  // select the country underneath — the same gesture the globe answers to.

  var touch = null;
  var TAP_SLOP = 12;
  var TAP_MS = 400;

  function touchMidpoint(t) {
    return {
      x: (t[0].clientX + t[1].clientX) / 2,
      y: (t[0].clientY + t[1].clientY) / 2
    };
  }

  function touchSpread(t) {
    var dx = t[0].clientX - t[1].clientX;
    var dy = t[0].clientY - t[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  flatCanvas.addEventListener('touchstart', function(e) {
    e.preventDefault();
    var t = e.touches;

    if (t.length === 1) {
      touch = {
        mode: 'pan', startX: t[0].clientX, startY: t[0].clientY,
        lastX: t[0].clientX, lastY: t[0].clientY,
        panX: flat.panX, panY: flat.panY,
        moved: 0, at: Date.now()
      };
    } else if (t.length === 2) {
      var mid = touchMidpoint(t);
      touch = {
        mode: 'pinch', spread: touchSpread(t), zoom: flat.zoom,
        midX: mid.x, midY: mid.y, panX: flat.panX, panY: flat.panY, moved: 999
      };
    }
  }, { passive: false });

  flatCanvas.addEventListener('touchmove', function(e) {
    e.preventDefault();
    if (!touch) return;
    var t = e.touches;

    if (touch.mode === 'pan' && t.length === 1) {
      var dx = t[0].clientX - touch.startX;
      var dy = t[0].clientY - touch.startY;
      touch.moved = Math.max(touch.moved, Math.abs(dx) + Math.abs(dy));
      flat.panX = touch.panX + dx;
      flat.panY = touch.panY + dy;
      clampFlat();
      drawFlat();
      return;
    }

    if (touch.mode === 'pinch' && t.length === 2) {
      var spread = touchSpread(t);
      if (!touch.spread) return;

      var next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, touch.zoom * (spread / touch.spread)));
      // Keep whatever is under the pinch centre pinned there, so zooming feels
      // anchored to the place being looked at rather than to the map's corner.
      var factor = next / touch.zoom;
      flat.panX = touch.midX - (touch.midX - touch.panX) * factor;
      flat.panY = touch.midY - (touch.midY - touch.panY) * factor;
      flat.zoom = next;
      clampFlat();
      drawFlat();
    }
  }, { passive: false });

  flatCanvas.addEventListener('touchend', function(e) {
    e.preventDefault();
    if (!touch) return;

    var wasTap = touch.mode === 'pan'
      && touch.moved < TAP_SLOP
      && Date.now() - touch.at < TAP_MS;
    var x = touch.startX;
    var y = touch.startY;
    touch = null;
    if (!wasTap) return;

    useCssPixels();

    // isPointInPath takes its point in the canvas's own backing-store pixels,
    // explicitly unaffected by the current transform — while the touch arrives
    // in CSS pixels and the path is traced in them too. Without scaling the
    // point up, every tap on a 2x or 3x screen was tested at a third of the way
    // to the top left of where the finger actually landed, so it either missed
    // or picked whichever country happened to be sitting there.
    var ratio = window.devicePixelRatio || 1;
    var px = x * ratio;
    var py = y * ratio;

    for (var i = features.length - 1; i >= 0; i--) {
      traceFeature(features[i]);
      if (fctx.isPointInPath(px, py, 'evenodd')) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'COUNTRY_PRESS',
          code: getCode(features[i]),
          name: features[i].properties.ADMIN || features[i].properties.NAME || ''
        }));
        return;
      }
    }
  }, { passive: false });

  window.addEventListener('resize', function() {
    if (view !== 'flat') return;
    resizeFlat();
    drawFlat();
  });

  /** Reveals the route leg by leg, walking the view along it as it goes. */
  function animateFlatTrip(speedMs) {
    cancelAnimation();
    if (!tripPlaces.length) return;

    flatAnimLimit = 0;
    centreFlat(tripPlaces[0].lat, tripPlaces[0].lng, 0.9);

    function step(i) {
      if (i >= tripPlaces.length) {
        flatAnimLimit = -1;
        fitFlat(tripPlaces);
        return;
      }

      flatAnimLimit = i;
      var mid = arcMidpoint(
        tripPlaces[i - 1].lat, tripPlaces[i - 1].lng,
        tripPlaces[i].lat, tripPlaces[i].lng
      );
      centreFlat(mid.lat, mid.lng, legAltitude(tripPlaces[i - 1], tripPlaces[i]));
      timeout(function() { step(i + 1); }, speedMs);
    }

    timeout(function() { step(1); }, 600);
  }

  function setView(next) {
    if (next !== 'flat' && next !== 'globe') return;
    // Offline with no library, the flat map isn't a preference — it's the only
    // renderer there is, so a request for the globe has nothing to switch to.
    if (next === 'globe' && !hasGlobe) return;
    if (next === view) return;

    // Anything in flight belongs to the view being left. Left running it would
    // keep half-drawing a route nobody is looking at, and land the other view
    // on a partial one when it's switched back to.
    cancelAnimation();
    flatAnimLimit = -1;
    view = next;

    if (view === 'flat') {
      document.getElementById('globe').style.display = 'none';
      flatCanvas.style.display = 'block';
      // The globe keeps its scene alive behind the canvas, but there's no
      // reason for it to keep spinning something nobody can see.
      controls.autoRotate = false;
      resizeFlat();
      // A trip's own framing wins: the route is what was asked for.
      if (tripPlaces.length) fitFlat(tripPlaces);
      else drawFlat();
    } else {
      flatCanvas.style.display = 'none';
      document.getElementById('globe').style.display = 'block';
      resize();
      // Settle on the finished route, in case its draw-through was cut off
      // when the flat map took over.
      if (tripPlaces.length) renderRoute(scrubIndex >= 0 ? scrubIndex : undefined);
    }
  }

  // --- Entry points -----------------------------------------------------

  function showTrip(msg) {
    cancelAnimation();
    stopPulse();
    tripPlaces = msg.places || [];
    tripStates = computeStates(tripPlaces);
    scrubIndex = -1;
    flatAnimLimit = -1;
    calloutIndex = -1;
    // A different trip's thumbnails would land on the wrong pins. They arrive
    // in their own message once they've been rendered.
    stopPhotos = [];
    stopImages = [];

    if (!tripPlaces.length) {
      clearLayers();
      drawFlat();
      return;
    }

    if (view === 'flat') {
      // The globe's layers are filled in anyway, so switching back to it later
      // finds the route already there rather than needing it re-sent.
      renderRoute();
      if (msg.isFirstView) timeout(function() { animateFlatTrip(800); }, 500);
      else fitFlat(tripPlaces);
      return;
    }

    if (msg.isFirstView) {
      clearLayers();
      timeout(function() { animateTrip(tripPlaces, 2200); }, 500);
    } else {
      renderRoute();
    }
  }

  function scrubTo(index) {
    cancelAnimation();
    if (!tripPlaces.length) return;

    var i = Math.max(0, Math.min(index || 0, tripPlaces.length - 1));
    scrubIndex = i;
    flatAnimLimit = -1;
    // A pin tap opens its own callout and then asks React Native to scrub here,
    // so landing on the same stop has to leave that callout standing. Moving to
    // a different one closes it — the preview card below takes over from there.
    if (calloutIndex !== i) calloutIndex = -1;
    renderRoute(i);

    if (view === 'flat') {
      centreFlat(tripPlaces[i].lat, tripPlaces[i].lng, 1.8);
      return;
    }

    controls.autoRotate = false;
    globe.pointOfView({ lat: tripPlaces[i].lat, lng: tripPlaces[i].lng, altitude: 1.8 }, 1000);
  }

  function clearTrip() {
    cancelAnimation();
    stopPulse();
    tripPlaces = [];
    tripStates = [];
    scrubIndex = -1;
    flatAnimLimit = -1;
    calloutIndex = -1;
    stopPhotos = [];
    stopImages = [];
    clearLayers();
    drawFlat();
  }

  // Re-invoking the accessors with their current value is globe.gl's way of
  // forcing a re-evaluation across all polygons.
  function refreshPolygons() {
    globe.polygonCapColor(globe.polygonCapColor());
    globe.polygonStrokeColor(globe.polygonStrokeColor());
    globe.polygonAltitude(globe.polygonAltitude());
  }

  // A hollow future marker punches the page colour through its middle, so a
  // theme flip has to rebuild the route rather than just re-read the accessors.
  function refreshRoute() {
    if (!tripPlaces.length) return;
    renderRoute(scrubIndex >= 0 ? scrubIndex : undefined);
  }

  function getCode(f) {
    if (!f || !f.properties) return '';
    return f.properties.ADM0_A3 || f.properties.ISO_A3 || f.properties.ADMIN || '';
  }

  // Start on whichever view the app last had, applied here rather than waiting
  // for a message — otherwise someone who prefers the flat map watches the
  // globe appear and then vanish on every launch. With no library at all the
  // choice is made for us.
  if (!hasGlobe || '${initialView}' === 'flat') setView('flat');

  post({ type: 'GLOBE_READY', hasGlobe: hasGlobe });
})();
</script>
</body>
</html>`;
}

/**
 * The app's own copy of the borders, trimmed to what the page actually reads.
 * Built on demand and only ever on the offline path — it's half a megabyte, and
 * injecting it into every launch would cost every user for the sake of a few.
 */
function localBorderFeatures(): object[] {
  const data = geoDataRaw as unknown as { features: GeoFeature[] };
  return data.features.map(f => ({
    type: f.type,
    properties: {
      ADM0_A3: f.properties.ADM0_A3,
      ISO_A3: f.properties.ISO_A3,
      ADMIN: f.properties.ADMIN,
      NAME: f.properties.NAME,
    },
    geometry: f.geometry,
  }));
}

export const GlobeView = forwardRef<GlobeHandle, GlobeViewProps>(function GlobeView(
  { countryData, mode, view, onCountryPress, onStopPress, onViewJournal, onOffline },
  ref
) {
  const webViewRef = useRef<WebView>(null);
  const [ready, setReady] = useState(false);

  // Built once. Rebuilding it on every data change would swap the `source`
  // prop and force the WebView to reload the whole page (and re-download the
  // library and borders) each time a country is marked or the theme flips.
  const initialCountryData = useRef(countryData);
  const initialMode = useRef(mode);
  const initialView = useRef(view);
  const html = useMemo(
    () =>
      buildGlobeHTML(
        initialCountryData.current,
        getGlobePalette(initialMode.current),
        initialView.current
      ),
    []
  );

  // Commands can arrive before the page finishes loading — opening a trip from
  // the Trips tab on a cold start gets here well before globe.gl and the border
  // data have downloaded. Queue those and flush once the page reports ready,
  // rather than dropping them into a WebView that can't act on them yet.
  const readyRef = useRef(false);
  const queued = useRef<object[]>([]);

  const post = useCallback((msg: object) => {
    webViewRef.current?.injectJavaScript(
      `(function(){ window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(
        JSON.stringify(msg)
      )} })); })(); true;`
    );
  }, []);

  const sendMessage = useCallback(
    (msg: object) => {
      if (!readyRef.current) {
        queued.current.push(msg);
        return;
      }
      post(msg);
    },
    [post]
  );

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const msg = JSON.parse(event.nativeEvent.data);
        if (msg.type === 'COUNTRY_PRESS') {
          onCountryPress(msg.code, msg.name);
        } else if (msg.type === 'STOP_PRESS') {
          onStopPress?.(msg.index, msg.placeIndex);
        } else if (msg.type === 'VIEW_JOURNAL') {
          onViewJournal?.(msg.index, msg.placeIndex);
        } else if (msg.type === 'NEED_BORDERS') {
          // Answered directly rather than through sendMessage: this arrives
          // before GLOBE_READY on the offline path, and queueing it would hold
          // the borders back until a ready signal that has already been sent.
          post({ type: 'SET_BORDERS', features: localBorderFeatures() });
        } else if (msg.type === 'GLOBE_OFFLINE') {
          onOffline?.(msg.reason);
        } else if (msg.type === 'GLOBE_READY') {
          readyRef.current = true;
          setReady(true);
          queued.current.forEach(post);
          queued.current = [];
        } else if (msg.type === 'GLOBE_ERROR') {
          console.warn('[GlobeView]', msg.message);
        }
      } catch {
        // ignore parse errors
      }
    },
    [onCountryPress, onStopPress, onViewJournal, onOffline, post]
  );

  // Push status changes into the live page instead of reloading it.
  useEffect(() => {
    if (!ready) return;
    sendMessage({ type: 'UPDATE_DATA', countryData });
  }, [ready, countryData, sendMessage]);

  // Same deal for the palette when the user flips light/dark mid-session.
  useEffect(() => {
    if (!ready) return;
    sendMessage({ type: 'THEME_CHANGE', palette: getGlobePalette(mode) });
  }, [ready, mode, sendMessage]);

  // Switching view is a message, not a reload: both renderers live in the one
  // page, so the borders and the drawn route survive the swap.
  useEffect(() => {
    if (!ready) return;
    sendMessage({ type: 'SET_VIEW', view });
  }, [ready, view, sendMessage]);

  useImperativeHandle(
    ref,
    () => ({
      flyTo: (lat, lng, altitude = 1.6) => {
        sendMessage({ type: 'FLY_TO', lat, lng, altitude });
      },
      showTrip: (tripId, places, isFirstView) => {
        sendMessage({ type: 'SHOW_TRIP', tripId, places, isFirstView });
      },
      replayTrip: () => {
        sendMessage({ type: 'REPLAY_TRIP' });
      },
      scrubToStop: stopIndex => {
        sendMessage({ type: 'SCRUB_TO_STOP', stopIndex });
      },
      setStopPhotos: photos => {
        sendMessage({ type: 'SET_STOP_PHOTOS', photos });
      },
      dismissCallout: () => {
        sendMessage({ type: 'DISMISS_CALLOUT' });
      },
      clearTrip: () => {
        sendMessage({ type: 'CLEAR_TRIP' });
      },
    }),
    [sendMessage]
  );

  const pageBg = getGlobePalette(mode).pageBg;

  return (
    <View style={[styles.container, { backgroundColor: pageBg }]}>
      <WebView
        ref={webViewRef}
        source={{ html }}
        style={[styles.webview, { backgroundColor: pageBg }]}
        onMessage={handleMessage}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        mixedContentMode="always"
        allowUniversalAccessFromFileURLs
        scalesPageToFit={false}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        // Needed for Three.js WebGL on Android
        androidLayerType="hardware"
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  webview: {
    flex: 1,
  },
});
