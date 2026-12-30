const fs = require('fs'); const { JSDOM } = require('jsdom');
const APP_HTML = process.env.APP_HTML || require('path').join(__dirname, '..', 'frontend', 'index.html');
const html = fs.readFileSync(APP_HTML,'utf8');
function fakeDb(){ const st={}, ls={}; const note=c=>(ls[c]||[]).forEach(cb=>cb({docs:Object.entries(st[c]||{}).map(([id,d])=>({id,data:()=>d}))}));
  return {_st:st, collection(c){ st[c]=st[c]||{}; return {doc(id){return{set:async d=>{st[c][id]=JSON.parse(JSON.stringify(d));note(c)},delete:async()=>{delete st[c][id];note(c)}}},onSnapshot(cb){(ls[c]=ls[c]||[]).push(cb);note(c)}}}}; }
const db = fakeDb();
const dom = new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://x.test/',beforeParse(w){ w.claude={use:async n=>n==='db'?db:null};
  // The pasted rows below use fixed Nov/Dec 2026 dates, so the page runs on a fixed "today" before them.
  // Otherwise those files would pass their departure, move to the Archive and drop out of the Files list.
  const RealDate=w.Date, NOW=RealDate.parse('2026-11-10T09:00:00Z'), shift=NOW-RealDate.now();
  class FixedDate extends RealDate{ constructor(...a){ if(a.length) super(...a); else super(RealDate.now()+shift); } static now(){ return RealDate.now()+shift; } }
  w.Date=FixedDate; }});
const w=dom.window,d=w.document,$=i=>d.getElementById(i); let bad=0;
const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(c||x===undefined?'':'  -> '+x)); if(!c)bad++;}; const sleep=ms=>new Promise(r=>setTimeout(r,ms));
process.on('unhandledRejection', e=>{console.log('CRASH:', e && e.stack || e); process.exit(1)});
w.onerror=(m)=>{console.log('PAGE ERROR',m);bad++};
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const sd=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(s||''); if(!m) return ''; const y=+m[1]; return (+m[3])+' '+MON[+m[2]-1]+(y!==new w.Date().getFullYear()?" '"+String(y).slice(2):'');};
// Line icons are drawn as SVG, so a test spots one by a piece of its path.
const ICO={alert:'M12 3l10 18H2L12 3z', check:'M5 12l5 5L20 7'};
const hasIc=(el,n)=>!!el && el.innerHTML.includes(ICO[n]);
const cells=row=>[...row.children].map(c=>c.textContent.replace(/\s+/g,' ').trim());
const docs=c=>Object.entries(db._st[c]||{}).map(([id,x])=>Object.assign({id},x));
const fileNo=no=>docs('files').find(f=>f.fileNo===no);
const cell=(r,f)=>d.querySelector('#bulkTable [data-r="'+r+'"][data-f="'+f+'"]');
const type=(r,f,v)=>{ const el=cell(r,f); el.value=v; el.dispatchEvent(new w.Event('input',{bubbles:true})); };
const blur=()=>d.querySelector('#bulkTable').dispatchEvent(new w.Event('focusout',{bubbles:true}));
const paste=(r,f,text)=>{ const ev=new w.Event('paste',{bubbles:true,cancelable:true}); ev.clipboardData={getData:()=>text}; cell(r,f).dispatchEvent(ev); return ev; };
const msgs=()=>[...d.querySelectorAll('#bulkTable .tbl-row')].map(r=>r.lastElementChild.textContent.trim());
const rowsN=()=>d.querySelectorAll('#bulkTable .tbl-row').length;
const idle=async()=>{ for(let i=0;i<60;i++){ await sleep(50); if(!$('bulkSaveBtn').disabled) break; } await sleep(60); };

(async()=>{ await sleep(300);
 await db.collection('files').doc('ex1').set({country:'egypt',fileNo:'SE9999',company:'Already Here',pax:2,bookingType:'individual',updatedAt:1}); await sleep(40);

 // ---------- opening ----------
 ok('a ▦ button in the top bar opens the table', !!$('bulkBtn') && (d.querySelector('#bulkBtn').click(), $('overlayBulk').classList.contains('open')));
 ok('it starts with 10 empty rows', rowsN()===10, rowsN());
 const heads=[...d.querySelectorAll('#bulkTable .tbl-head .c')].map(c=>c.textContent.trim());
 ok('columns: File No, Company, Main guest, Nationality, Arrival, Departure, Pax, Total, Cur, Company pays by, Office', JSON.stringify(heads.slice(1,12))===JSON.stringify(['File No','Company','Main guest','Nationality','Arrival','Departure','Pax','Total','Cur','Company pays by','Office']), JSON.stringify(heads));
 ok('the three date boxes are calendar pickers, the rest are plain', ['arrival','departure','payBy'].every(f=>cell(0,f).type==='date') && ['fileNo','company','guest','nat','pax','total','cur'].every(f=>cell(0,f).type==='text'));
 ok('delete button and File No stay pinned when you scroll sideways', d.querySelector('#bulkTable .tbl-row').children[0].classList.contains('s') && d.querySelector('#bulkTable .tbl-row').children[1].classList.contains('s2'));
 ok('nationality offers the list', [...d.querySelectorAll('#bulkNatList option')].some(o=>o.value==='Spain') && [...d.querySelectorAll('#bulkNatList option')].some(o=>o.value==='Mexico'));

 // ---------- typing ----------
 type(0,'fileNo','S-261126');
 ok('typing S-… sets the office to Dubai', cell(0,'fileNo').closest('.tbl-row').querySelector('select').value==='dubai');
 type(0,'fileNo','SE55');
 ok('...and SE… to Egypt', cell(0,'fileNo').closest('.tbl-row').querySelector('select').value==='egypt');
 type(0,'fileNo','');
 type(1,'fileNo','X-1'); const sel=cell(1,'fileNo').closest('.tbl-row').querySelector('select'); sel.value='dubai'; sel.dispatchEvent(new w.Event('input',{bubbles:true}));
 type(1,'fileNo','SE77');
 ok('an office you picked by hand is not overridden', cell(1,'fileNo').closest('.tbl-row').querySelector('select').value==='dubai');
 type(1,'fileNo','');
 d.querySelector('#bulkClearBtn').click(); await sleep(40);
 ok('Clear on an empty table just resets (no question)', !$('overlayConfirm').classList.contains('open') && rowsN()===10);

 // ---------- typing into the last row keeps a spare row, and your cursor ----------
 const last=rowsN()-1; cell(last,'company').focus(); type(last,'company','Z');
 ok('typing in the last row adds a spare row below', rowsN()===11);
 ok('...and keeps you in the same box', d.activeElement && d.activeElement.dataset.r===String(last) && d.activeElement.dataset.f==='company' && d.activeElement.value==='Z');
 type(last,'company','');
 d.querySelector('#bulkClearBtn').click(); await sleep(40);

 // ---------- Enter moves down ----------
 cell(0,'company').focus(); cell(0,'company').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
 ok('Enter moves to the same column in the next row', d.activeElement.dataset.r==='1' && d.activeElement.dataset.f==='company');
 const n0=rowsN(); cell(n0-1,'pax').focus(); cell(n0-1,'pax').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
 ok('Enter on the last row adds a row', rowsN()===n0+1 && d.activeElement.dataset.r===String(n0));

 // ---------- paste from a spreadsheet ----------
 const serial=Math.round((Date.UTC(2026,10,25)-Date.UTC(1899,11,30))/864e5);
 const sheet=[
  'File No\tCompany\tMain guest\tNationality\tArrival\tDeparture\tPax\tTotal\tCur\tPays by',
  'SE1001\tJulia Tours\tAna García\tSpanish\t25/11/2026\t02/12/2026\t12\t5,000\tUSD\t20/10/2026',
  'S-261126\tGulf Co\tJohn Smith\tPortugal\t3-Dec-26\t10 Dec 2026\t4\t1.500,50\tEUR\t',
  'SE1003\tAbreu\t\tBrazil\t2026-12-01\t2026-12-08\t2\t800 USD\t\t',
  'SE1004\tSerial Co\t\tMexico\t'+serial+'\t\t3\t\t\t'
 ].join('\r\n')+'\r\n';
 d.querySelector('#bulkClearBtn').click(); await sleep(40);
 const ev=paste(0,'fileNo',sheet);
 ok('pasting several rows is taken over (not left to the browser)', ev.defaultPrevented===true);
 ok('the header row is skipped, rows land from the cell you pasted into', cell(0,'fileNo').value==='SE1001' && cell(1,'fileNo').value==='S-261126' && cell(3,'fileNo').value==='SE1004');
 ok('every column lands where it should, main guest included', cell(0,'company').value==='Julia Tours' && cell(0,'guest').value==='Ana García' && cell(0,'nat').value==='Spanish' && cell(0,'pax').value==='12' && cell(0,'total').value==='5,000' && cell(0,'cur').value==='USD');
 ok('pasted dates (25/11/2026, 3-Dec-26, 10 Dec 2026, an Excel number) become calendar dates', cell(0,'arrival').value==='2026-11-25' && cell(0,'departure').value==='2026-12-02' && cell(0,'payBy').value==='2026-10-20' && cell(1,'arrival').value==='2026-12-03' && cell(1,'departure').value==='2026-12-10' && cell(3,'arrival').value==='2026-11-25', [cell(0,'arrival').value,cell(1,'arrival').value,cell(3,'arrival').value].join());
 ok('the departure calendar cannot go before the arrival', cell(0,'departure').min==='2026-11-25');
 ok('the office follows each pasted file number', cell(1,'fileNo').closest('.tbl-row').querySelector('select').value==='dubai' && cell(0,'fileNo').closest('.tbl-row').querySelector('select').value==='egypt');
 ok('a spare empty row is kept below', cell(rowsN()-1,'fileNo').value==='');
 const ev2=paste(5,'company','just one value'); ok('pasting a single value is left to the browser', ev2.defaultPrevented===false);
 paste(6,'company','Late Co\tG\tSpanish\t01/02/2027');   // pasting in the middle of a row starts from that column
 ok('pasting into the middle of a row starts from that column', cell(6,'company').value==='Late Co' && cell(6,'guest').value==='G' && cell(6,'nat').value==='Spanish' && cell(6,'arrival').value==='2027-02-01');
 type(6,'company',''); type(6,'guest',''); type(6,'nat',''); type(6,'arrival','');

 // ---------- problems are shown, good rows still save ----------
 type(5,'fileNo','SE1001'); type(5,'company','Dup');                           // same as row 1
 type(6,'fileNo','SE9999'); type(6,'company','Exists');                        // already in the app
 type(7,'company','No number only');                                           // no file number
 type(8,'fileNo','SE1008'); paste(8,'arrival','31/02/2026\t\tx\tabc');         // a date that does not exist, bad pax, bad total (pasted: a calendar box can't hold them)
 type(9,'fileNo','SE1009'); type(9,'arrival','2026-12-10'); type(9,'departure','2026-12-05');          // departure before arrival
 type(10,'fileNo','SE1010'); paste(10,'payBy','30/11\t');                          // date without a year
 blur(); const m=msgs();
 ok('same file number twice is flagged on the second one', /Same File No as row 1/.test(m[5]), m[5]);
 ok('a file number already in the app is flagged', /File already exists/.test(m[6]), m[6]);
 ok('an unreadable pasted date is named with what you pasted, pax and total too', /Arrival “31\/02\/2026” is not a date I can read/.test(m[8]) && /Pax is not a number/.test(m[8]) && /Total is not a number/.test(m[8]), m[8]);
 ok('...and the calendar box stays empty rather than holding junk', cell(8,'arrival').value==='' && cell(8,'arrival').classList.contains('bad'));
 ok('departure calendar starts at the arrival date', cell(9,'departure').min==='2026-12-10');
 ok('departure before arrival is caught', /Departure before arrival/.test(m[9]), m[9]);
 ok('a date with no year is not guessed', /Pay-by “30\/11” is not a date I can read/.test(m[10]), m[10]);
 ok('the bad boxes are marked red', cell(5,'fileNo').classList.contains('bad') && cell(10,'payBy').classList.contains('bad') && !cell(0,'fileNo').classList.contains('bad'));
 ok('a missing file number is only reported when you save, not while typing', m[7]==='');
 ok('the summary counts rows and problems', /\d+ rows filled · 5 need attention/.test($('bulkSummary').textContent), $('bulkSummary').textContent);

 $('bulkCurrency').value='USD'; $('bulkSaveBtn').click(); await idle();
 const a=fileNo('SE1001'), b=fileNo('S-261126'), c=fileNo('SE1003'), e=fileNo('SE1004');
 ok('the good rows were created (4 files)', !!a && !!b && !!c && !!e && docs('files').length===5, docs('files').map(f=>f.fileNo).join());
 ok('SE1001: office, dates (day first), pax, group, total with thousands comma', a.country==='egypt' && a.arrival==='2026-11-25' && a.departure==='2026-12-02' && a.pax===12 && a.bookingType==='group' && a.invoiceTotal===5000 && a.invoiceCurrency==='USD', JSON.stringify([a.country,a.arrival,a.departure,a.pax,a.bookingType,a.invoiceTotal]));
 ok('"Spanish" is stored as Spain (the list value)', a.companyNationality==='Spain', a.companyNationality);
 ok('the main guest is saved', a.guestName==='Ana García' && b.guestName==='John Smith' && c.guestName==='', JSON.stringify([a.guestName,b.guestName,c.guestName]));
 ok('S-261126: Dubai office and destination, "3-Dec-26", "10 Dec 2026", 1.500,50 EUR', b.country==='dubai' && b.destMode==='dubai' && b.arrival==='2026-12-03' && b.departure==='2026-12-10' && b.invoiceTotal===1500.5 && b.invoiceCurrency==='EUR' && b.bookingType==='individual', JSON.stringify([b.country,b.arrival,b.departure,b.invoiceTotal,b.invoiceCurrency]));
 ok('a blank currency takes the default for blank rows', c.invoiceCurrency==='USD' && c.invoiceTotal===800, JSON.stringify([c.invoiceCurrency,c.invoiceTotal]));
 ok('"5000 USD" in the Total box reads as 5000; an Excel date number becomes the date', c.invoiceTotal===800 && e.arrival==='2026-11-25');
 ok('a file looks exactly like one made with the form (checklist, office docs)', a.passports===false && a.domestic===false && a.finalFiles===false && a.airportSign===false && b.passports===null && c.airportSign===null && a.destMode==='egypt' && a.linkedFileId===null);
 const pays=docs('payments');
 ok('"Company pays by" made one payment of 100% on that date, with the amount', pays.length===1 && pays[0].fileId===a.id && pays[0].percent===100 && pays[0].amount===5000 && pays[0].dueDate==='2026-10-20' && pays[0].status==='pending' && pays[0].direction==='receive', JSON.stringify(pays));
 ok('the table stays open with only the problem rows, each with its message', $('overlayBulk').classList.contains('open') && msgs().filter(Boolean).length===6, msgs().filter(Boolean).length);
 ok('...and a toast says what happened', /Saved 4 · 6 rows need attention/.test(($('appToast')||{textContent:''}).textContent), ($('appToast')||{}).textContent);
 ok('saved rows are gone from the table (the duplicate stays, and now says the file exists)', ![...d.querySelectorAll('#bulkTable [data-f="company"]')].some(i=>['Julia Tours','Gulf Co','Abreu','Serial Co'].includes(i.value)) && msgs().some(x=>/File already exists/.test(x)));

 // the files line shows the company's payment deadline
 d.querySelector('nav.tabs button[data-view="files"]').click(); await sleep(30);
 const row=n=>cells([...d.querySelectorAll('#filesList .tbl-row')].find(r=>cells(r)[0].startsWith(n)));
 const rows1=[...d.querySelectorAll('#filesList .tbl-row')].find(r=>cells(r)[0].startsWith('SE1001'));
 ok('the Files list has a "Company pays by" column', [...d.querySelectorAll('#filesList .tbl-head .c')].map(x=>x.textContent.trim()).includes('Company pays by'));
 ok('a file with money due shows date and amount, and is red when late', cells(rows1)[10]===sd('2026-10-20')+' · 5,000 USD' && rows1.children[10].classList.contains('red'), cells(rows1)[10]);
 ok('a file with no payments shows a dash', row('S-261126')[10]==='—', JSON.stringify(row('S-261126')));
 ok('the late payment also flags the whole file', rows1.classList.contains('red') && cells(rows1)[11]==='1' && hasIc(rows1.children[11],'alert'), cells(rows1)[11]);
 d.querySelector('nav.tabs button[data-view="dashboard"]').click(); await sleep(30);
 ok('and it is in the Overview To do list', [...d.querySelectorAll('#dashTodo .tbl-row')].some(r=>/Receive 100% from Julia Tours · 5,000 USD/.test(r.textContent)));

 // paid / several instalments
 const pid=pays[0].id; await db.collection('payments').doc(pid).set(Object.assign({}, docs('payments')[0], {status:'paid'})); await sleep(40);
 d.querySelector('nav.tabs button[data-view="files"]').click(); await sleep(20);
 const r1=()=>[...d.querySelectorAll('#filesList .tbl-row')].find(r=>cells(r)[0].startsWith('SE1001'));
 ok('when everything is paid it says so', cells(r1())[10]==='paid' && hasIc(r1().children[10],'check'), cells(r1())[10]);
 await db.collection('payments').doc('x1').set({fileId:a.id,direction:'receive',percent:30,amount:0,currency:'USD',dueDate:'2027-01-10',status:'pending',updatedAt:1});
 await db.collection('payments').doc('x2').set({fileId:a.id,direction:'receive',percent:70,amount:0,currency:'USD',dueDate:'2027-02-10',status:'pending',updatedAt:1}); await sleep(40);
 ok('with several instalments it shows the next one and how many more', /^.* · 1,500 USD \+1$/.test(cells(r1())[10]) && !r1().children[10].classList.contains('red'), cells(r1())[10]);

 // ---------- keep what you typed, then finish ----------
 d.querySelector('#bulkBtn').click();
 ok('closing and reopening keeps the unsaved rows', cell(0,'fileNo').value==='SE1001' || [...d.querySelectorAll('#bulkTable [data-f="fileNo"]')].some(i=>i.value==='SE1008'));
 // fix the problem rows
 const idx=no=>[...d.querySelectorAll('#bulkTable [data-f="fileNo"]')].findIndex(i=>i.value===no);
 const fix=(no,f,v)=>type(idx(no),f,v);
 fix('SE1001','fileNo','SE1005'); fix('SE9999','fileNo','SE1006');
 fix('SE1008','arrival','2026-12-01'); fix('SE1008','pax','2'); fix('SE1008','total','900');
 fix('SE1009','departure','2026-12-12'); fix('SE1010','payBy','2026-11-30');
 const noNum=[...d.querySelectorAll('#bulkTable [data-f="company"]')].findIndex(i=>i.value==='No number only'); type(noNum,'fileNo','SE1007');
 $('bulkSaveBtn').click(); await idle();
 ok('after fixing, everything saves and the table closes', !$('overlayBulk').classList.contains('open') && docs('files').length===11, docs('files').length+' / open='+$('overlayBulk').classList.contains('open'));
 ok('the toast says how many were saved', /Saved 6 files/.test($('appToast').textContent), $('appToast').textContent);
 d.querySelector('#bulkBtn').click();
 ok('and the table is empty again for next time', rowsN()===10 && [...d.querySelectorAll('#bulkTable [data-f]')].every(i=>i.tagName==='SELECT' || i.value===''));
 type(0,'fileNo','SE2000'); type(0,'company','Keep me'); d.querySelector('#bulkClearBtn').click(); await sleep(40);
 ok('Clear asks first when there is something typed', $('overlayConfirm').classList.contains('open'));
 d.getElementById('confirmYesBtn').dispatchEvent(new w.Event('click',{bubbles:true})); await sleep(60);
 ok('...and clears it when you say yes', cell(0,'fileNo').value==='' && rowsN()===10);
 type(2,'fileNo','SE2001'); type(3,'fileNo','SE2002'); const before=rowsN();
 d.querySelector('#bulkTable [data-del="2"]').dispatchEvent(new w.Event('click',{bubbles:true}));
 ok('✕ removes a row', cell(2,'fileNo').value==='SE2002' && rowsN()===before-1);
 ok('all the new files are in the Files list', (d.querySelector('nav.tabs button[data-view="files"]').click(), [...d.querySelectorAll('#filesList .tbl-row')].length===11));

 console.log(bad?`\n${bad} FAILED`:'\nBULK ADD OK'); process.exit(bad?1:0); })();
