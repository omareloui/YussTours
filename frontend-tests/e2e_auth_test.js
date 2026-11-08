// End to end: the real page against the real server (start it first: see run_e2e.sh)
const fs = require('fs'); const { JSDOM } = require('jsdom');
const APP_HTML = process.env.APP_HTML || require('path').join(__dirname, '..', 'frontend', 'index.html');
const BASE = process.env.APP_URL || 'http://127.0.0.1:8124';
const LOG = process.env.SERVER_LOG;
let bad = 0;
const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c || x === undefined ? '' : '  -> ' + x)); if (!c) bad++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
process.on('unhandledRejection', e => { if (e && e.name === 'ApiError') return; console.log('CRASH:', e && e.stack || e); process.exit(1); });
const pages = [];
async function openPage({ token, hash, failNext } = {}) {
  const dom = await JSDOM.fromURL(BASE + '/' + (hash || ''), {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      w.fetch = (u, o) => { if (w.__failNext) { w.__failNext = false; return Promise.reject(new TypeError('network down')); } return fetch(new URL(u, BASE).toString(), o); };
      w.URL.createObjectURL = blob => { w.__blob = blob; return 'blob:test'; };
      w.URL.revokeObjectURL = () => {};
      w.HTMLAnchorElement.prototype.click = function () { w.__downloaded = this.download; };
      if (token) w.localStorage.setItem('tourCrmToken', token);
    }
  });
  pages.push(dom);
  const w = dom.window, d = w.document, $ = i => d.getElementById(i);
  const set = (i, v) => { $(i).value = v; $(i).dispatchEvent(new w.Event('input', { bubbles: true })); $(i).dispatchEvent(new w.Event('change', { bubbles: true })); };
  const click = el => el.dispatchEvent(new w.Event('click', { bubbles: true, cancelable: true }));
  const locked = () => d.body.classList.contains('needs-auth');
  const rows = () => [...d.querySelectorAll('#filesList .tbl-row')];
  const toast = () => { const t = d.getElementById('appToast'); return t ? t.textContent : ''; };
  const token_ = () => w.localStorage.getItem('tourCrmToken');
  return { dom, w, d, $, set, click, locked, rows, toast, token: token_ };
}
async function waitFor(fn, ms = 4000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (fn()) return true; } catch (e) {} await sleep(30); } return false; }
async function api(path, token, opts = {}) {
  const r = await fetch(BASE + path, Object.assign({ headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}) }, opts));
  return { status: r.status, body: await r.json().catch(() => null) };
}
const resetLinks = () => (fs.readFileSync(LOG, 'utf8').match(/http:\/\/[^\s]+\/#reset=[A-Za-z0-9_\-]+/g) || []);
const submit = async (p, waitMs = 700) => { p.click(p.$('authSubmit')); await sleep(waitMs); };
const addFile = async (p, no, company) => { p.click(p.$('fabBtn')); p.set('fFileNo', no); p.set('fCompany', company); p.click(p.$('saveFileBtn')); await waitFor(() => p.rows().some(r => r.textContent.includes(no))); };

(async () => {
  // ---------------- first visit ----------------
  let p = await openPage();
  await waitFor(() => /Sign in to see your files/.test(p.$('authLead').textContent));
  ok('a visitor who is not signed in sees only the sign-in screen', p.locked() && p.$('authTitle').textContent === 'Sign in' && /Sign in to see your files/.test(p.$('authLead').textContent));
  ok('the account button shows the person icon', !!p.$('syncIcon').querySelector('svg') && p.$('syncIcon').getAttribute('aria-label') === 'Account');
  p.set('authEmail', 'nobody@example.com'); p.set('authPassword', 'whatever123'); await submit(p);
  ok('wrong credentials: a clear message, still signed out', /Incorrect email or password/.test(p.$('authError').textContent) && p.locked(), p.$('authError').textContent);
  p.click(p.$('authSwitch'));
  ok('"Create an account" switches the screen', p.$('authTitle').textContent === 'Create your account' && p.$('authSubmit').textContent === 'Create account');
  p.set('authEmail', 'not-an-email'); p.set('authPassword', 'longenough1'); await submit(p);
  ok('an email that is not an email is explained', /valid email/.test(p.$('authError').textContent), p.$('authError').textContent);
  p.set('authEmail', 'amira@example.com'); p.set('authPassword', 'short'); await submit(p);
  ok('a short password is explained before asking the server', /at least 8 characters/.test(p.$('authError').textContent));
  ok('"Show password" reveals what you typed', (p.$('authShow').checked = true, p.$('authShow').dispatchEvent(new p.w.Event('change', { bubbles: true })), p.$('authPassword').type === 'text'));
  p.$('authShow').checked = false; p.$('authShow').dispatchEvent(new p.w.Event('change', { bubbles: true }));
  p.set('authPassword', 'hunter22!!'); await submit(p);
  await waitFor(() => !p.locked());
  ok('signing up signs you straight in, with an empty workspace', !p.locked() && p.rows().length === 0 && !!p.token());
  const tokenA = p.token();

  // ---------------- own data ----------------
  await addFile(p, 'SE100', 'Julia Tours');
  let srv = await api('/api/files', tokenA);
  ok('a file made on screen is saved on the server for this account', srv.body.length === 1 && srv.body[0].fileNo === 'SE100' && !!srv.body[0].userId);
  const fileA = srv.body[0].id;
  p.click(p.rows()[0]); await sleep(120);
  p.click(p.$('addTaskBtn')); p.set('tkTitle', 'Call hotel'); p.click(p.$('saveTaskBtn')); await waitFor(() => /Call hotel/.test(p.$('detailTasks').textContent));
  ok('things inside a file (tasks) are saved too', (await api('/api/tasks', tokenA)).body.length === 1);
  p.d.querySelectorAll('.overlay.open').forEach(o => o.classList.remove('open'));

  p.dom.window.close();
  p = await openPage({ token: tokenA });
  await waitFor(() => p.rows().length === 1);
  ok('reloading keeps you signed in and brings your files back', !p.locked() && p.rows().length === 1 && p.rows()[0].textContent.includes('SE100'));

  // ---------------- account sheet, logout ----------------
  p.click(p.$('syncIcon')); await sleep(50);
  ok('the account button opens the account sheet showing who you are', p.$('overlayAccount').classList.contains('open') && /amira@example.com/.test(p.$('accountWho').textContent) && p.$('logoutBtn').style.display === 'block' && p.$('importJsonLabel').style.display === 'flex');
  p.click(p.$('exportJsonBtn')); await sleep(200);
  const text = await new Promise(res => { const r = new p.w.FileReader(); r.onload = () => res(r.result); r.readAsText(p.w.__blob); });
  const exp = JSON.parse(text);
  ok('"Download all my data" gives a backup file of your files', p.w.__downloaded === 'my-files-data-' + new Date().toISOString().slice(0, 10) + '.json' && exp.format === 'tour-crm-data' && exp.collections.files.length === 1 && exp.collections.tasks.length === 1 && !/userId/.test(text));
  p.click(p.$('logoutBtn')); await sleep(80);
  ok('logging out returns to sign-in and clears the screen and the stored login', p.locked() && p.token() === null && p.rows().length === 0 && !p.$('overlayAccount').classList.contains('open'));

  // ---------------- a second person ----------------
  p.click(p.$('authSwitch')); p.set('authEmail', 'omar@example.com'); p.set('authPassword', 'another-pass-9'); await submit(p);
  await waitFor(() => !p.locked());
  const tokenB = p.token();
  ok('a second account starts with nothing', p.rows().length === 0 && (await api('/api/files', tokenB)).body.length === 0);
  ok('...and cannot open the first account\'s file even knowing its id', (await api('/api/files/' + fileA, tokenB)).status === 404 && (await api('/api/files/' + fileA, tokenB, { method: 'DELETE' })).status === 404);
  await addFile(p, 'S-200', 'Gulf Co');
  ok('each account only ever lists its own files', (await api('/api/files', tokenB)).body.map(f => f.fileNo).join() === 'S-200' && (await api('/api/files', tokenA)).body.map(f => f.fileNo).join() === 'SE100');
  p.click(p.$('syncIcon')); await sleep(40); p.click(p.$('logoutBtn')); await sleep(80);
  p.set('authEmail', 'amira@example.com'); p.set('authPassword', 'hunter22!!'); await submit(p);
  await waitFor(() => p.rows().length === 1);
  ok('logging back in as the first person shows only their file', p.rows().length === 1 && p.rows()[0].textContent.includes('SE100') && !p.d.body.textContent.includes('Gulf Co'));
  const tokenA2 = p.token();
  const watcher = await openPage({ token: tokenA2 });          // a second tab that stays signed in through the reset
  await waitFor(() => watcher.rows().length === 1);

  // ---------------- another device changes something ----------------
  await api('/api/files', tokenA2, { method: 'POST', body: JSON.stringify({ fileNo: 'SE101', company: 'Added elsewhere' }) });
  p.d.dispatchEvent(new p.w.Event('visibilitychange'));
  ok('coming back to the tab picks up changes made on another device', await waitFor(() => p.rows().length === 2));

  // ---------------- forgot password ----------------
  p.click(p.$('syncIcon')); await sleep(40); p.click(p.$('logoutBtn')); await sleep(80);
  p.set('authEmail', 'amira@example.com');
  p.click(p.$('authForgot'));
  ok('"Forgot password?" asks only for the email', p.$('authTitle').textContent === 'Reset your password' && p.$('authPasswordRow').style.display === 'none' && p.$('authSubmit').textContent === 'Send reset link' && p.$('authEmail').value === 'amira@example.com');
  ok('with no mail server set up the screen says so honestly', /can't send email yet/.test(p.$('authLead').textContent), p.$('authLead').textContent);
  const before = resetLinks().length;
  await submit(p);
  const msgKnown = p.$('authInfo').textContent;
  p.set('authEmail', 'ghost@example.com'); await submit(p);
  ok('the answer is the same for an email that has no account', msgKnown === p.$('authInfo').textContent && /If an account exists/.test(msgKnown), msgKnown);
  await sleep(300);
  const links = resetLinks();
  ok('exactly one link was made (for the real account)', links.length === before + 1 && !!links.length, links.length - before);
  const token = links[links.length - 1].split('#reset=')[1];

  // ---------------- the emailed link ----------------
  let r = await openPage({ hash: '#reset=' + token });
  await waitFor(() => r.$('authTitle').textContent === 'Choose a new password');
  ok('opening the link shows "choose a new password" (no email box, a confirm box)', r.locked() && r.$('authEmailRow').style.display === 'none' && r.$('authPassword2Row').style.display === 'block' && r.$('authSubmit').textContent === 'Set new password');
  r.set('authPassword', 'brand-new-pass1'); r.set('authPassword2', 'different-pass1'); await submit(r);
  ok('two different passwords are refused', /don't match/.test(r.$('authError').textContent));
  r.set('authPassword', 'short'); r.set('authPassword2', 'short'); await submit(r);
  ok('a short one is refused', /at least 8 characters/.test(r.$('authError').textContent));
  r.set('authPassword', 'brand-new-pass1'); r.set('authPassword2', 'brand-new-pass1'); await submit(r);
  ok('the right link and a good password: back to sign-in with a confirmation', r.$('authTitle').textContent === 'Sign in' && /password has been changed/.test(r.$('authInfo').textContent), r.$('authInfo').textContent + ' / ' + r.$('authError').textContent);
  ok('the link is taken out of the address bar', r.w.location.hash === '');
  r.set('authEmail', 'amira@example.com'); r.set('authPassword', 'hunter22!!'); await submit(r);
  ok('the old password no longer works', /Incorrect email or password/.test(r.$('authError').textContent) && r.locked());
  r.set('authPassword', 'brand-new-pass1'); await submit(r);
  await waitFor(() => !r.locked());
  ok('the new password signs you in, with your files', !r.locked() && r.rows().length === 2);
  let again = await openPage({ hash: '#reset=' + token });
  await waitFor(() => again.$('authTitle').textContent === 'Choose a new password');
  again.set('authPassword', 'third-attempt-1'); again.set('authPassword2', 'third-attempt-1'); await submit(again);
  ok('the same link cannot be used twice', /invalid or has expired/.test(again.$('authError').textContent) && again.locked(), again.$('authError').textContent);
  again.click(again.$('authSwitch'));
  ok('"Back to sign in" leaves the reset screen', again.$('authTitle').textContent === 'Sign in' && again.w.location.hash === '');

  // ---------------- logins from before the reset are signed out ----------------
  let old = await openPage({ token: tokenA2 });
  await waitFor(() => old.$('authError').style.display === 'block' || old.$('authInfo').style.display === 'block');
  ok('a login from before the reset is signed out with an explanation', old.locked() && /password was changed/i.test(old.$('authError').textContent + old.$('authInfo').textContent) && old.token() === null);
  watcher.d.dispatchEvent(new watcher.w.Event('visibilitychange'));
  await waitFor(() => watcher.locked());
  ok('...and so is the tab that was already open', watcher.locked() && watcher.rows().length === 0 && /password was changed/i.test(watcher.$('authError').textContent + watcher.$('authInfo').textContent));
  ok('a returning visitor does not see the form flash while the login is checked', (() => { const h = fs.readFileSync(APP_HTML, 'utf8'); return /body\.checking \.auth-card\{ visibility:hidden/.test(h); })());

  // ---------------- move data from the old single-user copy ----------------
  const tokenA3 = (await api('/api/auth/login', null, { method: 'POST', body: JSON.stringify({ email: 'amira@example.com', password: 'brand-new-pass1' }) })).body.access_token;
  let q = await openPage({ token: tokenB });
  await waitFor(() => !q.locked());
  const backup = { format: 'tour-crm-data', version: 1, collections: { files: [{ id: 'old1', fileNo: 'SE777', company: 'From the old copy', country: 'egypt' }], bookings: [{ id: 'b1', fileId: 'old1', type: 'hotel', name: 'Old Hilton', checkIn: '2027-01-02' }], payments: [], tasks: [], history: [] } };
  const file = new q.w.File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' });
  Object.defineProperty(q.$('importJsonInput'), 'files', { value: [file], configurable: true });
  q.$('importJsonInput').dispatchEvent(new q.w.Event('change', { bubbles: true }));
  await waitFor(() => /Imported 1 file/.test(q.toast()), 5000);
  ok('importing a backup adds its files to your account', /Imported 1 file/.test(q.toast()) && q.rows().some(x => x.textContent.includes('SE777')), q.toast());
  ok('...with their bookings', (await api('/api/bookings', tokenB)).body.some(b => b.name === 'Old Hilton'));
  Object.defineProperty(q.$('importJsonInput'), 'files', { value: [new q.w.File([JSON.stringify(backup)], 'backup.json')], configurable: true });
  q.$('importJsonInput').dispatchEvent(new q.w.Event('change', { bubbles: true }));
  await waitFor(() => /already had/.test(q.toast()), 5000);
  ok('importing the same backup again adds nothing', /Imported 0 files · 1 you already had skipped/.test(q.toast()) && (await api('/api/files', tokenB)).body.filter(f => f.fileNo === 'SE777').length === 1, q.toast());
  Object.defineProperty(q.$('importJsonInput'), 'files', { value: [new q.w.File(['this is not json'], 'x.json')], configurable: true });
  q.$('importJsonInput').dispatchEvent(new q.w.Event('change', { bubbles: true })); await sleep(300);
  ok('a file that is not a backup is refused kindly', /isn't a readable backup/.test(q.toast()), q.toast());

  // ---------------- a failed save does not lose what you typed ----------------
  q.click(q.$('fabBtn')); q.set('fFileNo', 'SE888'); q.set('fCompany', 'Offline Co'); q.w.__failNext = true; q.click(q.$('saveFileBtn')); await sleep(400);
  ok('if the save fails the form stays open with everything typed', q.$('overlayFileForm').classList.contains('open') && q.$('fFileNo').value === 'SE888' && q.$('fCompany').value === 'Offline Co');
  ok('...and nothing was added', (await api('/api/files', tokenB)).body.every(f => f.fileNo !== 'SE888') && !q.rows().some(x => x.textContent.includes('SE888')));
  q.click(q.$('saveFileBtn')); await waitFor(() => q.rows().some(x => x.textContent.includes('SE888')));
  ok('saving again works', (await api('/api/files', tokenB)).body.some(f => f.fileNo === 'SE888'));

  // ---------------- the old, single-user version is untouched ----------------
  ok('the page does not show the sign-in screen when it runs inside Claude', (() => { const html = fs.readFileSync(APP_HTML, 'utf8'); return /window\.claude && typeof window\.claude\.use === 'function'/.test(html); })());

  pages.forEach(x => { try { x.window.close(); } catch (e) {} });
  console.log(bad ? `\n${bad} FAILED` : '\nALL SIGN-IN CHECKS PASSED');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('E2E CRASHED:', e); process.exit(2); });
