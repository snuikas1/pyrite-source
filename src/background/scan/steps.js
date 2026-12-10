import { classifyAccounts } from '../chain/accounts.js';
import { checkLp } from '../chain/lp.js';
import { checkMint } from '../chain/mint.js';
import { checkPumpCurve } from '../chain/pump.js';
import { resolveCoin } from '../chain/resolve.js';
import { checkCerts } from '../services/certspotter.js';
import { checkDns } from '../services/dns.js';
import { checkDomainAge } from '../services/rdap.js';
import { fetchSite } from '../site/fetch-site.js';
import { classifySite } from '../web/classify-site.js';
import { checkPinned, checkProfile, checkStatus, checkTimeline } from '../x/fetch.js';
import { checkHandlePair } from '../x/handle-history.js';
import { xRefs } from '../x/refs.js';

const SITE_STEPS = {
  classifySite,
  checkDns,
  checkDomainAge,
  checkCerts,
  fetchSite,
};

const CHAIN_STEPS = {
  resolveCoin,
  checkMint,
  classifyAccounts,
  checkPumpCurve,
  checkLp,
};

const X_STEPS = {
  xRefs,
  checkProfile,
  checkTimeline,
  checkStatus,
  checkPinned,
  checkHandlePair,
};

export const STEPS = {
  ...SITE_STEPS,
  ...X_STEPS,
  ...CHAIN_STEPS,
};
