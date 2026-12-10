// Shared by the browser proofs: serves a build's extension folder (plus test files) to a page through Playwright's
// router, so no port is opened, and compares screenshots.
import { readFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

export const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.css': 'text/css' };

// files: { '/path': absolute file } served first; everything else from `dir`
export async function serve(page, origin, dir, files = {}) {
  await page.route(`${origin}/**`, (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    const file = files[path] ?? join(dir, normalize(path).replace(/^([/\\])+/, ''));
    if (!files[path] && !resolve(file).startsWith(resolve(dir))) return route.fulfill({ status: 403 });
    try {
      return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
}

// pixel comparison inside the browser: decodes both PNGs and counts differing pixels
export async function pixelDiff(page, a, b) {
  if (a.equals(b)) return { same: true, differing: 0 };
  return page.evaluate(
    async ([x, y]) => {
      const load = async (b64) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(img.width, img.height);
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
      };
      const [p, q] = [await load(x), await load(y)];
      if (p.w !== q.w || p.h !== q.h) return { same: false, differing: -1, size: [p.w, p.h, q.w, q.h] };
      let n = 0;
      for (let i = 0; i < p.d.length; i += 4) if (p.d[i] !== q.d[i] || p.d[i + 1] !== q.d[i + 1] || p.d[i + 2] !== q.d[i + 2] || p.d[i + 3] !== q.d[i + 3]) n++;
      return { same: n === 0, differing: n };
    },
    [a.toString('base64'), b.toString('base64')],
  );
}
