// Spreadsheet-like table: click a heading to sort, ▾ for a per-column filter.
import { applyTable, cellValues, compare } from './core.js';
import { h } from './dom.js';

export function createTable(columns, { initialSort, onCount } = {}) {
  const state = { sortKey: initialSort || '', sortDir: 1, columns: {} };
  let rows = [];
  let popup = null;

  const wrap = h('div', { class: 'table-wrap' });

  const closePopup = () => {
    popup?.remove();
    popup = null;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
  };
  const outside = (e) => {
    if (popup && !popup.contains(e.target)) closePopup();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') closePopup();
  };

  const isFiltered = (key) => {
    const f = state.columns[key];
    return Boolean(f && (f.text || f.excluded.size));
  };

  function openPopup(column, anchor) {
    closePopup();
    const f = (state.columns[column.key] ||= { text: '', excluded: new Set() });

    // values offered are those left after every *other* column's filter, like Excel
    const others = { ...state, sortKey: '', columns: { ...state.columns, [column.key]: undefined } };
    const counts = new Map();
    for (const row of applyTable(rows, columns, others)) {
      for (const v of new Set(cellValues(column, row))) counts.set(v, (counts.get(v) || 0) + 1);
    }
    const values = [...counts.keys()].sort((a, b) => compare(a, b));
    const list = h('div', { class: 'popup-values' });
    const visible = () => values.filter((v) => v.toLowerCase().includes(f.text.toLowerCase()));

    const drawList = () => {
      list.replaceChildren(
        ...visible().map((v) =>
          h('label', null,
            h('input', {
              type: 'checkbox',
              checked: !f.excluded.has(v),
              onChange: (e) => {
                if (e.target.checked) f.excluded.delete(v);
                else f.excluded.add(v);
                draw();
              },
            }),
            h('span', null, v === '' ? '(empty)' : column.format ? column.format(v) : v),
            h('small', null, String(counts.get(v))),
          ),
        ),
      );
    };
    const setAll = (on) => {
      for (const v of visible()) {
        if (on) f.excluded.delete(v);
        else f.excluded.add(v);
      }
      drawList();
      draw();
    };
    const sort = (dir) => {
      state.sortKey = column.key;
      state.sortDir = dir;
      closePopup();
      draw();
    };

    popup = h('div', { class: 'popup' },
      h('button', { type: 'button', onClick: () => sort(1) }, 'Sort A → Z'),
      h('button', { type: 'button', onClick: () => sort(-1) }, 'Sort Z → A'),
      h('input', {
        type: 'search',
        placeholder: 'Contains…',
        value: f.text,
        'aria-label': `Filter ${column.label}`,
        onInput: (e) => {
          f.text = e.target.value;
          drawList();
          draw();
        },
      }),
      h('div', { class: 'popup-row' },
        h('button', { type: 'button', onClick: () => setAll(true) }, 'All'),
        h('button', { type: 'button', onClick: () => setAll(false) }, 'None'),
        h('button', {
          type: 'button',
          onClick: () => {
            delete state.columns[column.key];
            closePopup();
            draw();
          },
        }, 'Clear filter'),
      ),
      list,
    );
    drawList();
    document.body.append(popup);
    const r = anchor.getBoundingClientRect();
    popup.style.top = `${r.bottom + window.scrollY + 4}px`;
    popup.style.left = `${Math.max(8, Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - popup.offsetWidth - 8))}px`;
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
  }

  function draw() {
    const shown = applyTable(rows, columns, state);
    const scroll = { x: wrap.scrollLeft, y: wrap.scrollTop };
    const head = h('tr', null, columns.map((c) =>
      h('th', { class: isFiltered(c.key) ? 'filtered' : null, 'aria-sort': state.sortKey === c.key ? (state.sortDir > 0 ? 'ascending' : 'descending') : null },
        h('button', {
          type: 'button',
          class: 'th-sort',
          onClick: () => {
            state.sortDir = state.sortKey === c.key ? -state.sortDir : 1;
            state.sortKey = c.key;
            draw();
          },
        }, c.label, state.sortKey === c.key ? (state.sortDir > 0 ? ' ↑' : ' ↓') : ''),
        c.noFilter ? null : h('button', {
          type: 'button',
          class: 'th-filter',
          'aria-label': `Filter ${c.label}`,
          onClick: (e) => openPopup(c, e.currentTarget),
        }, '▾'),
      ),
    ));
    const body = shown.map((row) =>
      h('tr', { class: row.job?.status === 'closed' ? 'closed' : null },
        columns.map((c) => h('td', { class: c.class }, c.render ? c.render(row) : cellValues(c, row).join(', '))),
      ),
    );
    wrap.replaceChildren(
      h('table', null, h('thead', null, head), h('tbody', null, body)),
      shown.length ? '' : h('p', { class: 'empty' }, 'Nothing matches these filters.'),
    );
    wrap.scrollLeft = scroll.x;
    wrap.scrollTop = scroll.y;
    onCount?.(shown.length, rows.length);
  }

  return {
    element: wrap,
    setRows(next) {
      rows = next;
      draw();
    },
    visibleRows: () => applyTable(rows, columns, state),
    clearFilters() {
      state.columns = {};
      draw();
    },
    closePopup,
  };
}
