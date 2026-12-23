import { el, icon, clear, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { api, hasCredentials } from '../api.js';
import { hostLabel } from '../lib/query.js';
import { app } from '../runtime.js';

const RATINGS = [
  ['s', 'Safe'],
  ['q', 'Questionable'],
  ['e', 'Explicit'],
];

function section(title, ...children) {
  return el(
    'div',
    { class: 'card' },
    el('h3', { style: { margin: '0 0 8px', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--text-faint)' } }, title),
    ...children
  );
}

function switchRow({ title, sub, checked, onchange, disabled = false }) {
  const input = el('input', { type: 'checkbox', checked: checked ? '' : null, disabled: disabled ? '' : null });
  input.addEventListener('change', () => onchange(input.checked));
  return el(
    'div',
    { class: 'setting-row' },
    el('div', { class: 'sr-main' }, el('div', { class: 'sr-title' }, title), sub ? el('div', { class: 'sr-sub' }, sub) : null),
    el('label', { class: 'switch' }, input, el('span', { class: 'track' }))
  );
}

function segmentedRow({ title, options, value, onchange }) {
  const group = el('div', { class: 'segmented' });
  for (const [key, label] of options) {
    group.append(
      el(
        'button',
        {
          class: value === key ? 'active' : '',
          type: 'button',
          onclick: () => {
            onchange(key);
            for (const btn of group.children) btn.classList.remove('active');
            group.querySelector(`button:nth-child(${options.findIndex((o) => o[0] === key) + 1})`)?.classList.add('active');
          },
        },
        label
      )
    );
  }
  return el(
    'div',
    { class: 'setting-row' },
    el('div', { class: 'sr-main' }, el('div', { class: 'sr-title' }, title)),
    group
  );
}

export function settingsView() {
  const root = el('div', { class: 'view-inner' });
  const body = el('div');

  function render() {
    clear(body);
    const s = store.settings;

    /* Account */
    const account = section(
      'Account',
      el(
        'p',
        { class: 'hint', style: { margin: '0 0 10px' } },
        'Optional. Log in to favorite, vote, and comment. Your API key is stored only in this browser and is sent directly to e926.'
      ),
      el(
        'div',
        { class: 'field' },
        el('label', {}, 'Username'),
        el('input', {
          type: 'text',
          value: s.username,
          autocomplete: 'username',
          placeholder: 'your e926 username',
          oninput: (e) => {
            store.setSetting('username', e.target.value.trim());
            app.refresh();
          },
        })
      ),
      el(
        'div',
        { class: 'field' },
        el('label', {}, 'API key'),
        el('input', {
          type: 'password',
          value: s.apiKey,
          autocomplete: 'off',
          autocapitalize: 'off',
          autocorrect: 'off',
          spellcheck: 'false',
          name: 'e926-api-key',
          placeholder: 'from e926.net/api_keys',
          oninput: (e) => {
            store.setSetting('apiKey', e.target.value.trim());
            app.refresh();
          },
        }),
        el('div', { class: 'hint' }, 'Find it at e926.net/api_keys. It never leaves your device.')
      ),
      el(
        'div',
        { class: 'row', style: { gap: '10px', marginTop: '10px', flexWrap: 'wrap' } },
        el('button', { class: 'btn btn-primary btn-sm', onclick: verify }, 'Check login'),
        hasCredentials()
          ? el(
              'button',
              {
                class: 'btn btn-sm btn-ghost',
                onclick: async () => {
                  const ok = await confirmDialog({ title: 'Log out?', message: 'Remove your username and API key from this device?', confirmText: 'Log out', danger: true });
                  if (!ok) return;
                  store.setSetting('username', '');
                  store.setSetting('apiKey', '');
                  api.clearCache();
                  render();
                  app.refresh();
                  toast('Logged out');
                },
              },
              'Log out'
            )
          : null
      )
    );

    async function verify() {
      if (!hasCredentials()) {
        toast('Enter a username and API key first', 'error');
        return;
      }
      toast('Checking…', '', 1200);
      try {
        const me = await api.me();
        if (me && me.name) toast(`Logged in as ${me.name}`, 'success', 3000);
        else toast('Login failed', 'error');
      } catch (err) {
        toast(err.message, 'error', 3600);
      }
    }

    /* Site */
    const site = section(
      'Site',
      segmentedRow({
        title: 'Host',
        options: [
          ['e926.net', 'e926 (safe)'],
          ['e621.net', 'e621 (all)'],
        ],
        value: s.host,
        onchange: async (host) => {
          if (host === 'e621.net') {
            const ok = await confirmDialog({
              title: 'Switch to e621?',
              message: 'e621 hosts explicit content and requires a logged-in account for some features. You must be 18 or older.',
              confirmText: 'Continue',
            });
            if (!ok) {
              render();
              return;
            }
          }
          store.setSetting('host', host);
          api.clearCache();
          render();
          toast(`Using ${hostLabel()}`, 'success');
        },
      }),
      s.host === 'e621.net'
        ? el(
            'div',
            { style: { paddingTop: '10px' } },
            el('div', { class: 'sr-title', style: { marginBottom: '8px', fontSize: '14px', fontWeight: '600' } }, 'Ratings'),
            el(
              'div',
              { class: 'row wrap', style: { gap: '8px' } },
              ...RATINGS.map(([key, label]) =>
                el(
                  'button',
                  {
                    class: 'chip' + (s.ratings[key] ? ' active' : ''),
                    type: 'button',
                    onclick: () => {
                      store.setRating(key, !store.settings.ratings[key]);
                      render();
                    },
                  },
                  label
                )
              )
            )
          )
        : el('div', { class: 'hint', style: { marginTop: '8px' } }, 'e926 only serves safe-rated posts.')
    );

    /* Blacklist */
    const blacklist = section(
      'Blacklist',
      el('p', { class: 'hint', style: { margin: '0 0 8px' } }, 'Hide posts with these tags. One tag per line. Prefix a tag with - to subtract a tag group.'),
      el(
        'div',
        { class: 'field' },
        el('textarea', {
          placeholder: 'gore\nscat\n-ratings',
          value: (s.blacklist || []).join('\n'),
          oninput: (e) => {
            const entries = e.target.value.split(/\n+/).map((t) => t.trim()).filter(Boolean);
            store.setSetting('blacklist', entries);
          },
        })
      ),
      s.blacklist.length
        ? el('div', { class: 'hint' }, `${s.blacklist.length} tag${s.blacklist.length === 1 ? '' : 's'} blocked`)
        : null
    );

    /* Appearance */
    const appearance = section(
      'Appearance',
      segmentedRow({
        title: 'Theme',
        options: [
          ['system', 'System'],
          ['dark', 'Dark'],
          ['light', 'Light'],
        ],
        value: s.theme,
        onchange: (theme) => {
          store.setSetting('theme', theme);
          app.applyTheme();
        },
      }),
      segmentedRow({
        title: 'Columns',
        options: [
          [0, 'Auto'],
          [2, '2'],
          [3, '3'],
          [4, '4'],
        ],
        value: Number(s.columns) || 0,
        onchange: (cols) => {
          store.setSetting('columns', Number(cols));
          toast('Columns updated — reopen a view to apply', '', 2200);
        },
      }),
      segmentedRow({
        title: 'Thumbnails',
        options: [
          ['preview', 'Small'],
          ['sample', 'Large'],
        ],
        value: s.thumbQuality,
        onchange: (q) => {
          store.setSetting('thumbQuality', q);
          toast('Thumbnail quality updated', '', 2000);
        },
      }),
      segmentedRow({
        title: 'Media quality',
        options: [
          ['low', 'Data saver'],
          ['auto', 'Auto'],
          ['original', 'Original'],
        ],
        value: s.mediaQuality,
        onchange: (q) => store.setSetting('mediaQuality', q),
      })
    );

    /* Behavior */
    const behavior = section(
      'Behavior',
      switchRow({
        title: 'Show scores on thumbnails',
        checked: s.showScores,
        onchange: (v) => {
          store.setSetting('showScores', v);
          toast('Applies to new grids', '', 1800);
        },
      }),
      switchRow({
        title: 'Autoplay videos',
        sub: 'Start videos automatically when opened',
        checked: s.autoplayVideo,
        onchange: (v) => store.setSetting('autoplayVideo', v),
      }),
      switchRow({
        title: 'Fullscreen button in viewer',
        sub: 'Show a fullscreen button where the browser supports it (hidden on iPhone, which cannot fullscreen a web page)',
        checked: s.immersiveView,
        onchange: (v) => store.setSetting('immersiveView', v),
      }),
      switchRow({
        title: 'Hide viewed posts',
        sub: 'Filter out posts you have already opened',
        checked: s.hideViewed,
        onchange: (v) => {
          store.setSetting('hideViewed', v);
          toast('Applies to new searches', '', 1800);
        },
      }),
      el(
        'div',
        { class: 'field', style: { paddingTop: '14px' } },
        el('label', {}, 'Default home search'),
        el('input', {
          type: 'text',
          value: s.defaultSearch,
          placeholder: 'e.g. order:id_desc rating:s',
          oninput: (e) => store.setSetting('defaultSearch', e.target.value.trim()),
        })
      )
    );

    /* Data */
    const data = section(
      'Data',
      el('div', { class: 'hint', style: { marginBottom: '10px' } }, `${store.seen.length} viewed posts remembered · ${store.savedSearches.length} saved searches`),
      el(
        'div',
        { class: 'row wrap', style: { gap: '8px' } },
        el('button', { class: 'btn btn-sm', onclick: exportData }, icon('download'), 'Export'),
        el('button', { class: 'btn btn-sm', onclick: importData }, icon('arrow-up'), 'Import'),
        el(
          'button',
          {
            class: 'btn btn-sm',
            onclick: () => {
              store.clearSeen();
              toast('View history cleared', 'success');
              render();
            },
          },
          icon('eye'),
          'Clear history'
        ),
        el(
          'button',
          {
            class: 'btn btn-sm btn-danger',
            onclick: async () => {
              const ok = await confirmDialog({ title: 'Reset FurBrowse?', message: 'This clears settings, saved searches, and history on this device.', confirmText: 'Reset everything', danger: true });
              if (!ok) return;
              store.resetAll();
              api.clearCache();
              app.applyTheme();
              render();
              toast('Reset complete', 'success');
            },
          },
          icon('trash'),
          'Reset'
        )
      )
    );

    const about = section(
      'About',
      el('p', { class: 'hint', style: { margin: 0 } }, 'FurBrowse is an unofficial, open-source client for e926.net and e621.net. Content belongs to its respective creators.'),
      el(
        'div',
        { class: 'row', style: { gap: '8px', marginTop: '10px', flexWrap: 'wrap' } },
        el('a', { class: 'btn btn-sm btn-ghost', href: 'https://e926.net/help/api', target: '_blank', rel: 'noopener' }, 'API docs'),
        el('a', { class: 'btn btn-sm btn-ghost', href: 'https://e926.net/static/terms_of_service', target: '_blank', rel: 'noopener' }, 'Terms')
      ),
      el('div', { class: 'hint', style: { marginTop: '10px' } }, 'Version ' + (window.__FURBROWSE_VERSION || '1.0.0'))
    );

    body.append(account, site, blacklist, appearance, behavior, data, about);
  }

  function exportData() {
    const text = store.exportData();
    const blob = new Blob([text], { type: 'application/json' });
    const link = el('a', { href: URL.createObjectURL(blob), download: 'furbrowse-backup.json' });
    document.body.append(link);
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(link.href);
      link.remove();
    }, 10_000);
    toast('Backup downloaded', 'success');
  }

  function importData() {
    const input = el('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' } });
    document.body.append(input);
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      try {
        const text = await file.text();
        store.importData(text);
        api.clearCache();
        app.applyTheme();
        render();
        toast('Backup restored', 'success');
      } catch (err) {
        toast('Invalid backup file', 'error');
      }
    });
    input.click();
  }

  app.setHeader({
    title: 'Settings',
    subtitle: hostLabel(),
    back: true,
  });

  root.append(body);
  render();

  return { el: root };
}
