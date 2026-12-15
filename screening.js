"use strict";
/* ================= Stage 1: pre-screening (decided 14–15 December 2026) =================
   The project runs in two stages, switched by app_config.stage in the database:
     screening  every coder answers one question per article: is the text topically relevant?
     full       only articles that ALL assigned coders marked Yes are open for NPF coding.
   Without that setting (older database, practice mode) the app behaves as full coding.
   This file only declares functions and constants; app.js calls them. */

const OPENING = {cn:2, en:5};
const isCN = a => String(a.dataset) === '1';

/* ---------- the opening: first 2 Chinese or 5 English sentences ---------- */
const ABBR = /(?:^|[\s(“"‘'])(?:Mr|Mrs|Ms|Dr|Prof|Gen|Col|Lt|Sgt|Sen|Rep|Gov|Rev|Hon|St|Mt|Ft|No|Nos|Co|Corp|Inc|Ltd|Bros|vs|etc|al|approx|est|dept|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|[A-Z]|(?:[A-Za-z]\.)+[A-Za-z])\.$/;
function sentenceEnds(text, cn) {
  const ends = [];
  if (cn) {
    const re = /[。！？!?]+(?:\s*[”’」』）)》〉】\]])*/g; let m;
    while ((m = re.exec(text))) {
      if (/可以听文章啦$/.test(text.slice(0, m.index))) continue;   // website button, not a sentence
      ends.push(m.index + m[0].length);
    }
  } else {
    const re = /[.!?…]+["”’'）)\]]*(?=\s+["“‘'(\[•–—-]*[A-Z0-9])/g; let m;
    while ((m = re.exec(text))) {
      const end = m.index + m[0].length, before = text.slice(Math.max(0, m.index - 24), m.index + 1);
      if (text[m.index] === '.' && m[0].length === 1 && ABBR.test(before)) continue;
      ends.push(end);
    }
  }
  if (text.trim() && (!ends.length || text.slice(ends[ends.length - 1]).trim())) ends.push(text.length);
  return ends;
}
function openingOf(a) {
  // some texts repeat their own headline first: it is already shown above, so it does not use up a sentence
  const title = String(a.title || '').trim(); let text = String(a.text || '').trim();
  if (title && text.length > title.length && text.startsWith(title)) text = text.slice(title.length).trim();
  const want = isCN(a) ? OPENING.cn : OPENING.en;
  const ends = sentenceEnds(text, isCN(a)), n = Math.min(want, ends.length);
  return {text:text.slice(0, ends[n - 1] || 0).trim(), n, want, whole:ends.length <= want};
}

/* ---------- state ---------- */
// S.stage: 'screening' | 'full' | null (no stage set: full coding without a filter)
const screening = () => S.mode === 'shared' && S.stage === 'screening';
const agreedMode = () => S.mode === 'shared' && S.stage === 'full';
const scrOf = (key, uid) => ((S.scr || {})[uid || S.uid] || {})[key];
async function loadStage() {
  const {data, error} = await sb.from('app_config').select('value').eq('key', 'stage').maybeSingle();
  if (error) throw error;
  const before = S.stage; S.stage = (data && data.value && data.value.stage) || null;
  return before !== S.stage;
}
async function loadScreenings() {
  if (!S.stage) { S.scr = {}; return; }
  const rows = await fetchAll('screenings', 'user_id,article_key,coder,relevant,reason,note,first_relevant,submitted_at,first_submitted_at,revisions');
  const m = {};
  rows.forEach(r => {
    (m[r.user_id] = m[r.user_id] || {})[r.article_key] = {v:r.relevant, why:r.reason || '', note:r.note || '', first:r.first_relevant, at:r.submitted_at, firstAt:r.first_submitted_at, rev:r.revisions || 0, coder:r.coder};
    if (!S.profiles[r.user_id]) S.profiles[r.user_id] = {coder:r.coder};
  });
  S.scr = m;
}

/* ---------- results ---------- */
// third answer: a technical problem with the text itself (stored as -1, the project's code for "not applicable").
// It is never about doubts on relevance: a readable text always gets Yes or No.
const TEXT_PROBLEM = [['no_text', 'No article text, only credits or a menu'], ['caption', 'Only a photo caption'], ['unreadable', 'Garbled or cut off'], ['other', 'Other technical problem…']];
const reasonLabel = (k, note) => k === 'other' ? (note || 'Other technical problem') : (TEXT_PROBLEM.find(x => x[0] === k) || [, ''])[1];
const ansLabel = v => v === 1 ? 'Yes' : v === 0 ? 'No' : 'Text problem';
// votes of one article by coder number; decided only when every assigned coder (at least three) has answered
function scrVotes(a) {
  const votes = {}; const as = assigned(a) || [];
  Object.values(S.scr || {}).forEach(m => { const r = m[a.key]; if (r && as.includes(String(r.coder))) votes[r.coder] = r; });
  const vals = as.map(c => votes[c] ? votes[c].v : null), n = vals.filter(v => v != null).length;
  const done = as.length >= 3 && n === as.length;
  return {as, votes, vals, n, outcome:!done ? 'open' : vals.every(v => v === 1) ? 'yes' : vals.every(v => v === 0) ? 'no' : vals.every(v => v === -1) ? 'inel' : 'split', flagged:vals.some(v => v === -1)};
}
const agreedArticle = a => scrVotes(a).outcome === 'yes';
// a lead who also codes a language sees its answers only after finishing their own
function scrVisible(ds) {
  const mine = corpus(true).filter(a => a.dataset === ds && (assigned(a) || []).includes(String(S.coder)));
  return S.stage !== 'screening' || mine.every(a => scrOf(a.key));
}
function scrStats(ds) {
  const arts = corpus(true).filter(a => a.dataset === ds), V = arts.map(a => ({a, ...scrVotes(a)}));
  const full = V.filter(x => x.outcome !== 'open');
  // agreement is about relevance, Yes or No; "text problem" counts as a missing value
  const r = reliability(full.map(x => x.vals.map(v => v === -1 ? '' : v)), 'nominal');
  const cnt = k => V.filter(x => x.outcome === k).length;
  return {ds, arts, V, full, r, yes:cnt('yes'), no:cnt('no'), split:cnt('split'), inel:cnt('inel'), open:cnt('open'), flagged:V.filter(x => x.flagged).length};
}

/* ---------- instruction (wording: Notion, "Pre-screening instruction", 15 December 2026) ---------- */
function instructionHTML() {
  return `<div class="scr-ins">
    <p>For each text, answer one question: <b>Is the text topically relevant for coding?</b> Nothing else is coded yet: no characters, no plot.</p>
    <h4>What to read</h4>
    <p>Only the headline and the first <b>2 sentences</b> of Chinese texts or the first <b>5 sentences</b> of English texts. The tool shows you exactly this part. Decide from that alone.</p>
    <h4>The two criteria</h4>
    <p>Code <b>Yes (1)</b> only if <b>both</b> are met. If only one or neither is met, code <b>No (0)</b>.</p>
    <div class="scr-cr">
      <div><b>1. Energy-related topic</b><ul><li>Named directly: energy, new energy, clean energy, green transition</li><li>Related concepts, for example: gas, oil, climate, low carbon, emissions, photovoltaic, wind power, hydrogen, grid, energy storage</li></ul><p class="small">These are examples, not a complete list. Any term that clearly belongs to the energy topic counts. All fossil energy carriers count.</p></div>
      <div><b>2. PRC-related entity</b><ul><li>A PRC-related country, person, company or institution is mentioned</li><li>Counts as PRC: Hong Kong, Macao</li><li>Does not count: Taiwan</li></ul><p class="small">A mention is enough. The PRC does not have to be an actor in the story.</p></div>
    </div>
    <h4>Text problem</h4>
    <p>This button reports a <b>technical problem</b>: the article text was not saved properly, so there is only a headline with editor credits, a menu, a photo caption or garbled text below it. Use it even if the headline sounds relevant.</p>
    <p>It is <b>not</b> for doubts about the content. If there is a readable article text, even a short one, always decide Yes or No with the two criteria.</p>
    <h4>What happens next</h4>
    <p>Only texts that all three coders of a language group code 1 move on to full coding, which starts in the new year.</p></div>`;
}
function openInstruction() {
  modal(`<div class="mh"><h2>Pre-screening instruction</h2><button class="x" data-act="close" aria-label="Close">×</button></div>${instructionHTML()}`, true);
}

/* ---------- My work ---------- */
function viewScreenInbox(v) {
  const W = myWork(), n = W.q.length, d = W.done.length, p = n ? d / n : 0;
  const yes = W.done.filter(a => scrOf(a.key).v === 1).length, inel = W.done.filter(a => scrOf(a.key).v === -1).length;
  const nextDue = W.todo.find(a => a.due && daysUntil(a.due) >= 0), over = W.todo.filter(a => a.due && daysUntil(a.due) < 0).length;
  const name = S.coder ? coderIni(S.coder) : '';
  v.innerHTML = `<div class="wide"><div class="wrap" style="max-width:860px">
    <section class="hero-w">
      <div class="ring-wrap">${ringSVG(p)}<div class="ring-t"><b>${d}</b><span>of ${n}</span></div></div>
      <div style="min-width:0"><h2>${name ? 'Hello, ' + esc(name) : 'My work'}</h2>
        <p class="cheer">${!n ? 'Nothing assigned to you yet.' : d >= n ? 'All done. Thank you!' : d ? `${n - d} texts to go.` : 'Pre-screening: one question per text.'}</p>
        <p class="small" style="margin:4px 0 0">${n && d < n ? `You read only the headline and the first sentences.${over ? ` · <b style="color:var(--bad)">${over} overdue</b>` : ''}${nextDue ? ` · next due ${esc(fmtDay(nextDue.due))}` : ''}` : n ? 'You can still change your answers below.' : 'The project lead assigns articles to you.'}</p></div>
      ${W.todo.length ? `<button class="btn pri big" data-act="work" data-key="${esc(W.todo[0].key)}">${d ? 'Continue' : 'Start'}</button>` : ''}
    </section>
    <section class="card">${instructionHTML()}</section>
    ${d ? `<section><div class="sec-t"><h3>Your answers</h3><span class="tag">${yes} Yes</span><span class="tag">${d - yes - inel} No</span>${inel ? `<span class="tag">${inel} Text problem</span>` : ''}<span class="small" style="margin:0 0 0 auto">Open a text to change its answer.</span></div>
      <div class="scr-list">${W.done.map(a => `<button data-act="work" data-key="${esc(a.key)}"><span class="tag">${esc(a.id)}</span><span class="scr-lt" lang="${isCN(a) ? 'zh' : 'en'}">${esc(a.title)}</span>${ansPill(scrOf(a.key).v)}</button>`).join('')}</div></section>` : ''}
  </div></div>`;
}
const ansPill = v => v === 1 ? '<span class="pill good">Yes · 1</span>' : v === 0 ? '<span class="pill na">No · 0</span>' : v === -1 ? '<span class="pill warn">Text problem</span>' : '<span class="pill warn">open</span>';

/* ---------- Screen: one text at a time ---------- */
function scrQueue() { return myQueue().slice().sort(byDue); }
function viewScreen(v) {
  const q = scrQueue(); let a = S.articles[S.cur];
  if (!a || !q.includes(a)) { const k = (q.find(x => !scrOf(x.key)) || q[0] || {}).key; a = k ? S.articles[k] : (isLead() && a ? a : null); if (a) S.cur = a.key; }
  if (!a) { v.innerHTML = `<div class="wide"><div class="wrap" style="max-width:760px"><div class="card empty"><b>No texts assigned to you</b>${isLead() ? 'See Progress for the team, or assign coders under Articles.' : 'The project lead assigns texts to you.'}</div></div></div>`; return; }
  const i = q.indexOf(a), o = openingOf(a), mine = scrOf(a.key), d = q.filter(x => scrOf(x.key)).length, can = i >= 0;
  const unit = isCN(a) ? 'Chinese' : 'English';
  const note = o.n < o.want ? `This text has only ${o.n} sentence${o.n === 1 ? '' : 's'}` : `First ${o.n} sentences`;
  const why = S.scrWhy === a.key || !!(mine && mine.v === -1);
  const btn = (val, l) => `<button class="scr-b ${val ? 'y' : 'n'} ${mine && mine.v === val ? 'on' : ''}" data-act="scr" data-v="${val}" aria-pressed="${!!mine && mine.v === val}" ${can && !S.scrBusy ? '' : 'disabled'}><b>${l}</b><span>${val ? 'both criteria are met' : 'one or both are missing'}</span></button>`;
  v.innerHTML = `<div class="wide"><div class="scr">
    <div class="scr-top"><button class="btn sm" data-act="scrgo" data-d="-1" ${i > 0 ? '' : 'disabled'}>← Previous</button>
      <div class="scr-p"><span>${can ? `Text ${i + 1} of ${q.length}` : 'Not assigned to you'} · ${d} answered</span><div class="abar"><i style="width:${q.length ? d / q.length * 100 : 0}%;background:var(--good)"></i></div></div>
      <button class="btn sm" data-act="scrgo" data-d="1" ${i >= 0 && i < q.length - 1 ? '' : 'disabled'}>Next →</button></div>
    <article class="card scr-card">
      <div class="rd-meta"><span class="tag">${esc(a.id)}</span><span>${unit}</span>${metaLine(a)}${duePill(a, !!mine)}</div>
      <h1 lang="${isCN(a) ? 'zh' : 'en'}">${esc(a.title || a.id)}</h1>
      <div class="scr-n">${note}</div>
      <div class="txt" lang="${isCN(a) ? 'zh' : 'en'}">${esc(o.text) || '<i>No text. Decide from the headline.</i>'}</div>
    </article>
    <section class="scr-q" aria-label="Pre-screening question">
      <h2>Is the text topically relevant for coding?</h2>
      <ol><li>It is about an <b>energy-related topic</b></li><li>It mentions a <b>PRC-related</b> country, person, company or institution <span>(Hong Kong and Macao count, Taiwan does not)</span></li></ol>
      <p class="small">Yes only if both are true. <button class="link" data-act="codebook">Full instruction</button></p>
      <div class="scr-bs">${btn(1, 'Yes')}${btn(0, 'No')}<button class="scr-b x ${mine && mine.v === -1 ? 'on' : ''}" data-act="scrx" aria-expanded="${why}" ${can && !S.scrBusy ? '' : 'disabled'}><b>Text problem</b><span>text is missing or damaged</span></button></div>
      ${why ? `<div class="scr-why" role="group" aria-label="What is wrong with the text?"><b>What is wrong with the text?</b><span class="small">Only for technical problems. If there is a readable article text, choose Yes or No.</span>${TEXT_PROBLEM.map(([k, l]) => `<button class="chip ${mine && mine.why === k ? 'on' : ''}" data-act="${k === 'other' ? 'scrother' : 'scr'}" data-v="-1" data-why="${k}" ${can && !S.scrBusy ? '' : 'disabled'}>${l}</button>`).join('')}
        ${S.scrOther === a.key || (mine && mine.why === 'other') ? `<form id="scrNote" class="scr-note"><input id="scr-note" maxlength="300" required placeholder="Describe it in a few words" aria-label="Describe the problem" value="${esc(mine && mine.note || '')}"><button class="btn pri">Save</button></form>` : ''}</div>` : ''}
      <p class="small scr-k">${mine ? `Your answer: <b>${ansLabel(mine.v)}</b>${mine.why ? ' (' + esc(reasonLabel(mine.why, mine.note)) + ')' : ''}. Choose another button to change it.` : 'Your answer is saved at once and the next text opens.'}<span class="scr-kb"> Keyboard: 1 = Yes, 0 = No, 2 = Text problem, ← → to move.</span></p>
    </section></div></div>`;
}
function scrAskOther() { S.scrWhy = S.scrOther = S.cur; renderView(); const i = $('#scr-note'); if (i) i.focus(); }
function scrAskWhy() { S.scrOther = null; S.scrWhy = S.scrWhy === S.cur ? null : S.cur; renderView(); const b = $('.scr-why .chip'); if (b) { b.focus({preventScroll:true}); b.scrollIntoView({block:'nearest'}); } }
function scrGo(d) {
  const q = scrQueue(), i = q.findIndex(a => a.key === S.cur), n = q[i + d]; if (!n) return;
  S.scrWhy = S.scrOther = null; S.cur = n.key; renderView(); const w = $('.wide'); if (w) w.scrollTop = 0; if (isPhone()) window.scrollTo(0, 0);
}
async function scrAnswer(value, why = null, note = null) {
  const a = S.articles[S.cur]; if (!a || S.scrBusy || !screening()) return;
  if (!S.coder) { toast('You need a coder number first. Ask the project lead to set it under Team.', 5000); return; }
  if (!(assigned(a) || []).includes(String(S.coder))) return;
  const had = scrOf(a.key); if (had && had.v === value && (had.why || null) === why && (had.note || null) === note) { scrGo(1); return; }
  S.scrBusy = true; setSync('saving');
  let error; try { ({error} = await sb.from('screenings').upsert({user_id:S.uid, article_key:a.key, relevant:value, reason:why, note})); } catch (e) { error = e; }
  S.scrBusy = false;
  if (error) {
    setSync('error', error.message); let moved = false; try { moved = await loadStage(); } catch {}
    toast(moved ? 'The screening has been closed. Reload the page.' : 'Not saved. Check your connection and answer again.', 6000); renderView(); return;
  }
  const t = now(); (S.scr[S.uid] = S.scr[S.uid] || {})[a.key] = {v:value, why:why || '', note:note || '', first:had ? had.first : value, at:t, firstAt:had ? had.firstAt : t, rev:had ? had.rev + (had.v !== value ? 1 : 0) : 0, coder:S.coder};
  S.scrWhy = S.scrOther = null; lastSavedAt = new Date(); setSync('saved');
  if (had) { toast(`Changed to ${ansLabel(value)}.`); renderView(); return; }
  const q = scrQueue(), left = q.filter(x => !scrOf(x.key));
  if (!left.length) { celebrate(); toast('That was the last text. Thank you!', 5000); S.view = 'inbox'; render(); return; }
  const i = q.indexOf(a), next = q.slice(i + 1).concat(q.slice(0, i)).find(x => !scrOf(x.key));
  S.cur = next.key; toast(`Text ${a.id}: ${ansLabel(value)}. Saved.`, 1600); render();
  const w = $('.wide'); if (w) w.scrollTop = 0; if (isPhone()) window.scrollTo(0, 0);
}
document.addEventListener('keydown', e => {
  if (!screening() || S.view !== 'code' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || !$('#modal').hidden) return;
  if (e.key === '1' || e.key === '0') { e.preventDefault(); scrAnswer(+e.key); }
  else if (e.key === '2') { e.preventDefault(); scrAskWhy(); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); scrGo(e.key === 'ArrowLeft' ? -1 : 1); }
});

/* ---------- Results (lead) ---------- */
const SCR_OUT = {yes:['good', 'all Yes'], no:['na', 'all No'], split:['warn', 'split'], inel:['warn', 'text problem'], open:['na', 'waiting']};
function viewScreenResults(v) {
  const f = S.scrF || (S.scrF = {ds:'all', out:'all'}); const L = ['1', '2'].map(scrStats), name = {1:'Chinese', 2:'English'};
  const block = x => {
    if (!scrVisible(x.ds)) { const mine = x.arts.filter(a => (assigned(a) || []).includes(String(S.coder))); return `<div class="card"><h3>${name[x.ds]}</h3><p class="sub" style="margin:0">Opens once you have answered your own ${mine.length} texts (${mine.filter(a => scrOf(a.key)).length} so far), so the other answers cannot influence yours.</p></div>`; }
    const r = x.r;
    return `<div class="card"><h3>${name[x.ds]}</h3><p class="sub">${x.full.length} of ${x.arts.length} texts answered by all their coders</p>
      <div class="scr-rs"><div><b style="color:var(--good)">${x.yes}</b><span>all Yes: ${agreedMode() ? 'open for coding' : 'will be coded'}</span></div><div><b>${x.no}</b><span>all No</span></div><div><b style="color:var(--warn)">${x.split}</b><span>split: left out</span></div><div><b style="color:var(--warn)">${x.flagged}</b><span>text problem reported</span></div><div><b>${r.novar ? '–' : fmtA(r.a)}</b><span>Krippendorff's α${r.ci ? ` (${fmtA(r.ci[0])} to ${fmtA(r.ci[1])})` : ''}</span></div><div><b>${pct(r.agree)}</b><span>pairwise agreement</span></div></div></div>`; };
  const vis = L.filter(x => scrVisible(x.ds));
  const rows = vis.filter(x => f.ds === 'all' || x.ds === f.ds).flatMap(x => x.V).filter(x => f.out === 'all' || (f.out === 'inel' ? x.flagged : x.outcome === f.out));
  const chip = (k, val, l) => `<button class="chip ${f[k] === val ? 'on' : ''}" data-act="scrf" data-k="${k}" data-v="${val}">${l}</button>`;
  v.innerHTML = `<div class="wide"><div class="wrap">
    <div class="vh"><div><h2>Screening results</h2><p>Only texts that all three coders marked Yes move on to full coding. One No or one text problem is enough to leave a text out. α and agreement compare Yes and No only.</p></div>
      <div class="tools">${S.stage === 'screening' ? '<button class="btn" data-act="stageask">Start full coding…</button>' : '<button class="btn sm" data-act="stageback">Reopen the screening…</button>'}</div></div>
    ${L.map(block).join('')}
    ${vis.length ? `<div class="card"><h3>Texts</h3><div class="filters" style="margin:8px 0 10px"><div class="chips">${chip('ds', 'all', 'All')}${chip('ds', '1', 'CN')}${chip('ds', '2', 'EN')}</div><div class="chips">${chip('out', 'all', 'Any result')}${chip('out', 'yes', 'All Yes')}${chip('out', 'split', 'Split')}${chip('out', 'no', 'All No')}${chip('out', 'inel', 'Text problem')}${chip('out', 'open', 'Waiting')}</div><span class="small" style="margin:0">${rows.length} text${rows.length === 1 ? '' : 's'}</span></div>
      <div class="tw"><table><thead><tr><th>Text</th><th>Data</th><th>Answers</th><th>Result</th></tr></thead><tbody>${rows.map(x => `<tr><td><span class="tag">${esc(x.a.id)}</span> <span lang="${isCN(x.a) ? 'zh' : 'en'}">${esc(x.a.title)}</span></td><td>${isCN(x.a) ? 'CN' : 'EN'}</td><td style="white-space:nowrap">${x.as.map(c => `<span class="scr-v ${x.votes[c] ? ({1:'y', 0:'n'}[x.votes[c].v] || 'x') : ''}" title="${esc(x.votes[c] && x.votes[c].v === -1 ? 'Text problem: ' + reasonLabel(x.votes[c].why, x.votes[c].note) : '')}">${esc(coderIni(c))} ${x.votes[c] ? (x.votes[c].v === -1 ? '⚠' : x.votes[c].v) : '–'}</span>`).join(' ')}</td><td><span class="pill ${SCR_OUT[x.outcome][0]}">${SCR_OUT[x.outcome][1]}</span></td></tr>`).join('') || '<tr><td colspan="4" style="color:var(--muted)">No text matches.</td></tr>'}</tbody></table></div></div>` : ''}
  </div></div>`;
}
function openStage(to) {
  const L = ['1', '2'].map(scrStats), yes = L[0].yes + L[1].yes, open = L[0].open + L[1].open;
  modal(to === 'full' ? `<div class="mh"><h2>Start full coding?</h2><button class="x" data-act="close" aria-label="Close">×</button></div>
      <p>This closes the screening for everyone. Coders will then see only the <b>${yes}</b> texts that all three marked Yes (${L[0].yes} Chinese, ${L[1].yes} English).</p>
      ${open ? `<div class="banner warn"><span><b>${open} texts are not finished</b> (${L[0].open} Chinese, ${L[1].open} English). They would be left out.</span></div>` : ''}
      <p class="small">Update the codebook before you do this. No answers are deleted, and you can reopen the screening.</p>
      <div style="display:flex;gap:8px"><button class="btn pri" data-act="stageset" data-v="full">Start full coding</button><button class="btn" data-act="close">Cancel</button></div>`
    : `<div class="mh"><h2>Reopen the screening?</h2><button class="x" data-act="close" aria-label="Close">×</button></div><p>Coders can then change their Yes/No answers again. Full codings stay saved but cannot be edited until you start full coding again.</p>
      <div style="display:flex;gap:8px"><button class="btn pri" data-act="stageset" data-v="screening">Reopen</button><button class="btn" data-act="close">Cancel</button></div>`);
}
async function setStage(to) {
  const {error} = await sb.rpc('set_stage', {new_stage:to}); if (error) { toast('Could not change the stage: ' + error.message, 5000); return; }
  await loadStage(); await loadScreenings(); closeModal(); relCache.sig = ''; S.cur = null; S.view = 'screenres'; render();
  toast(to === 'full' ? 'Full coding is open for the agreed texts.' : 'The screening is open again.', 4000);
}

/* ---------- export ---------- */
function screeningSheets() {
  const L = ['1', '2'].map(scrStats).filter(x => scrVisible(x.ds)), V = L.flatMap(x => x.V);
  const a1 = [['Article ID', 'Dataset', 'Title', 'URL', 'Coders', 'Answers (1 = relevant, 0 = not, -1 = text problem)', 'Result', 'Moves to full coding', 'Text shown to coders'], ...V.map(x => [x.a.id, isCN(x.a) ? 'CN' : 'EN', x.a.title, x.a.url, x.as.map(coderIni).join(', '), x.vals.map(y => y ?? '–').join(', '), SCR_OUT[x.outcome][1], x.outcome === 'yes' ? 1 : x.outcome === 'open' ? '' : 0, openingOf(x.a).text])];
  const a2 = [['Article ID', 'Dataset', 'Coder', 'Initials', 'Relevant (-1 = text problem)', 'Text problem', 'First answer', 'Answered', 'Last changed', 'Changes'], ...V.flatMap(x => x.as.filter(c => x.votes[c]).map(c => { const r = x.votes[c]; return [x.a.id, isCN(x.a) ? 'CN' : 'EN', c, coderIni(c), r.v, reasonLabel(r.why, r.note), r.first, r.firstAt, r.at, r.rev]; }))];
  const a3 = [['Language', 'Texts', 'Answered by all', 'All Yes', 'All No', 'Split', 'Text problem (all coders)', 'Text problem (at least one)', 'Krippendorff alpha', 'CI 2.5%', 'CI 97.5%', 'Pairwise agreement'], ...L.map(x => [x.ds === '1' ? 'Chinese' : 'English', x.arts.length, x.full.length, x.yes, x.no, x.split, x.inel, x.flagged, x.r.a ?? '', x.r.ci ? x.r.ci[0] : '', x.r.ci ? x.r.ci[1] : '', x.r.agree ?? ''])];
  return [['Screening', a1, [10, 8, 50, 30, 14, 16, 12, 12, 80]], ['Answers', a2], ['Reliability', a3]];
}
// the codings of round 1 in the usual export layout: the normal export runs on the archived rows
async function round1Sheets() {
  const rows = []; for (let from = 0; ; from += 500) { const {data, error} = await sb.from('coding_archive').select('data').eq('source', 'submissions').order('id', {ascending:true}).range(from, from + 499); if (error) throw error; rows.push(...data); if (data.length < 500) break; }
  if (!rows.length) return null;
  const keep = [S.subs, S.threads]; const m = {}; rows.forEach(({data:r}) => (m[r.user_id] = m[r.user_id] || {})[r.article_key] = subFromRow(r));
  S.subs = m; S.threads = Object.assign({}, S.oldThreads, keep[1]); S.allTexts = true;
  try { return individualSheets(); } finally { [S.subs, S.threads] = keep; S.allTexts = false; }
}
if (typeof module !== 'undefined' && module.exports) module.exports = {openingOf, sentenceEnds};
