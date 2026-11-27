/* ==========================================================================
   search.js: quick search (Ctrl+K, or / outside a text field)
   ========================================================================== */
'use strict';

const SEARCH_PAGES = [
  ['Home', '#home'],
  ['Champions', '#champions'],
  ['Tier list', '#tier-list'],
  ['Meta map', '#meta-map'],
  ['Compare champions', '#compare'],
  ['Rank scaling', '#scaling'],
];

let searchIndex = 0; /* highlighted result */
let searchResults = [];
let searchReturnFocus = null;

/* Pages first, then champions: five by default, seven for a typed query. */
function searchItems(text) {
  const query = nrm(text);
  const items = [];
  for (const [name, href] of SEARCH_PAGES)
    if (!query || nrm(name).includes(query)) items.push({ kind: 'page', name, href });

  const champions = mostPlayedRoles(state.rows)
    .filter((r) => !query || nrm(r.name).includes(query))
    .sort((a, b) => {
      const sa = query && nrm(a.name).startsWith(query) ? 0 : 1;
      const sb = query && nrm(b.name).startsWith(query) ? 0 : 1;
      return sa - sb || (b.pick || 0) - (a.pick || 0);
    });
  for (const r of champions.slice(0, query ? 7 : 5)) items.push({ kind: 'champ', name: r.name, href: '#champ-' + slug(r.name), r });
  return items;
}

function renderSearch() {
  searchResults = searchItems($('pq').value);
  if (searchIndex >= searchResults.length) searchIndex = Math.max(0, searchResults.length - 1);
  $('pl').innerHTML =
    searchResults
      .map((x, i) => {
        const body =
          x.kind === 'champ'
            ? `${avatar(x.name)}<span class="pn">${x.name}<small>${x.r.role}</small></span>${tierBadge(x.r)}<b>${pct(x.r.win)}</b>`
            : `<span class="pg">↗</span><span class="pn">${x.name}<small>Page</small></span>`;
        return `<li role="option" id="po${i}" data-i="${i}" aria-selected="${i === searchIndex}">${body}</li>`;
      })
      .join('') || '<li class="pe">No champion or page matches.</li>';
  $('pq').setAttribute('aria-activedescendant', searchResults.length ? 'po' + searchIndex : '');
}

function openSearch() {
  if (!$('pal').hidden) return;
  searchReturnFocus = document.activeElement;
  $('pal').hidden = false;
  $('pq').value = '';
  searchIndex = 0;
  renderSearch();
  $('pq').focus();
}

function closeSearch() {
  $('pal').hidden = true;
  if (searchReturnFocus && searchReturnFocus.focus) searchReturnFocus.focus();
  searchReturnFocus = null;
}

function goToResult(i) {
  const item = searchResults[i];
  if (!item) return;
  closeSearch();
  location.hash = item.href;
}

function initSearch() {
  $('pk').onclick = openSearch;
  $('pq').addEventListener('input', () => {
    searchIndex = 0;
    renderSearch();
  });
  $('pl').addEventListener('click', (e) => {
    const li = e.target.closest && e.target.closest('li[data-i]');
    if (li) goToResult(+li.dataset.i);
  });
  $('pal').addEventListener('mousedown', (e) => {
    if (e.target === $('pal')) closeSearch();
  });

  document.addEventListener('keydown', (e) => {
    const isOpen = !$('pal').hidden;
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      isOpen ? closeSearch() : openSearch();
      return;
    }
    if (isOpen) {
      if (e.key === 'Escape') closeSearch();
      else if (e.key === 'ArrowDown') {
        searchIndex = Math.min(searchIndex + 1, searchResults.length - 1);
        renderSearch();
      } else if (e.key === 'ArrowUp') {
        searchIndex = Math.max(searchIndex - 1, 0);
        renderSearch();
      } else if (e.key === 'Enter') goToResult(searchIndex);
      if (['Escape', 'ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(e.key)) e.preventDefault();
      return;
    }
    const tag = e.target && e.target.tagName;
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') {
      e.preventDefault();
      openSearch();
    }
  });
}
