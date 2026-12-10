import {
  MARK_CSS,
  PANEL_CSS,
  PILL_CSS,
  POPUP_CSS,
  REDUCED_MOTION_CSS,
  cssVar,
  tokenBlock,
} from '../shared/ui/styles.js';

export const POPUP_PAGE_CSS = `${tokenBlock(':root')}body { margin: 0; background: ${cssVar('panel-surface')}; }\n[hidden] { display: none !important; }\n${MARK_CSS}${PILL_CSS}${PANEL_CSS}${POPUP_CSS}${REDUCED_MOTION_CSS}`;
