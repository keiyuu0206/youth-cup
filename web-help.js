// 「？ 使い方を聞く」：管理画面・本部の画面の右下のボタン。質問を送ると、ナレッジから合う手順を探し、
// AI（無料枠の範囲）がその手順だけを使って答える。AIが使えない日は、見つかった手順をそのまま出す
import { api } from './web-api.js';
import { h, mount, sheet } from './web-ui.js';

let mounted = false;
let suggest = null;

export async function mountHelp() {
  if (mounted || document.getElementById('helpFab')) return;
  try { suggest = await api('GET', '/api/help/suggest'); } catch { return; } // ログインしていないときは出さない
  mounted = true;
  document.body.append(h('button', { id: 'helpFab', class: 'help-fab no-print', type: 'button', 'aria-label': '使い方を聞く', onclick: openHelp },
    h('span', { class: 'help-q', 'aria-hidden': 'true' }, '?'), h('span', { class: 'help-l' }, '使い方を聞く')));
}

// 答えの文を、改行と［ボタン名］を活かして表示する（HTMLとしては扱わない）
function richText(text) {
  return String(text).split('\n').map((line) => h('p', null, ...line.split(/(［[^］]{1,30}］)/).map((part) => (/^［.*］$/.test(part) ? h('b', { class: 'help-btn' }, part.slice(1, -1)) : part))));
}

function cardView(c, open = false) {
  return h('details', { class: 'help-card', open },
    h('summary', null, c.t),
    c.where ? h('p', { class: 'help-where' }, '場所：', c.where) : null,
    c.steps.length ? h('ol', null, c.steps.map((s) => h('li', null, ...richText(s)[0].childNodes))) : null,
    c.notes.map((n) => h('p', { class: 'help-note' }, n)));
}

export async function openHelp() {
  if (!suggest) { try { suggest = await api('GET', '/api/help/suggest'); } catch { /* 候補なしで開く */ } }
  const input = h('textarea', { class: 'help-input', rows: 2, maxlength: 200, placeholder: '例：雨で試合を30分遅らせたい／表彰の前に3位を確かめたい' });
  const out = h('div', { class: 'help-out', 'aria-live': 'polite' });
  const ask = async (q) => {
    q = String(q || input.value).trim();
    if (!q) { input.focus(); return; }
    input.value = q;
    mount(out, h('p', { class: 'help-wait' }, h('span', { class: 'help-dot' }), '調べています…'));
    let r;
    try { r = await api('POST', '/api/help/ask', { q }); } catch (e) { mount(out, h('p', { class: 'notice error' }, e.message)); return; }
    const note = !r.ai && r.cards.length ? ({ limit: '今日のAIの回数を使い切ったため、説明書から見つかった手順を出しています。', error: 'AIの答えを作れなかったため、説明書から見つかった手順を出しています。', off: 'AIが使えない設定のため、説明書から見つかった手順を出しています。' }[r.reason] || '') : '';
    mount(out,
      r.ai ? h('section', { class: 'help-answer' }, h('div', { class: 'help-ai' }, 'AIの答え', h('small', null, '（説明書をもとに作っています。まれに間違うことがあります）')), ...richText(r.answer)) : null,
      note ? h('p', { class: 'help-limit' }, note) : null,
      r.detail ? h('p', { class: 'muted small', style: { wordBreak: 'break-all' } }, `管理者向けの詳しい理由：${r.detail}`) : null,
      r.cards.length ? h('div', { class: 'help-cards' },
        h('h3', null, r.ai ? '関係する説明' : '見つかった説明'),
        r.cards.map((c, i) => cardView(c, !r.ai && i === 0)))
        : h('div', { class: 'help-none' }, h('p', null, '説明が見つかりませんでした。言い方を変えて聞いてみてください（例：「日程を作りたい」「結果を直したい」）。'),
          h('p', { class: 'muted small' }, '解決しないときは、マニュアル、またはお問い合わせ先をご覧ください。')));
  };
  // AIがそれぞれ動くかを試す（全体管理者・大会の管理者）。結果はそのまま画面に出す
  const diagOut = h('div', { class: 'help-diag-out' });
  const diag = async () => {
    mount(diagOut, h('p', { class: 'help-wait' }, h('span', { class: 'help-dot' }), '確かめています…（30秒ほどかかることがあります）'));
    let r;
    try { r = await api('GET', '/api/help/diag'); } catch (e) { mount(diagOut, h('p', { class: 'notice error' }, e.message)); return; }
    mount(diagOut, !r.binding ? h('p', { class: 'notice error' }, 'AIの設定がアプリに届いていません（binding:false）')
      : h('ul', { class: 'help-diag-list' }, r.models.map((m) => h('li', null, h('b', null, m.ok ? '○ 動いた' : '× 失敗'), `　${m.model.split('/').pop()}（${(m.ms / 1000).toFixed(1)}秒）`,
        m.ok ? h('small', null, `　答え：${m.text}`) : h('small', { style: { wordBreak: 'break-all' } }, `　理由：${m.error || '答えが空'}`)))),
    h('p', { class: 'muted small' }, 'この画面をそのまま開発者に伝えてください。'));
  };
  sheet({ title: '使い方を聞く', content: () => h('div', { class: 'help stack' },
    h('p', { class: 'muted small', style: { margin: 0 } }, 'やりたいことを、ふだんの言葉で入れてください。'),
    h('form', { class: 'help-form', onsubmit: (e) => { e.preventDefault(); ask(); } },
      input, h('button', { class: 'btn btn-primary', type: 'submit' }, '聞く')),
    suggest && suggest.suggest && suggest.suggest.length ? h('div', { class: 'help-sug' },
      h('span', { class: 'muted small' }, 'よく聞かれること'),
      h('div', { class: 'chips' }, suggest.suggest.map((s) => h('button', { class: 'chip-btn', type: 'button', onclick: () => ask(s) }, s)))) : null,
    out,
    suggest && suggest.diag ? h('div', { class: 'help-diag' },
      h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: diag }, 'AIの動作を確認する（管理者向け）'), diagOut) : null) });
  // スマホでは開いた瞬間にキーボードを出さない（画面が狭くなり、下のメニューの位置も崩れやすいため）
  if (!window.matchMedia('(pointer: coarse)').matches) setTimeout(() => input.focus(), 50);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); } });
}
