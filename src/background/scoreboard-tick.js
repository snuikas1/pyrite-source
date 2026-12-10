// When the verdict scoreboard (scoreboard.js) looks up prices: after a scan or a deep check ends, and on the axiom.trade
// tab's tick every few minutes, only while no scan and no deep check runs.
import { runningDeep } from './deep/run.js';
import { scansRunning } from './scan/port-scan.js';
import { priceTick } from './scoreboard.js';
import { localStore, scanCtx } from './state.js';

let ticking = null;

export const idle = () => runningDeep === null && scansRunning() === 0;

export function scoreboardTick() {
  ticking ??= priceTick(scanCtx, localStore, idle)
    .catch(() => 0)
    .finally(() => {
      ticking = null;
    });
  return ticking;
}
