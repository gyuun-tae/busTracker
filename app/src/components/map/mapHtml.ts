/**
 * One self-contained Leaflet document used on every platform:
 *  - native: react-native-webview (source={{ html }})
 *  - web:    <iframe srcDoc>
 * Incoming messages (see protocol.ts ToMap) arrive via window.postMessage / window.__busmap(msg).
 * Outgoing messages go through ReactNativeWebView.postMessage or parent.postMessage,
 * tagged with source: 'busmap'.
 */
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist';

export const MAP_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<link rel="stylesheet" href="${LEAFLET}/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="" />
<script src="${LEAFLET}/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<style>
  html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #e5e7eb; }
  body.dark, body.dark #map { background: #111827; }
  body.dark .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(.95) contrast(.9); }
  .bus { width: 22px; height: 22px; border-radius: 50%; box-sizing: border-box;
         border: 2.5px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.45);
         display: flex; align-items: center; justify-content: center;
         color: #fff; font: 700 11px/1 -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif; }
  .bus.pred { background: #fff; border-width: 5px; }
  .bus.sel { transform: scale(1.35); box-shadow: 0 0 0 4px rgba(250,204,21,.9), 0 1px 6px rgba(0,0,0,.5); }
  .msg { position: absolute; z-index: 1000; left: 50%; top: 50%; transform: translate(-50%,-50%);
         font: 14px sans-serif; color: #374151; }
  .leaflet-tooltip.stop-tip { font-size: 12px; padding: 2px 6px; }
  .leaflet-tooltip.focus-tip { font-size: 13px; font-weight: 700; color: #9A3412; border-color: #F97316; }
</style>
</head>
<body>
<div id="map"></div>
<script>
(function () {
  function send(msg) {
    msg.source = 'busmap';
    var s = JSON.stringify(msg);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
    else if (window.parent && window.parent !== window) window.parent.postMessage(s, '*');
  }
  if (typeof L === 'undefined') {
    document.body.innerHTML = '<div class="msg">지도를 불러올 수 없습니다 (네트워크 확인)</div>';
    send({ type: 'ready' });
    window.__busmap = function () {};
    return;
  }
  var map = L.map('map', { zoomControl: false, attributionControl: true, preferCanvas: false })
    .setView([35.1595, 126.8526], 12);
  L.control.zoom({ position: 'topright' }).addTo(map);
  // OpenStreetMap standard tiles (no key needed). Dark mode = CSS-inverted tiles.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  }).addTo(map);
  function setTiles(dark) { document.body.className = dark ? 'dark' : ''; }

  var routeLayer = L.layerGroup().addTo(map);
  var congLayer = L.layerGroup().addTo(map);
  var stopLayer = L.layerGroup().addTo(map);
  var busLayer = L.layerGroup().addTo(map);
  var routeKey = null, stopsByOrd = {}, stopList = [], dark = false;
  var markers = {};

  map.on('click', function () { send({ type: 'mapTap' }); });

  function setRoute(m) {
    dark = !!m.dark;
    setTiles(dark);
    routeLayer.clearLayers(); stopLayer.clearLayers();
    stopList = m.stops || []; stopsByOrd = {};
    var latlngs = stopList.map(function (s) { stopsByOrd[s.ord] = s; return [s.lat, s.lng]; });
    if (latlngs.length > 1) {
      // close the loop back to the first stop
      L.polyline(latlngs.concat([latlngs[0]]), { color: dark ? '#93C5FD' : '#1E3A8A', weight: 4, opacity: .75 }).addTo(routeLayer);
    }
    stopList.forEach(function (s) {
      var turn = m.turnOrd && s.ord === m.turnOrd;
      L.circleMarker([s.lat, s.lng], { radius: turn ? 6 : 4, color: dark ? '#CBD5E1' : '#334155', weight: 1.5,
        fillColor: turn ? '#FACC15' : '#fff', fillOpacity: 1 })
        .bindTooltip(s.ord + '. ' + s.name + (turn ? ' (회차)' : ''), { className: 'stop-tip', direction: 'top', offset: [0, -4] })
        .addTo(stopLayer);
    });
    // the stop the user came from: a ring with its name always shown
    var focus = m.focusOrd ? stopsByOrd[m.focusOrd] : null;
    if (focus) {
      L.circleMarker([focus.lat, focus.lng], { radius: 11, color: '#F97316', weight: 4, fillColor: '#fff', fillOpacity: .9 })
        .bindTooltip(focus.name, { permanent: true, direction: 'top', offset: [0, -10], className: 'stop-tip focus-tip' })
        .addTo(stopLayer);
    }
    var viewKey = m.key + '|' + (m.focusOrd || '');
    if (viewKey !== routeKey && latlngs.length) {
      if (focus) map.setView([focus.lat, focus.lng], 16);
      else map.fitBounds(L.latLngBounds(latlngs), { padding: [28, 28] });
    }
    routeKey = viewKey;
  }

  function segLatLngs(fromOrd, toOrd) {
    var out = [];
    for (var o = fromOrd; o <= toOrd; o++) if (stopsByOrd[o]) out.push([stopsByOrd[o].lat, stopsByOrd[o].lng]);
    return out;
  }

  function busIcon(b, selected) {
    var cls = 'bus' + (b.predicted ? ' pred' : '') + (selected ? ' sel' : '');
    return L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11],
      // AI prediction = hollow marker (white fill, colored ring) so it reads differently from a measured label
      html: '<div class="' + cls + '" style="' + (b.predicted ? 'border-color:' + b.color : 'background:' + b.color) + '"></div>' });
  }

  function setLive(m) {
    congLayer.clearLayers();
    (m.congested || []).forEach(function (c) {
      var ll = segLatLngs(c.fromOrd, c.toOrd);
      if (ll.length > 1) {
        L.polyline(ll, { color: c.color, weight: 10, opacity: .7, lineCap: 'round' })
          .bindTooltip('정체 구간 · 평소의 ' + c.ratio.toFixed(1) + '배', { sticky: true })
          .addTo(congLayer);
      }
    });
    var seen = {};
    (m.buses || []).forEach(function (b) {
      seen[b.id] = true;
      var sel = m.selected === b.id;
      var sig = b.color + '|' + b.predicted + '|' + sel;
      var mk = markers[b.id];
      if (!mk) {
        mk = L.marker([b.lat, b.lng], { icon: busIcon(b, sel), title: b.title, zIndexOffset: sel ? 1000 : 0, riseOnHover: true });
        mk.on('click', function (e) { L.DomEvent.stopPropagation(e); send({ type: 'busTap', id: b.id }); });
        mk.addTo(busLayer);
        mk._sig = sig;
        markers[b.id] = mk;
      } else {
        mk.setLatLng([b.lat, b.lng]);
        if (mk._sig !== sig) { mk.setIcon(busIcon(b, sel)); mk._sig = sig; }
        mk.setZIndexOffset(sel ? 1000 : 0);
      }
    });
    Object.keys(markers).forEach(function (id) {
      if (!seen[id]) { busLayer.removeLayer(markers[id]); delete markers[id]; }
    });
  }

  function handle(m) {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'route') setRoute(m);
    else if (m.type === 'live') setLive(m);
  }
  window.__busmap = handle;
  function onMessage(e) {
    var d = e.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (err) { return; } }
    if (d && d.target === 'busmap') handle(d.msg);
  }
  window.addEventListener('message', onMessage);
  document.addEventListener('message', onMessage);
  send({ type: 'ready' });
})();
</script>
</body>
</html>`;
