<!-- DRAFT for review. Not published. Versions are those in package-lock.json and vendor/README.md on 2026-12-10; recheck on the version this ships with. -->
# Third-party notices

Pyrite's own code is under the MIT licence (see `LICENSE`). The extension that Pyrite builds also contains the third-party code below, each under the MIT licence. Their copyright notices and licence texts follow, as their licences require. The build and test tools in `devDependencies` (esbuild, Babel, Prettier, oxc-minify, Playwright) are not part of what ships.

| Code | Where it comes from | In Pyrite |
|---|---|---|
| tldts 7.4.13 and tldts-core 7.4.13 | npm, https://github.com/remusao/tldts | public-suffix parsing for the site, domain-age and safe-fetch checks (npm dependency) |
| WXT runtime files (`browser`, `define-background`, `define-content-script`, `content-script-context`, `match-patterns`, logger, custom events, location watcher, entrypoint wrappers) | https://github.com/wxt-dev/wxt, copied unchanged into `vendor/wxt/` | the extension's start-up wrappers |
| @wxt-dev/browser 0.2.2 | https://github.com/wxt-dev/wxt, copied unchanged into `vendor/wxt-dev-browser/` | the `browser` API wrapper |
| Vite 7.1.12 `modulepreload-polyfill` | https://github.com/vitejs/vite, copied unchanged into `vendor/vite/` | one small polyfill function. Vite's full licence file, with the notices of the code Vite itself bundles, is `vendor/vite/LICENSE.md`. |

`@webext-core/match-patterns` 2.0.0 is installed so the build can resolve an import, but none of its code ends up in the extension.

## tldts and tldts-core

Copyright (c) 2017 Thomas Parisot, 2018 Rémi Berson

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## WXT and @wxt-dev/browser

MIT License

Copyright (c) 2023 Aaron

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Vite

MIT License

Copyright (c) 2019-present, VoidZero Inc. and Vite contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
