import { safeHttpUrl } from './deep-result.js';
import { isValidReceipt } from './receipts.js';

const encode = encodeURIComponent;

const RECEIPT_LINKS = {
  solscan_account: {
    host: 'solscan.io',
    url: (receipt) => `https://solscan.io/account/${encode(receipt.address)}`,
  },
  x_post: {
    host: 'x.com',
    url: (receipt) => `https://x.com/${encode(receipt.handle)}/status/${encode(receipt.id)}`,
  },
  x_profile: {
    host: 'x.com',
    url: (receipt) => `https://x.com/${encode(receipt.handle)}`,
  },
  site_page: {
    host: (receipt) => receipt.host,
    url: (receipt) => `https://${receipt.host}${receipt.path}`,
  },
  // 0.3.3: the coin's page on Axiom, where traders trade (its address there is the pool's)
  axiom_pool: {
    host: 'axiom.trade',
    url: (receipt) => `https://axiom.trade/meme/${encode(receipt.address)}`,
  },
};

const RECEIPT_LABELS = {
  axiom_pool: 'axiom ↗',
  solscan_account: 'account ↗',
  x_post: 'post ↗',
  x_profile: 'profile ↗',
  site_page: (receipt) => `opens the coin's site ${receipt.host}`,
};

function receiptUrl(receipt) {
  if (!isValidReceipt(receipt)) {
    return null;
  }
  const link = RECEIPT_LINKS[receipt.template];
  const url = safeHttpUrl(link.url(receipt));
  if (url === null) {
    return null;
  }
  const host = typeof link.host === 'string' ? link.host : link.host(receipt);
  return new URL(url).hostname === host ? url : null;
}

function receiptChip(receipt) {
  const url = receiptUrl(receipt);
  if (url === null) {
    return null;
  }
  const r = receipt;
  const label = RECEIPT_LABELS[r.template];
  return {
    label: typeof label === 'string' ? label : label(r),
    url,
  };
}

export function receiptChips(receipts) {
  const chips = [];
  for (const receipt of receipts) {
    const chip = receiptChip(receipt);
    if (chip !== null && !chips.some((existing) => existing.url === chip.url)) {
      chips.push(chip);
    }
  }
  return chips;
}
