// Map page: drop a pin, compute how far you can get, filter companies by that area.
/* global L */
import { applyFilters, buildRows, hasCoords, inArea } from './core.js';
import { h, toast } from './dom.js';
import { geocode, travelArea, LIMITS, MODES } from './geo.js';
import { store } from './store.js';

export function createMapView({ openCompany }) {
  let map;
  let markers;
  let pinMarker;
  let areaLayer;
  let busy = false;
  const byKey = new Map();

  const mapEl = h('div', { class: 'map', role: 'application', 'aria-label': 'Company map' });
  const results = h('div', { class: 'map-results' });
  const notice = h('p', { class: 'hint', role: 'status' });

  const mode = h('select', { 'aria-label': 'Way of travelling' },
    Object.entries({ auto: 'Car', bicycle: 'Bike', pedestrian: 'Walk' }).map(([v, t]) => h('option', { value: v }, t)));
  const measure = h('select', { 'aria-label': 'Measure', onChange: () => syncLimits() },
    h('option', { value: 'time' }, 'Travel time (min)'),
    h('option', { value: 'distance' }, 'Road distance (km)'),
    h('option', { value: 'straight' }, 'Straight line (km)'),
  );
  const amount = h('input', { type: 'number', min: '1', value: '30', 'aria-label': 'Minutes or kilometres' });
  const go = h('button', { type: 'button', class: 'primary', onClick: () => compute() }, 'Show area');
  const clear = h('button', { type: 'button', onClick: () => clearArea() }, 'Clear area');
  const address = h('input', { type: 'search', placeholder: 'Town or address…', 'aria-label': 'Place the pin at an address' });

  function syncLimits() {
    const max = LIMITS[measure.value];
    amount.max = String(max);
    mode.disabled = measure.value === 'straight';
    if (Number(amount.value) > max) amount.value = String(max);
    notice.textContent = measure.value === 'straight'
      ? 'Straight-line circle, computed in your browser.'
      : `Real roads, up to ${max} ${measure.value === 'time' ? 'minutes' : 'km'}. The pin position is sent to the FOSSGIS routing server.`;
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
    if (!(value > 0 && value <= LIMITS[measure.value])) return toast(`Enter a number from 1 to ${LIMITS[measure.value]}.`);
    if (busy) return;
    busy = true;
    go.disabled = true;
    go.textContent = 'Calculating…';
    try {
      store.area = await travelArea({ pin: store.pin, mode: mode.value, measure: measure.value, amount: value });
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
    areaLayer = a.kind === 'circle'
      ? L.circle([a.center.lat, a.center.lng], { radius: a.km * 1000, ...style })
      : L.geoJSON(a.geojson, { style, interactive: false });
    areaLayer.addTo(map);
    areaLayer.bringToBack?.();
    if (fit) map.fitBounds(areaLayer.getBounds(), { padding: [20, 20] });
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
