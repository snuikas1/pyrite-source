// Fake extension APIs for the content script on a test page (proof (d)). Added with page.addInitScript, with
// { storage, hide } as its argument. Records what the content script posts and keeps its shadow roots for reading.
// hide: selectors of elements a later build adds (expected.mjs PAGE_HIDE), hidden in the shadow root like the motion
// sheet below and left out of the markup the snapshot reads.
(({ storage, hide = [] }) => {
  const pyrite = { posts: [], roots: [], listeners: [], disconnects: [] };
  globalThis.__pyrite = pyrite;
  pyrite.deliver = (message) => pyrite.listeners.forEach((f) => f(JSON.parse(JSON.stringify(message))));
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    const root = attach.call(this, init);
    pyrite.roots.push(root);
    return root;
  };
  // no motion inside Pyrite's shadow root, as Playwright's animations: 'disabled' does for the document: every
  // transition and the panel's fade-in show their end state at once. The sheet rides along whenever the content
  // script sets its sheets, and reading adoptedStyleSheets leaves it out.
  const noMotion = new CSSStyleSheet();
  noMotion.replaceSync('*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }');
  const hidden = new CSSStyleSheet();
  if (hide.length > 0) hidden.replaceSync(`${hide.join(', ')} { display: none !important; }`);
  const ours = hide.length > 0 ? [noMotion, hidden] : [noMotion];
  const sheets = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'adoptedStyleSheets');
  Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', {
    configurable: true,
    get() {
      return sheets.get.call(this).filter((sheet) => !ours.includes(sheet));
    },
    set(list) {
      sheets.set.call(this, [...list, ...ours]);
    },
  });
  // a root's markup, less the hidden elements: read from a copy of its nodes
  const markup = (root) => {
    if (hide.length === 0) return root.innerHTML;
    const copy = document.createElement('div');
    for (const node of root.childNodes) copy.append(node.cloneNode(true));
    copy.querySelectorAll(hide.join(', ')).forEach((e) => e.remove());
    return copy.innerHTML;
  };
  let uuid = 0;
  crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`;
  const event = () => {
    const set = new Set();
    return { addListener: (f) => set.add(f), removeListener: (f) => set.delete(f), hasListener: (f) => set.has(f), fire: (...a) => set.forEach((f) => f(...a)) };
  };
  const onChanged = event();
  const area = (name, data) => ({
    get: async (keys) => {
      if (keys == null) return { ...data };
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const out = {};
      for (const k of list) if (k in data) out[k] = JSON.parse(JSON.stringify(data[k]));
      return out;
    },
    set: async (items) => {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: v };
        data[k] = JSON.parse(JSON.stringify(v));
      }
      onChanged.fire(changes, name);
    },
    remove: async (keys) => {
      for (const k of typeof keys === 'string' ? [keys] : keys) delete data[k];
    },
  });
  globalThis.chrome = {
    runtime: {
      id: 'hegfbajilkihmgclmnajpkhckogfplni',
      getManifest: () => ({ version: '0.2.23', manifest_version: 3 }),
      getURL: (p) => `chrome-extension://hegfbajilkihmgclmnajpkhckogfplni/${p}`,
      connect: ({ name }) => ({
        name,
        postMessage: (m) => pyrite.posts.push({ port: name, message: JSON.parse(JSON.stringify(m)) }),
        onMessage: { addListener: (f) => pyrite.listeners.push(f), removeListener() {} },
        onDisconnect: { addListener: (f) => pyrite.disconnects.push(f), removeListener() {} },
        disconnect() {},
      }),
      onMessage: event(),
    },
    storage: { local: area('local', storage.local ?? {}), session: area('session', storage.session ?? {}), onChanged },
  };
  // what the proof compares: every shadow root's markup and adopted styles, and the page's own body
  pyrite.snapshot = () => ({
    roots: pyrite.roots.map((r) => ({
      host: r.host.tagName.toLowerCase(),
      hostStyle: r.host.getAttribute('style'),
      css: (r.adoptedStyleSheets ?? []).map((s) => [...s.cssRules].map((rule) => rule.cssText).join('\n')),
      html: markup(r),
    })),
    body: document.body.innerHTML,
    posts: pyrite.posts,
  });
})
