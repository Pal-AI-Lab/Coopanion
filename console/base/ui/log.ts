/** 有行数上限的滚动日志；超出时删除最早行。仅在贴底时随新增内容滚动，上翻后暂停，返回底部后恢复。 */

import type {
  WebUiLog,
  WebUiLogOptions,
  WebUiLogTone,
} from 'cortico/web/shared/client-panel.ts';
import { h } from './dom.ts';
import { stayBottom } from './stay-bottom.ts';

/** 缺省上限。四百行足够翻一阵子，又不至于让布局开始喘。 */
const LOG_MAX_LINES = 400;

/** 缺省贴底容差,与 client-panel.ts 的约定一致。 */
const LOG_STICK_PX = 24;

/** 缺省高度。给了限高才会滚，粘滞也才有意义。 */
const LOG_MAX_HEIGHT = '240px';

/** tone → class。`plain` 与不给一样落中性 `.logline`。 */
function lineClass(tone?: WebUiLogTone): string {
  return tone && tone !== 'plain' ? 'logline ' + tone : 'logline';
}

export function log(doc: Document, signal: AbortSignal, opts?: WebUiLogOptions): WebUiLog {
  const o = opts ?? {};
  const max = Math.max(1, Math.floor(o.max ?? LOG_MAX_LINES));
  const el = h(doc, 'div', o.variant === 'conversation' ? 'logview conversation' : 'logview');
  el.setAttribute('style', 'max-height:' + (o.maxHeight ?? LOG_MAX_HEIGHT));

  // 空态是一个独立节点、且在第一行进来时就摘掉:留着它当孩子的话,环形裁剪
  // 从头摘的第一个就是它,行数从此少算一行。
  let empty: HTMLElement | null = null;
  const showEmpty = (): void => {
    if (!o.empty || empty) return;
    empty = h(doc, 'div', 'placeholder', o.empty);
    el.appendChild(empty);
  };
  const hideEmpty = (): void => {
    empty?.remove();
    empty = null;
  };
  showEmpty();

  const end = stayBottom(el, signal, { threshold: o.stickThreshold ?? LOG_STICK_PX });

  return {
    el,
    append(line, tone) {
      hideEmpty();
      const row = h(doc, 'div', lineClass(tone), line);
      el.appendChild(row);
      while (el.children.length > max) el.children[0].remove();
      end.follow();
      return row;
    },
    clear() {
      while (el.children.length) el.children[0].remove();
      empty = null;
      showEmpty();
      // 清空之后重新粘住:一个空的日志框谈不上"用户正在往上翻"
      end.toEnd();
    },
    get count(): number {
      return empty ? 0 : el.children.length;
    },
    get stuck(): boolean {
      return end.stuck;
    },
    scrollToEnd: end.toEnd,
  };
}
