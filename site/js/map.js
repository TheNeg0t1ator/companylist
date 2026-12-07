// Map page: drop a pin, compute how far you can get, filter companies by that area.
/* global L */
import config from '../config.js';
import { applyFilters, buildRows, hasCoords, inArea, nextWeekdayMorning, safeUrl } from './core.js';
import { h, link, toast } from './dom.js';
import { geocode, transitArea, travelArea, LIMITS, MODES, TRANSIT } from './geo.js';
import { detectRepo } from './publish.js';
import { store } from './store.js';

export function createMapView({ openCompany }) {
  let map;
  let markers;
  let pinMarker;
  let areaLayer;
  let reachRenderer;
  let busy = false;
  const byKey = new Map();

  const mapEl = h('div', { class: 'map', role: 'application', 'aria-label': 'Company map' });
  const results = h('div', { class: 'map-results' });
  const notice = h('p', { class: 'hint', role: 'status' });

  const mode = h('select', { 'aria-label': 'Way of travelling', onChange: () => syncLimits() },
    Object.entries({ auto: 'Car', bicycle: 'Bike', pedestrian: 'Walk', transit: 'Public transport' })
      .map(([v, t]) => h('option', { value: v }, t)));
  const measure = h('select', { 'aria-label': 'Measure', onChange: () => syncLimits() },
    h('option', { value: 'time' }, 'Travel time (min)'),
    h('option', { value: 'distance' }, 'Road distance (km)'),
    h('option', { value: 'straight' }, 'Straight line (km)'),
  );
  const amount = h('input', { type: 'number', min: '1', value: '30', 'aria-label': 'Minutes or kilometres' });
  const go = h('button', { type: 'button', class: 'primary', onClick: () => compute() }, 'Show area');
  const clear = h('button', { type: 'button', onClick: () => clearArea() }, 'Clear area');
  const address = h('input', { type: 'search', placeholder: 'Town or address…', 'aria-label': 'Place the pin at an address' });

  // public transport submenu
  const kindBoxes = Object.fromEntries(Object.keys(TRANSIT).map((k) => [k, h('input', { type: 'checkbox', checked: true })]));
  const departure = h('input', { type: 'datetime-local', value: nextWeekdayMorning(new Date()) });
  // 20 by default: from many spots a station platform is just over a quarter of an hour away
  const walk = h('select', { value: '20' },
    [10, 15, 20, 30].map((m) => h('option', { value: String(m) }, `${m} min`)));
  const repo = detectRepo();
  const contact = safeUrl(config.contact)
    || (repo.owner && repo.repo ? `https://github.com/${repo.owner}/${repo.repo}/issues` : '');
  const transitMenu = h('div', { class: 'transit-options', role: 'group', 'aria-label': 'Public transport options' },
    Object.entries(TRANSIT).map(([k, { label }]) => h('label', { class: 'check' }, kindBoxes[k], label)),
    h('label', { class: 'check' }, 'Leaving', departure),
    h('label', { class: 'check' }, 'Walk up to', walk),
    h('p', { class: 'hint' },
      'Minutes count from the departure time, waiting included. Walking at the far end is an estimate. Timetables: ',
      link('https://transitous.org/sources/', 'Transitous and its sources'),
      ', map data © OpenStreetMap contributors.',
      contact ? [' ', link(contact, 'Contact')] : null),
  );

  const isTransit = () => mode.value === 'transit';
  const limit = () => LIMITS[isTransit() ? 'transit' : measure.value];

  function syncLimits() {
    if (isTransit()) measure.value = 'time';
    measure.disabled = isTransit();
    mode.disabled = measure.value === 'straight';
    transitMenu.hidden = !isTransit();
    element.classList.toggle('with-transit', isTransit());
    const max = limit();
    amount.max = String(max);
    if (Number(amount.value) > max) amount.value = String(max);
    if (measure.value === 'straight') notice.textContent = 'Straight-line circle, computed in your browser.';
    else if (isTransit()) notice.textContent = `Up to ${max} minutes. The pin position is sent to the Transitous server.`;
    else {
      notice.textContent = `Real roads, up to ${max} ${measure.value === 'time' ? 'minutes' : 'km'}. The pin position is sent to the FOSSGIS routing server.`;
    }
  }

  async function search(e) {
    e.preventDefault();
    if (!address.value.trim()) return;
    try {
      const hit = await geocode(address.value.trim());
      if (!hit) return toast('No place found for that text.');
      placePin(hit);
      map.setView([hit.lat, hit.lng], 11);
    } catch (err) {
      toast(err.message);
    }
  }

  function placePin({ lat, lng }) {
    store.setPin({ lat, lng });
    if (!pinMarker) {
      pinMarker = L.marker([lat, lng], {
        draggable: true,
        icon: L.divIcon({ className: 'pin', iconSize: [22, 22], iconAnchor: [11, 11] }),
        title: 'Your pin (drag to move)',
        zIndexOffset: 1000,
      }).addTo(map);
      pinMarker.on('dragend', () => placePin(pinMarker.getLatLng()));
    } else pinMarker.setLatLng([lat, lng]);
    if (store.area) compute();
    else store.emit();
  }

  async function compute() {
    if (!store.pin) return toast('Click the map first to drop a pin.');
    const value = Number(amount.value);
    if (!(value > 0 && value <= limit())) return toast(`Enter a number from 1 to ${limit()}.`);
    const kinds = Object.keys(TRANSIT).filter((k) => kindBoxes[k].checked);
    const leaving = new Date(departure.value);
    if (isTransit() && !kinds.length) return toast('Tick train, tram or bus first.');
    if (isTransit() && Number.isNaN(leaving.getTime())) return toast('Choose when you leave.');
    if (busy) return;
    busy = true;
    go.disabled = true;
    go.textContent = 'Calculating…';
    try {
      store.area = isTransit()
        ? await transitArea({ pin: store.pin, kinds, minutes: Math.round(value), departure: leaving, walk: Number(walk.value) })
        : await travelArea({ pin: store.pin, mode: mode.value, measure: measure.value, amount: value });
      if (store.area.stops === 0) toast('No public transport found from the pin at that time: this is walking only.');
      store.filters.useArea = true;
      drawArea(true);
      store.emit();
    } catch (err) {
      toast(`${err.message}. Try "Straight line" instead.`);
    } finally {
      busy = false;
      go.disabled = false;
      go.textContent = 'Show area';
    }
  }

  function drawArea(fit) {
    areaLayer?.remove();
    areaLayer = null;
    const a = store.area;
    if (!a) return;
    const style = { color: '#2563eb', weight: 2, fillOpacity: 0.12 };
    if (a.kind === 'circles') areaLayer = reachLayer(a.circles);
    else if (a.kind === 'circle') areaLayer = L.circle([a.center.lat, a.center.lng], { radius: a.km * 1000, ...style });
    else areaLayer = L.geoJSON(a.geojson, { style, interactive: false });
    areaLayer.addTo(map);
    if (a.kind !== 'circles') areaLayer.bringToBack?.();
    if (fit) map.fitBounds(areaLayer.getBounds(), { padding: [20, 20] });
  }

  // Thousands of overlapping circles: draw them solid on one canvas and make the whole pane see-through,
  // so that they read as a single area.
  function reachLayer(circles) {
    const group = L.featureGroup();
    for (const c of circles) {
      L.circle([c.lat, c.lng], {
        radius: c.km * 1000, renderer: reachRenderer, stroke: false, fillColor: '#2563eb', fillOpacity: 1, interactive: false,
      }).addTo(group);
    }
    group.getBounds = () => L.latLngBounds(circles.map((c) => [c.lat, c.lng])).pad(0.05);
    return group;
  }

  function clearArea() {
    store.area = null;
    drawArea();
    store.emit();
  }

  function init() {
    if (map || typeof L === 'undefined') return;
    map = L.map(mapEl, { worldCopyJump: true }).setView([50.9, 5.0], 8);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    const pane = map.createPane('reach');
    pane.style.zIndex = '350'; // above the tiles, below the markers
    pane.style.opacity = '0.3';
    pane.style.pointerEvents = 'none';
    reachRenderer = L.canvas({ pane: 'reach' });
    markers = L.layerGroup().addTo(map);
    map.on('click', (e) => placePin(e.latlng.wrap()));
    if (store.pin) {
      const pin = store.pin;
      pinMarker = null;
      placePin(pin);
      map.setView([pin.lat, pin.lng], 9);
    }
    drawArea(true);
  }

  function popupFor(group) {
    return h('div', { class: 'map-popup' },
      h('strong', null, group.place),
      h('ul', null, group.items.map((r) =>
        h('li', null,
          h('button', { type: 'button', class: 'linklike', onClick: () => openCompany(r.id) }, r.company.name),
          r.openCount ? h('small', null, ` ${r.openCount} listing${r.openCount > 1 ? 's' : ''}`) : null,
        ))),
    );
  }

  function render() {
    if (!map) return;
    const filters = store.activeFilters();
    const rows = buildRows(store.data, store.tracking, store.pin).companies;
    // without the area, so that companies outside it can still be shown greyed out
    const matching = applyFilters(rows, { ...filters, area: null });

    // companies in the same town share one marker
    const groups = new Map();
    for (const row of matching) {
      for (const l of row.locations.filter(hasCoords)) {
        const key = `${l.lat.toFixed(3)},${l.lng.toFixed(3)}`;
        const g = groups.get(key) || { key, location: l, place: [l.city, l.country].filter(Boolean).join(', '), items: [] };
        if (!g.items.includes(row)) g.items.push(row);
        groups.set(key, g);
      }
    }

    markers.clearLayers();
    byKey.clear();
    for (const g of groups.values()) {
      const inside = inArea(g.location, filters.area);
      const marker = L.circleMarker([g.location.lat, g.location.lng], {
        radius: 6 + Math.min(10, Math.sqrt(g.items.length) * 2.5 - 2.5),
        color: inside ? '#b45309' : '#4b5563',
        fillColor: inside ? '#f59e0b' : '#9ca3af',
        fillOpacity: inside ? 0.9 : 0.7,
        weight: 1.5,
        bubblingMouseEvents: false,
      })
        .bindPopup(popupFor(g), { maxHeight: 260 })
        .bindTooltip(g.items.length > 1 ? `${g.place}: ${g.items.length} companies` : g.items[0].company.name);
      marker.addTo(markers);
      byKey.set(g.key, marker);
    }

    const listed = applyFilters(rows, filters).sort((a, b) =>
      store.pin ? (a.distance ?? 1e9) - (b.distance ?? 1e9) : a.company.name.localeCompare(b.company.name));
    results.replaceChildren(
      h('p', { class: 'count' },
        store.area ? `${listed.length} companies ${store.area.label}` : `${listed.length} companies`),
      h('ul', null, listed.map((r) => {
        const spot = r.locations.filter(hasCoords).find((l) => inArea(l, filters.area));
        return h('li', null,
          h('button', { type: 'button', class: 'linklike', onClick: () => openCompany(r.id) }, r.company.name),
          h('small', null, [r.cities.join(', ') || r.countries.join(', ') || 'location unknown',
            r.distance !== null ? `${Math.round(r.distance)} km in a straight line` : '',
            r.openCount ? `${r.openCount} listing${r.openCount > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')),
          spot ? h('button', {
            type: 'button',
            class: 'ghost',
            onClick: () => {
              map.setView([spot.lat, spot.lng], 12);
              byKey.get(`${spot.lat.toFixed(3)},${spot.lng.toFixed(3)}`)?.openPopup();
            },
          }, 'Show') : null,
        );
      })),
    );
  }

  const element = h('section', { class: 'map-page' },
    h('div', { class: 'map-controls' },
      h('form', { class: 'group', onSubmit: search }, address, h('button', { type: 'submit' }, 'Place pin')),
      h('div', { class: 'group' }, mode, measure, amount, go, clear),
      transitMenu,
      notice,
    ),
    h('div', { class: 'map-split' }, mapEl, results),
  );
  syncLimits();

  return {
    element,
    modes: MODES,
    clearArea,
    show() {
      if (typeof L === 'undefined') {
        notice.textContent = 'The map library could not be loaded. Check your connection and reload.';
        return;
      }
      init();
      map.invalidateSize();
      render();
    },
    render,
  };
}
