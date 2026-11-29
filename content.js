(() => {
  'use strict';

  if (window.__wbAnnotatorLoaded) return;
  window.__wbAnnotatorLoaded = true;

  const ID_ATTR = 'data-wb-anno-id';
  const NOTE_ATTR = 'data-wb-note';
  const TEXT_ATTR = 'data-wb-text';
  const MARK_CLASS = 'wb-anno-mark';
  const HOST_ID = 'wb-anno-root';
  const UI_ROOT_ATTR = 'data-wb-annotator-ui';

  const annotations = new Map();
  let counter = 0;
  let ui = null;
  let pendingRange = null;
  let pendingText = '';
  let editingId = null;

  /* ---------------- 工具函数 ---------------- */

  function cssEscape(value) {
    if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(value);
    const text = String(value);
    let escaped = '';
    for (let index = 0; index < text.length; index += 1) {
      const character = text.charAt(index);
      const code = text.charCodeAt(index);
      const digit = code >= 48 && code <= 57;
      if (code === 0) {
        escaped += '\uFFFD';
      } else if (code <= 31 || code === 127 || (index === 0 && digit) ||
          (index === 1 && digit && text.charAt(0) === '-')) {
        escaped += '\\' + code.toString(16) + ' ';
      } else if (index === 0 && character === '-' && text.length === 1) {
        escaped += '\\-';
      } else if (code >= 128 || character === '-' || character === '_' ||
          (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ||
          (code >= 97 && code <= 122)) {
        escaped += character;
      } else {
        escaped += '\\' + character;
      }
    }
    return escaped;
  }

  function cssString(value) {
    return '"' + String(value)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\a ')
      .replace(/\r/g, '\\d ')
      .replace(/\f/g, '\\c ') + '"';
  }

  function xpathString(value) {
    const text = String(value);
    if (!text.includes("'")) return "'" + text + "'";
    if (!text.includes('"')) return '"' + text + '"';

    const parts = [];
    text.split("'").forEach((part, index, all) => {
      if (part) parts.push("'" + part + "'");
      if (index < all.length - 1) parts.push('"\'"');
    });
    return 'concat(' + parts.join(', ') + ')';
  }

  function findMarksById(id) {
    return Array.from(document.querySelectorAll('mark.' + MARK_CLASS + '[' + ID_ATTR + ']'))
      .filter((mark) => mark.getAttribute(ID_ATTR) === id);
  }

  function findMarkById(id) {
    return findMarksById(id)[0] || null;
  }

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return '';
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const tag = cur.tagName.toLowerCase();
      if (tag === 'html') break;
      if (cur.id && document.querySelectorAll('#' + cssEscape(cur.id)).length === 1) {
        parts.unshift('#' + cssEscape(cur.id));
        break;
      }
      let part = tag;
      const parent = cur.parentElement;
      if (parent) {
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
        if (sameTag.length > 1) part += ':nth-of-type(' + (sameTag.indexOf(cur) + 1) + ')';
      }
      parts.unshift(part);
      cur = parent;
    }
    return parts.join(' > ');
  }

  function xPath(el) {
    if (!el || el.nodeType !== 1) return '';
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const tag = cur.tagName.toLowerCase();
      if (tag === 'html') break;
      if (cur.id && document.querySelectorAll('#' + cssEscape(cur.id)).length === 1) {
        parts.unshift('//*[@id=' + xpathString(cur.id) + ']');
        break;
      }
      let part = tag;
      const parent = cur.parentElement;
      if (parent) {
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
        part += '[' + (sameTag.length > 1 ? sameTag.indexOf(cur) + 1 : 1) + ']';
      }
      parts.unshift(part);
      cur = parent;
    }
    return '/' + parts.join('/');
  }

  function buildTarget(mark) {
    const host = mark.parentElement || mark;
    const id = mark.getAttribute(ID_ATTR) || '';
    return {
      markSelector: 'mark.' + MARK_CLASS + '[' + ID_ATTR + '=' + cssString(id) + ']',
      elementSelector: cssPath(host),
      xpath: xPath(host),
      tag: host.tagName ? host.tagName.toLowerCase() : '',
      outerHTMLSnippet: (host.outerHTML || '').slice(0, 800)
    };
  }

  function nextId() {
    let id;
    do {
      counter += 1;
      id = 'wb-' + counter;
    } while (findMarkById(id) || annotations.has(id));
    return id;
  }

  function stamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  /* ---------------- 从已有 DOM 恢复标注状态 ---------------- */

  function syncFromDOM() {
    const marks = Array.from(document.querySelectorAll('mark.' + MARK_CLASS + '[' + ID_ATTR + ']'));
    const seen = new Set();
    marks.forEach((mark) => {
      const id = mark.getAttribute(ID_ATTR) || '';
      if (!id || seen.has(id)) return;
      seen.add(id);
      const num = parseInt(id.replace(/^wb-/, ''), 10);
      if (!isNaN(num) && num > counter) counter = num;
      const previous = annotations.get(id);
      annotations.set(id, {
        id: id,
        selectedText: mark.getAttribute(TEXT_ATTR) || mark.textContent,
        note: mark.getAttribute(NOTE_ATTR) || '',
        target: buildTarget(mark),
        createdAt: (previous && previous.createdAt) || mark.getAttribute('data-wb-created-at') || ''
      });
    });
    Array.from(annotations.keys()).forEach((id) => {
      if (!seen.has(id)) annotations.delete(id);
    });
  }

  /* ---------------- DOM 操作 ---------------- */

  function wrapRange(range, id, note, text) {
    const existingMarks = document.querySelectorAll('mark.' + MARK_CLASS);
    if (Array.from(existingMarks).some((existingMark) => range.intersectsNode(existingMark))) {
      throw new Error('选区覆盖了已有标注，请重新选择未标注的文字');
    }

    const root = range.commonAncestorContainer;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes = root.nodeType === Node.TEXT_NODE ? [root] : [];
    let node;
    while ((node = walker.nextNode())) textNodes.push(node);

    const segments = textNodes.filter((textNode) => range.intersectsNode(textNode)).map((textNode) => ({
      node: textNode,
      start: range.startContainer === textNode ? range.startOffset : 0,
      end: range.endContainer === textNode ? range.endOffset : textNode.length
    })).filter((segment) => segment.end > segment.start);

    if (!segments.length) throw new Error('无法识别选区中的文字，请重新选择');

    const marks = [];
    const createdAt = stamp();
    try {
      segments.slice().reverse().forEach((segment) => {
        if (segment.end < segment.node.length) segment.node.splitText(segment.end);
        const selectedNode = segment.start > 0
          ? segment.node.splitText(segment.start)
          : segment.node;
        const mark = document.createElement('mark');
        mark.className = MARK_CLASS;
        mark.setAttribute(ID_ATTR, id);
        mark.setAttribute(NOTE_ATTR, note || '');
        mark.setAttribute(TEXT_ATTR, text);
        mark.setAttribute('data-wb-created-at', createdAt);
        mark.title = note ? '标注：' + note : '标注';
        selectedNode.parentNode.replaceChild(mark, selectedNode);
        mark.appendChild(selectedNode);
        marks.push(mark);
      });
    } catch (error) {
      marks.forEach(unwrap);
      throw new Error('选区无法包裹，页面文字已恢复，请重新选择');
    }
    return marks.reverse();
  }

  function unwrap(mark) {
    if (!mark || !mark.parentNode) return;
    const parent = mark.parentNode;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    if (parent.normalize) parent.normalize();
  }

  function updateMark(mark, note, text) {
    mark.setAttribute(NOTE_ATTR, note || '');
    if (text !== undefined) mark.setAttribute(TEXT_ATTR, text);
    mark.title = note ? '标注：' + note : '标注';
  }

  /* ---------------- Shadow DOM UI ---------------- */

  const STYLES = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; }
    * { box-sizing: border-box; }
    .wb-fab {
      position: fixed; z-index: 2147483647;
      background: #1d4ed8; color: #fff; border: 0; border-radius: 999px;
      padding: 7px 14px; font-size: 13px; font-weight: 600; line-height: 1;
      cursor: pointer; box-shadow: 0 6px 18px rgba(15, 23, 42, .28);
      white-space: nowrap;
    }
    .wb-fab:hover { background: #1e40af; }
    .wb-panel {
      position: fixed; z-index: 2147483647; width: 320px;
      background: #fff; color: #0f172a; border: 1px solid #e2e8f0;
      border-radius: 12px; box-shadow: 0 12px 40px rgba(15, 23, 42, .22);
      padding: 14px; font-size: 13px; line-height: 1.5;
    }
    .wb-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
    .wb-title { font-weight: 700; font-size: 14px; }
    .wb-close { border: 0; background: transparent; color: #64748b; font-size: 18px; cursor: pointer; line-height: 1; padding: 0 4px; }
    .wb-preview {
      background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;
      padding: 7px 9px; max-height: 64px; overflow: auto;
      color: #475569; font-size: 12px; margin-bottom: 9px;
      word-break: break-all;
    }
    .wb-label { display: block; font-size: 12px; color: #475569; margin-bottom: 5px; }
    .wb-textarea {
      width: 100%; min-height: 76px; resize: vertical;
      border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px;
      font: inherit; color: #0f172a; outline: none;
    }
    .wb-textarea:focus { border-color: #2563eb; box-shadow: 0 0 0 2px rgba(37,99,235,.15); }
    .wb-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 11px; }
    .wb-btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 6px; padding: 6px 12px; font: inherit; font-size: 12px; cursor: pointer; }
    .wb-btn:hover { background: #f1f5f9; }
    .wb-btn.primary { background: #2563eb; border-color: #2563eb; color: #fff; }
    .wb-btn.primary:hover { background: #1d4ed8; }
    .wb-btn.danger { color: #b91c1c; border-color: #fecaca; margin-right: auto; }
    .wb-btn.danger:hover { background: #fef2f2; }
  `;

  function ensureUI() {
    if (ui) {
      if (!ui.host.isConnected) document.body.appendChild(ui.host);
      return ui;
    }
    let host = document.querySelector('[' + UI_ROOT_ATTR + ']');
    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.setAttribute(UI_ROOT_ATTR, '');
      document.body.appendChild(host);
    }
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = STYLES;
    root.appendChild(style);

    const fab = document.createElement('button');
    fab.className = 'wb-fab';
    fab.textContent = '＋ 标注选中文字';
    fab.hidden = true;
    root.appendChild(fab);

    const panel = document.createElement('div');
    panel.className = 'wb-panel';
    panel.hidden = true;

    const head = document.createElement('div');
    head.className = 'wb-head';
    const title = document.createElement('span');
    title.className = 'wb-title';
    title.textContent = '添加标注';
    const close = document.createElement('button');
    close.className = 'wb-close';
    close.type = 'button';
    close.textContent = '×';
    head.appendChild(title);
    head.appendChild(close);

    const preview = document.createElement('div');
    preview.className = 'wb-preview';
    const label = document.createElement('label');
    label.className = 'wb-label';
    label.htmlFor = 'wb-annotation-note';
    label.textContent = '给 Agent 的修改说明';
    const textarea = document.createElement('textarea');
    textarea.className = 'wb-textarea';
    textarea.id = 'wb-annotation-note';
    textarea.placeholder = '例如：把这段文字改为「欢迎回来」，并保持按钮样式不变';
    const actions = document.createElement('div');
    actions.className = 'wb-actions';
    const del = document.createElement('button');
    del.className = 'wb-btn danger';
    del.type = 'button';
    del.textContent = '删除';
    const cancel = document.createElement('button');
    cancel.className = 'wb-btn';
    cancel.type = 'button';
    cancel.textContent = '取消';
    const save = document.createElement('button');
    save.className = 'wb-btn primary';
    save.type = 'button';
    save.textContent = '保存';
    actions.appendChild(del);
    actions.appendChild(cancel);
    actions.appendChild(save);

    panel.appendChild(head);
    panel.appendChild(preview);
    panel.appendChild(label);
    panel.appendChild(textarea);
    panel.appendChild(actions);
    root.appendChild(panel);

    fab.addEventListener('mousedown', (e) => e.preventDefault());
    fab.addEventListener('click', () => {
      const range = pendingRange;
      hideFab();
      if (range) openEditor(range, null, range.toString());
    });

    close.addEventListener('click', hidePanel);
    cancel.addEventListener('click', hidePanel);
    del.addEventListener('click', () => {
      if (editingId) {
        findMarksById(editingId).forEach(unwrap);
        annotations.delete(editingId);
      }
      hidePanel();
    });
    save.addEventListener('click', () => {
      const note = textarea.value.trim();
      if (editingId) {
        const marks = findMarksById(editingId);
        if (marks.length) {
          marks.forEach((mark) => updateMark(mark, note));
          const anno = annotations.get(editingId);
          if (anno) {
            anno.note = note;
            anno.target = buildTarget(marks[0]);
          }
        }
      } else if (pendingRange) {
        const text = pendingRange.toString();
        if (!pendingRange.startContainer.isConnected || !pendingRange.endContainer.isConnected ||
            !text.trim() || text !== pendingText) {
          ui.preview.textContent = '页面内容或选区已变化，请关闭后重新选择文字。';
          return;
        }
        const id = nextId();
        try {
          const marks = wrapRange(pendingRange, id, note, text);
          annotations.set(id, {
            id: id,
            selectedText: text,
            note: note,
            target: buildTarget(marks[0]),
            createdAt: marks[0].getAttribute('data-wb-created-at') || stamp()
          });
        } catch (error) {
          ui.preview.textContent = error.message;
          return;
        }
      }
      hidePanel();
    });

    ui = { host, root, fab, panel, title, preview, textarea, del };
    return ui;
  }

  function placeAtFixed(el, rect) {
    const width = el.offsetWidth || 320;
    const height = el.offsetHeight || 220;
    let left = rect.left + rect.width / 2 - width / 2;
    let top = rect.bottom + 10;
    left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
    if (top + height > window.innerHeight - 12) {
      top = Math.max(12, rect.top - height - 10);
    }
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }

  function hideFab() {
    if (ui) ui.fab.hidden = true;
    pendingRange = null;
    pendingText = '';
  }

  function hidePanel() {
    if (!ui) return;
    ui.panel.hidden = true;
    ui.textarea.value = '';
    editingId = null;
    pendingRange = null;
    pendingText = '';
  }

  function openEditor(range, id, text, note) {
    const u = ensureUI();
    pendingRange = range;
    pendingText = range ? range.toString() : '';
    editingId = id;
    u.title.textContent = id ? '编辑标注' : '添加标注';
    u.preview.textContent = text || '（选区为空）';
    u.textarea.value = note || '';
    u.del.hidden = !id;
    u.panel.hidden = false;
    const rect = range && range.getBoundingClientRect
      ? range.getBoundingClientRect()
      : { left: window.innerWidth / 2 - 160, bottom: 80, top: 80, width: 0, height: 0 };
    placeAtFixed(u.panel, rect);
    setTimeout(() => u.textarea.focus(), 0);
  }

  /* ---------------- 选区交互 ---------------- */

  function inMark(node) {
    let cur = node;
    while (cur) {
      if (cur.nodeType === 1 && cur.classList && cur.classList.contains(MARK_CLASS)) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  document.addEventListener('mouseup', (e) => {
    setTimeout(() => {
      if (ui && ui.host.contains(e.target)) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        hideFab();
        return;
      }
      if (inMark(sel.anchorNode) || inMark(sel.focusNode)) {
        hideFab();
        return;
      }
      const text = sel.toString().trim();
      if (!text) {
        hideFab();
        return;
      }
      const u = ensureUI();
      pendingRange = sel.getRangeAt(0).cloneRange();
      pendingText = sel.toString();
      u.fab.hidden = false;
      placeAtFixed(u.fab, pendingRange.getBoundingClientRect());
    }, 10);
  });

  document.addEventListener('mousedown', (e) => {
    if (!ui) return;
    // Shadow DOM 内的事件在 document 上会被重定向为 host，用 host.contains 统一判断
    if (!ui.host.contains(e.target)) hideFab();
  });

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!target || !target.closest) return;
    if (ui && ui.host.contains(target)) return;
    const mark = target.closest('mark.' + MARK_CLASS + '[' + ID_ATTR + ']');
    if (!mark) return;
    e.preventDefault();
    const id = mark.getAttribute(ID_ATTR);
    const anno = annotations.get(id) || {
      selectedText: mark.getAttribute(TEXT_ATTR) || mark.textContent,
      note: mark.getAttribute(NOTE_ATTR) || ''
    };
    openEditor(null, id, anno.selectedText, anno.note);
  });

  /* ---------------- 导出与消息接口 ---------------- */

  function getAnnotatedHTML() {
    const clone = document.documentElement.cloneNode(true);
    const host = clone.querySelector('[' + UI_ROOT_ATTR + ']');
    if (host) host.remove();
    clone.querySelectorAll('[data-wb-annotation-style]').forEach((existingStyle) => existingStyle.remove());

    const style = document.createElement('style');
    style.setAttribute('data-wb-annotation-style', '');
    style.textContent = 'mark.' + MARK_CLASS + ' { background: #fde68a; color: inherit; border-bottom: 2px solid #f59e0b; border-radius: 2px; padding: 0 1px; }';
    const head = clone.querySelector('head');
    if (head) head.appendChild(style);

    return '<!DOCTYPE html>\n' + clone.outerHTML;
  }

  function buildPayload() {
    syncFromDOM();
    return {
      schema: 'html-annotator/v1',
      page: {
        url: location.href,
        title: document.title || '',
        exportedAt: stamp()
      },
      annotations: Array.from(annotations.values())
    };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    switch (msg && msg.type) {
      case 'WB_GET_STATE':
        sendResponse({ ok: true, payload: buildPayload() });
        break;

      case 'WB_EXPORT_JSON':
        sendResponse({ ok: true, json: JSON.stringify(buildPayload(), null, 2) });
        break;

      case 'WB_EXPORT_HTML':
        sendResponse({ ok: true, html: getAnnotatedHTML(), payload: buildPayload() });
        break;

      case 'WB_CLEAR': {
        const marks = Array.from(document.querySelectorAll('mark.' + MARK_CLASS));
        marks.forEach(unwrap);
        annotations.clear();
        hidePanel();
        sendResponse({ ok: true, removed: marks.length });
        break;
      }

      case 'WB_FOCUS': {
        const mark = findMarkById(String(msg.id || ''));
        if (!mark) {
          sendResponse({ ok: false, error: '标注元素已不存在' });
          break;
        }
        mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
        mark.classList.add('wb-anno-active');
        setTimeout(() => mark.classList.remove('wb-anno-active'), 1800);
        sendResponse({ ok: true });
        break;
      }

      case 'WB_DELETE': {
        const id = String(msg.id || '');
        findMarksById(id).forEach(unwrap);
        annotations.delete(id);
        sendResponse({ ok: true });
        break;
      }

      default:
        sendResponse({ ok: false, error: '未知消息类型' });
    }
  });

  syncFromDOM();
})();
