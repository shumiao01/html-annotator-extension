(() => {
  'use strict';

  let current = null;
  const $ = (id) => document.getElementById(id);

  function send(type, extra) {
    return new Promise((resolve, reject) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs || !tabs[0]) {
          reject(new Error('未找到当前标签页'));
          return;
        }
        chrome.tabs.sendMessage(tabs[0].id, Object.assign({ type: type }, extra || {}), (res) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (!res || !res.ok) {
            reject(new Error((res && res.error) || '页面未响应'));
            return;
          }
          resolve(res);
        });
      });
    });
  }

  function showNotice(message) {
    const el = $('notice');
    el.textContent = message;
    el.hidden = false;
  }

  function showError(err) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const url = tabs && tabs[0] && tabs[0].url ? tabs[0].url : '';
      if (url.startsWith('file:')) {
        showNotice('无法连接到此页面。请打开 chrome://extensions，找到本扩展并开启「允许访问文件 URL」，然后刷新该 HTML 文件再试。');
      } else {
        showNotice('无法连接到此页面：' + err.message + '。请刷新页面后重试。');
      }
    });
    $('count').textContent = '连接失败';
    $('list').innerHTML = '<div class="empty">标注功能未就绪</div>';
    ['copyAgent', 'exportJson', 'exportHtml', 'clear'].forEach((id) => { $(id).disabled = true; });
  }

  function truncate(s, n) {
    const text = String(s || '').replace(/\s+/g, ' ').trim();
    return text.length > n ? text.slice(0, n) + '…' : text;
  }

  function render(payload) {
    current = payload;
    $('notice').hidden = true;
    const list = payload.annotations || [];
    $('count').textContent = list.length + ' 条标注';
    const disabled = list.length === 0;
    ['copyAgent', 'exportJson', 'clear'].forEach((id) => { $(id).disabled = disabled; });
    $('exportHtml').disabled = false;

    const root = $('list');
    root.innerHTML = '';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = '当前页面还没有标注。\n选中文字后点击浮动按钮即可添加。';
      empty.style.whiteSpace = 'pre-line';
      root.appendChild(empty);
      return;
    }

    list.forEach((a, index) => {
      const item = document.createElement('div');
      item.className = 'item';

      const main = document.createElement('div');
      main.className = 'item-main';
      main.title = '点击定位到页面上的标注';

      const id = document.createElement('div');
      id.className = 'item-id';
      id.textContent = '#' + (index + 1) + ' · ' + a.id;

      const text = document.createElement('div');
      text.className = 'item-text';
      text.textContent = '原文：' + truncate(a.selectedText, 40);

      const note = document.createElement('div');
      note.className = 'item-note' + (a.note ? '' : ' empty-note');
      note.textContent = a.note ? truncate(a.note, 60) : '（未填写说明）';

      main.appendChild(id);
      main.appendChild(text);
      main.appendChild(note);
      main.addEventListener('click', () => {
        send('WB_FOCUS', { id: a.id }).catch(() => {});
      });

      const del = document.createElement('button');
      del.className = 'item-del';
      del.type = 'button';
      del.textContent = '×';
      del.title = '删除此标注';
      del.addEventListener('click', () => {
        send('WB_DELETE', { id: a.id })
          .then(() => refresh())
          .catch((e) => showError(e));
      });

      item.appendChild(main);
      item.appendChild(del);
      root.appendChild(item);
    });
  }

  function refresh() {
    send('WB_GET_STATE')
      .then((res) => render(res.payload))
      .catch(showError);
  }

  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return String(d.getFullYear()) + p(d.getMonth() + 1) + p(d.getDate()) +
      '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  function safeName(s) {
    return String(s || 'page').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60).trim() || 'page';
  }

  function download(filename, content, mime) {
    return new Promise((resolve, reject) => {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      chrome.downloads.download({ url: url, filename: filename, saveAs: true }, () => {
        if (chrome.runtime.lastError) {
          URL.revokeObjectURL(url);
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        setTimeout(() => URL.revokeObjectURL(url), 300000);
        resolve();
      });
    });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (error) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      textarea.remove();
      if (!copied) throw error;
    }
  }

  function toAgentText(payload) {
    const lines = [
      '请根据下面的标注修改对应 HTML 源文件。先用原文和定位信息确认目标，再按修改说明编辑，保留页面原有结构和样式。',
      '',
      '页面：' + payload.page.url,
      '标题：' + payload.page.title,
      '标注数量：' + (payload.annotations || []).length,
      ''
    ];
    (payload.annotations || []).forEach((a, i) => {
      lines.push('[' + (i + 1) + '] ' + a.id);
      lines.push('  修改说明：' + (a.note || '（无说明，请询问用户）'));
      lines.push('  原文：' + a.selectedText);
      lines.push('  精确定位：' + a.target.markSelector);
      lines.push('  元素选择器：' + a.target.elementSelector);
      lines.push('  XPath：' + a.target.xpath);
      lines.push('');
    });
    lines.push('机器可读数据（JSON）：');
    lines.push('```json');
    lines.push(JSON.stringify(payload, null, 2));
    lines.push('```');
    return lines.join('\n');
  }

  $('copyAgent').addEventListener('click', () => {
    if (!current) return;
    copyText(toAgentText(current)).then(() => {
      const btn = $('copyAgent');
      const old = btn.textContent;
      btn.textContent = '已复制，可直接粘贴给 Agent';
      setTimeout(() => { btn.textContent = old; }, 1800);
    }).catch((e) => showNotice('复制失败：' + e.message));
  });

  $('exportJson').addEventListener('click', () => {
    send('WB_EXPORT_JSON')
      .then((res) => {
        return download(safeName(current.page.title) + '-标注-' + stamp() + '.json', res.json, 'application/json;charset=utf-8');
      })
      .catch((e) => showNotice('导出失败：' + e.message));
  });

  $('exportHtml').addEventListener('click', () => {
    send('WB_EXPORT_HTML')
      .then((res) => {
        return download(safeName(current.page.title) + '-已标注-' + stamp() + '.html', res.html, 'text/html;charset=utf-8');
      })
      .catch((e) => showNotice('导出失败：' + e.message));
  });

  $('clear').addEventListener('click', () => {
    if (!window.confirm('确定清除当前页面的全部标注吗？此操作不可撤销。')) return;
    send('WB_CLEAR')
      .then(() => refresh())
      .catch(showError);
  });

  refresh();
})();
