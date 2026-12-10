import { isBridgeMessage } from './protocol.js';

export const BridgeClient = class {
  state = 'off';
  detail = null;
  planUsage = null;
  model = null;
  effort = null;
  // what the bridge lets a deep check name (0.3.2): null from a bridge from before
  models = null;
  efforts = null;
  // whether the bridge offers the name check (0.3.18): false when it says its name files are missing, or when it is
  // a bridge from before 0.3.18 (it lists models but says nothing of the name check); null until it has said
  nameOffered = null;
  // whether it offers the launchpad check (0.3.30), the same way: false from a bridge from before 0.3.30
  launchpadOffered = null;
  port = null;
  switched = false;
  // what the next deep check will carry (0.3.11): its lookup limit, model and effort (each null for the bridge's own
  // default), null until the background has read them
  picks = null;
  waiting = new Map();
  deepStreams = new Map();
  open;
  lastError;
  changed;
  // 0.3.26: after a drop while switched on, the port is opened again after
  // each of these waits, three times at most; a state message from the helper starts the count again
  static RETRY_MS = [5_000, 30_000, 120_000];
  retries = 0;
  retryTimer = null;
  later;
  constructor(open, lastError = () => null, changed = () => {}, later = (run, ms) => setTimeout(run, ms)) {
    this.open = open;
    this.lastError = lastError;
    this.changed = changed;
    this.later = later;
  }
  reconnect() {
    if (!this.switched || this.retryTimer !== null || this.retries >= BridgeClient.RETRY_MS.length) {
      return;
    }
    const wait = BridgeClient.RETRY_MS[this.retries];
    this.retries += 1;
    this.retryTimer = this.later(() => {
      this.retryTimer = null;
      if (this.switched && this.port === null) {
        try {
          this.on();
        } catch {}
      }
    }, wait);
  }
  on() {
    this.switched = true;
    const port = this.openPort();
    this.sendPicks(port);
    port.postMessage({
      type: 'on',
    });
  }
  // The next check's settings, told to the bridge now if it is connected and again before every 'on' (0.3.11), so
  // the warm spare it starts at 'on' is already the check's. A bridge from before 0.3.11 ignores them.
  tell(picks) {
    this.picks = picks;
    if (this.port !== null) {
      this.sendPicks(this.port);
    }
  }
  sendPicks(port) {
    if (this.picks === null) {
      return;
    }
    port.postMessage({
      type: 'picks',
      lookups: this.picks.lookups,
      ...(this.picks.model !== null && {
        model: this.picks.model,
      }),
      ...(this.picks.effort !== null && {
        effort: this.picks.effort,
      }),
    });
  }
  off() {
    this.switched = false;
    if (this.port !== null) {
      return this.port.postMessage({
        type: 'off',
      });
    }
    this.state = 'off';
    this.detail = null;
    this.changed();
  }
  get switchedOn() {
    return this.switched;
  }
  // picks: the model and effort this check runs on (0.3.2), each null for the bridge's own default
  deep(id, evidence, lookups, stream, picks = { model: null, effort: null }) {
    if (!this.switched) {
      return Promise.resolve({
        type: 'failed',
        id,
        reason: 'off',
      });
    }
    let port = this.port;
    if (port === null) {
      port = this.openPort();
      this.sendPicks(port);
      port.postMessage({
        type: 'on',
      });
    }
    const result = new Promise((resolve) => {
      this.waiting.set(id, resolve);
      port.postMessage({
        type: 'deep',
        id,
        evidence,
        lookups,
        ...(picks.model !== null && {
          model: picks.model,
        }),
        ...(picks.effort !== null && {
          effort: picks.effort,
        }),
      });
    });
    if (stream !== undefined) {
      this.deepStreams.set(id, stream);
    }
    return result;
  }
  // The name check (0.3.18): its text and the coin's picture ({ media_type, data }, data in base64), on the popup's
  // picks as a deep check's are. Its lookups come to `stream.step` as a deep check's do.
  name(id, text, image, stream, picks = { model: null, effort: null }) {
    if (!this.switched || this.nameOffered === false) {
      return Promise.resolve({
        type: 'failed',
        id,
        reason: this.switched ? 'name unavailable' : 'off',
      });
    }
    let port = this.port;
    if (port === null) {
      port = this.openPort();
      this.sendPicks(port);
      port.postMessage({
        type: 'on',
      });
    }
    const result = new Promise((resolve) => {
      this.waiting.set(id, resolve);
      port.postMessage({
        type: 'name',
        id,
        text,
        image: {
          data: image.data,
          media_type: image.media_type,
        },
        ...(picks.model !== null && {
          model: picks.model,
        }),
        ...(picks.effort !== null && {
          effort: picks.effort,
        }),
      });
    });
    if (stream !== undefined) {
      this.deepStreams.set(id, stream);
    }
    return result;
  }
  // The launchpad check (0.3.30): its text, on the popup's picks as a deep check's are. Its lookups come to
  // `stream.step` as the name check's do.
  launchpad(id, text, stream, picks = { model: null, effort: null }) {
    if (!this.switched || this.launchpadOffered === false) {
      return Promise.resolve({
        type: 'failed',
        id,
        reason: this.switched ? 'launchpad unavailable' : 'off',
      });
    }
    let port = this.port;
    if (port === null) {
      port = this.openPort();
      this.sendPicks(port);
      port.postMessage({
        type: 'on',
      });
    }
    const result = new Promise((resolve) => {
      this.waiting.set(id, resolve);
      port.postMessage({
        type: 'launchpad',
        id,
        text,
        ...(picks.model !== null && {
          model: picks.model,
        }),
        ...(picks.effort !== null && {
          effort: picks.effort,
        }),
      });
    });
    if (stream !== undefined) {
      this.deepStreams.set(id, stream);
    }
    return result;
  }
  cancel(id) {
    if (this.waiting.has(id)) {
      this.port?.postMessage({
        type: 'cancel',
        id,
      });
    }
  }
  openPort() {
    this.port ??= this.connect();
    return this.port;
  }
  connect() {
    const port = this.open();
    port.onMessage.addListener((message) => this.receive(message));
    port.onDisconnect.addListener(() => {
      if (this.port === port) {
        this.port = null;
        this.state = 'error';
        this.detail = this.lastError() ?? 'bridge closed';
        for (const [id, resolve] of this.waiting) {
          resolve({
            type: 'failed',
            id,
            reason: 'disconnected',
          });
        }
        this.waiting.clear();
        this.deepStreams.clear();
        this.changed();
        this.reconnect();
      }
    });
    return port;
  }
  receive(message) {
    if (!isBridgeMessage(message)) {
      return;
    }
    if (message.type === 'state') {
      if (message.state !== 'error') {
        this.retries = 0;
      }
      this.state = message.state;
      this.detail = message.detail;
      if (message.model !== undefined) {
        this.model = message.model;
      }
      if (message.effort !== undefined) {
        this.effort = message.effort;
      }
      this.models = message.models ?? null;
      this.efforts = message.efforts ?? null;
      this.nameOffered = message.name === true ? true : message.models != null ? false : null;
      this.launchpadOffered = message.launchpad === true ? true : message.models != null ? false : null;
      this.changed();
      return;
    }
    if (message.type === 'deep_progress' || message.type === 'name_progress' || message.type === 'launchpad_progress' || message.type === 'deep_item') {
      const stream = this.waiting.has(message.id) ? this.deepStreams.get(message.id) : undefined;
      if (message.type !== 'deep_item') {
        stream?.step(message.kind, message.text);
      } else {
        stream?.item?.(message.list, message.index, message.item);
      }
      return;
    }
    if ((message.type === 'deep_result' || message.type === 'name_result' || message.type === 'launchpad_result') && message.planUsage) {
      this.planUsage = message.planUsage;
      this.changed();
    }
    const resolve = this.waiting.get(message.id);
    if (resolve) {
      this.waiting.delete(message.id);
      this.deepStreams.delete(message.id);
      resolve(message);
    }
  }
};
