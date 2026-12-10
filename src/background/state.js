import { BridgeClient } from './bridge/client.js';
import { NATIVE_HOST } from './bridge/protocol.js';
import { createFactStore } from './scan/fact-cache.js';
import { createSafeFetch } from './web/safe-fetch.js';
import { browser } from 'wxt/browser';

export const localStore = browser.storage.local;

export const scanCtx = {
  fetch: createSafeFetch(),
  store: localStore,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export const bridge = new BridgeClient(
  () => browser.runtime.connectNative(NATIVE_HOST),
  () => browser.runtime.lastError?.message ?? null,
  () => {
    const { state, detail, planUsage, model, effort, models, efforts } = bridge;
    browser.storage.session.set({
      claudeState: {
        state,
        detail,
        planUsage,
        model,
        effort,
        // what the popup's pickers may offer (0.3.2); left out for a bridge from before
        ...(models !== null && {
          models,
        }),
        ...(efforts !== null && {
          efforts,
        }),
      },
    });
  },
);

export const factStore = createFactStore(browser.storage.session, () => Date.now());
