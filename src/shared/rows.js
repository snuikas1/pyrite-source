import { lastRowPerKey } from './pill.js';

export const PAIR_KEY_PREFIX = 'pair:';

const isWaitingRow = (row) => row.row === 'site' && row.slot1.state === 'waiting_for_index';

export function mergeRows(rows, message) {
  return lastRowPerKey([...rows.filter((row) => !(message.stage === 'resolve' && isWaitingRow(row))), ...message.rows]);
}

// the scan's stages in the order run-scan.js first sends them
const STAGE_ORDER = ['resolve', 'site', 'links', 'pictures'];

// 0.3.10: a scan's rows as its stages come in, for one scan (a new scan takes a new one). Since 0.3.10 the links
// stage can come twice (again once the X timeline is read, when its rows changed) and the pictures stage can come
// between the two (0.3.10 review: and the site, links and pictures stages again once Jupiter's late reads land), so
// each stage's latest rows replace that stage's earlier ones (a row the timeline took away goes), and the stages are
// put together in their own order. With each stage sent once, in order, as 0.3.9 sent them, this gives what mergeRows
// gives (the resolve stage's waiting row replaced by its next rows).
export function stageRows() {
  const byStage = new Map();
  return (message) => {
    byStage.set(message.stage, message.rows);
    const stages = [
      ...STAGE_ORDER.filter((stage) => byStage.has(stage)),
      ...[...byStage.keys()].filter((stage) => !STAGE_ORDER.includes(stage)),
    ];
    return lastRowPerKey(stages.flatMap((stage) => byStage.get(stage)));
  };
}
