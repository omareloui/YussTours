const fs = require('fs'); const { JSDOM } = require('jsdom');
const APP_HTML = process.env.APP_HTML || require('path').join(__dirname, '..', 'frontend', 'index.html');
const html = fs.readFileSync(APP_HTML,'utf8');
function fakeDb(){ const st={}, ls={}; const note=c=>(ls[c]||[]).forEach(cb=>cb({docs:Object.entries(st[c]||{}).map(([id,d])=>({id,data:()=>d}))}));
  return {_st:st, collection(c){ st[c]=st[c]||{}; return {doc(id){return{set:async d=>{st[c][id]=d;note(c)},delete:async()=>{delete st[c][id];note(c)}}},onSnapshot(cb){(ls[c]=ls[c]||[]).push(cb);note(c)}}}}; }
const db = fakeDb();
const dom = new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://x.test/',beforeParse(w){ w.claude={use:async n=>n==='db'?db:null}; }});
const w=dom.window,d=w.document,$=i=>d.getElementById(i); let bad=0;
const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(c||x===undefined?'':'  -> '+x)); if(!c)bad++;}; const sleep=ms=>new Promise(r=>setTimeout(r,ms));
process.on('unhandledRejection', e=>{console.log('CRASH:', e && e.stack || e); process.exit(1)});
w.onerror=(m)=>{console.log('PAGE ERROR',m);bad++};
const set=(i,v)=>{$(i).value=v;$(i).dispatchEvent(new w.Event('input',{bubbles:true}));$(i).dispatchEvent(new w.Event('change',{bubbles:true}))};
const click=el=>el.dispatchEvent(new w.Event('click',{bubbles:true}));
const toast=()=>{const t=$('appToast'); return t?t.textContent:''};
// same logic as the app's date shortener, so the expectations don't depend on today's date
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const sd=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(s||''); if(!m) return ''; const y=+m[1]; return (+m[3])+' '+MON[+m[2]-1]+(y!==new Date().getFullYear()?" '"+String(y).slice(2):'');};
const iso=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
// Line icons are drawn as SVG, so a test spots one by a piece of its path.
const ICO={alert:'M12 3l10 18H2L12 3z', swap:'M4 8h15l-3-3', hourglass:'M6 3h12M6 21h12'};
const hasIc=(el,n)=>!!el && el.innerHTML.includes(ICO[n]);
const cells=row=>[...row.children].map(c=>c.textContent.replace(/\s+/g,' ').trim());
const tblRows=sel=>[...d.querySelectorAll(sel+' .tbl-row')];
const heads=sel=>{const h=d.querySelector(sel+' .tbl-head'); return h?cells(h):null};
const rowFor=(sel,txt)=>tblRows(sel).find(r=>cells(r).some(c=>c.includes(txt)));
// These checks are about layout, so the automatic "Reconfirmation sent" task (see reconfirm_test.js) is taken out of the way.
const dropReconfirm=async()=>{ for(const [id,t] of Object.entries(db._st.tasks||{})) if(t.autoReconfirm) await db.collection('tasks').doc(id).delete(); await sleep(30); };
// a cell of the spreadsheet-style entry tables (payments, hotels)
const sheetSet=(tbl,row,f,v)=>{ const el=d.querySelector('#'+tbl+' [data-r="'+row+'"][data-f="'+f+'"]'); if(el.type==='checkbox') el.checked=v; else el.value=v; el.dispatchEvent(new w.Event('input',{bubbles:true})); el.dispatchEvent(new w.Event('change',{bubbles:true})); };
const sheetGet=(tbl,row,f)=>d.querySelector('#'+tbl+' [data-r="'+row+'"][data-f="'+f+'"]').value;
const addBooking=async(o)=>{ $('addBookingBtn').click(); d.querySelector('#overlayBookingForm .seg-btype[data-val="'+(o.type||'hotel')+'"]').click(); set('bkName',o.name); if((o.type||'hotel')==='hotel') set('bkCity',o.city||'Cairo');
  if(o.in) set('bkCheckIn',o.in); if(o.out) set('bkCheckOut',o.out); if(o.date) set('bkDate',o.date); if(o.deadline) set('bkBookBy',o.deadline); $('saveBookingBtn').click(); await sleep(100); };

(async()=>{ await sleep(300);
 const ARR=iso(10), DEP=iso(18);
 // ---------------- build some data through the real forms ----------------
 $('fabBtn').click(); set('fFileNo','SE100'); set('fCompany','Julia Tours'); set('fClient','Secret Guest Name'); set('fArrival',ARR); set('fDeparture',DEP); set('fPax','12');
 set('fInvoiceTotal','10000'); set('fInvoiceCurrency','USD'); $('saveFileBtn').click(); await sleep(150); await dropReconfirm();
 click(d.querySelector('#filesList [data-open]')); await sleep(80);
 await addBooking({name:'Ramses Hilton', in:iso(11), out:iso(15), deadline:iso(5)});
 await addBooking({name:'Overlap Inn', in:iso(13), out:iso(16)});
 await addBooking({type:'service', name:'Airport transfer', date:iso(11)});
 $('addTaskBtn').click(); set('tkTitle','Report to Hurghada office'); set('tkDueDate',iso(3)); $('saveTaskBtn').click(); await sleep(100);
 $('addTaskBtn').click(); set('tkTitle','Old task'); set('tkDueDate',iso(-2)); $('saveTaskBtn').click(); await sleep(100);
 $('addPaymentBtn').click(); sheetSet('payTable',0,'dueDate',iso(4)); sheetSet('payTable',0,'percent','30'); $('savePaysBtn').click(); await sleep(150);
 const fileId = d.querySelector('#filesList [data-open]').getAttribute('data-open');

 // ================= 1. FILES LIST: one spreadsheet line per file =================
 $('overlayFileDetail').classList.remove('open'); d.querySelector('nav.tabs button[data-view="files"]').click(); await sleep(30);
 ok('1: files are table rows, not cards', tblRows('#filesList').length===1 && !d.querySelector('#filesList .card'));
 ok('1: column headings', JSON.stringify(heads('#filesList'))===JSON.stringify(['File · Company','Office','Nationality','Destination','Arrival','Dep.','Pax','Pending','Reconfirm','Next due','Company pays by','Flags']), JSON.stringify(heads('#filesList')));
 const r = tblRows('#filesList')[0], c = cells(r);
 ok('1: file number first, company next to it', c[0]==='SE100 · Julia Tours', c[0]);
 ok('1: the guest name is NOT shown', !/Secret Guest Name/.test(d.querySelector('#filesList').textContent));
 ok('1: office chip (EGY / DXB)', c[1]==='EGY', c[1]);
 ok('1: arrival and departure on the same line', c[4]===sd(ARR) && c[5]===sd(DEP), c[4]+' / '+c[5]);
 ok('1: pax', c[6]==='12');
 const lateTodos=[...r.children[7].querySelectorAll('.todo.late')].map(x=>x.textContent);
 ok('1: 10 days before arrival, a missing flight, passports and contact are red with a warning icon', ['Intl. flight','Passports','Contact'].every(n=>lateTodos.includes(n)) && [...r.children[7].querySelectorAll('.todo.late')].every(x=>hasIc(x,'alert')), JSON.stringify(lateTodos));
 ok('1: ...other missing items stay yellow', !lateTodos.some(x=>/Final files|Domestic/.test(x)));
 ok('1: pending shows missing checklist items, never the visa', /Intl\. flight/.test(c[7]) && /Contact/.test(c[7]) && /Final files/.test(c[7]) && !/Visa/i.test(c[7]) && !/Ramses Hilton/.test(c[7]), c[7]);
 ok('1: next due is the overdue task, in red', /^Task: Old task · /.test(c[9]) && hasIc(r.children[9],'alert') && r.children[9].classList.contains('red'), c[9]);
 ok('1: flags show overdue count and overlap', /\d/.test(c[11]) && hasIc(r.children[11],'alert') && hasIc(r.children[11],'swap'), c[11]);
 ok('1: the row is marked red (overdue)', r.classList.contains('red'));
 ok('1: first column is pinned (sticky) for sideways scrolling', r.children[0].classList.contains('s'));
 click(r); await sleep(80);
 ok('1: clicking a row opens the file, titled "number · company"', $('overlayFileDetail').classList.contains('open') && $('detailClient').textContent==='SE100 · Julia Tours', $('detailClient').textContent);
 $('overlayFileDetail').classList.remove('open');

 // second + third + fourth files
 $('fabBtn').click(); set('fFileNo','S-261126'); set('fCompany','Gulf Co'); set('fPax','3'); $('saveFileBtn').click(); await sleep(120);
 $('fabBtn').click(); set('fFileNo','SE200'); set('fCompany','Today Co'); set('fArrival',iso(0)); set('fPax','14');
 d.querySelector('#overlayFileForm .seg-gstatus[data-val="pending"]').click(); $('saveFileBtn').click(); await sleep(120); await dropReconfirm();
 ok('1: country comes from the number: S-… is Dubai', cells(rowFor('#filesList','S-261126'))[1]==='DXB');
 ok('1: a Dubai file lists only the shared items as pending', cells(rowFor('#filesList','S-261126'))[7]==='Intl. flightContact', cells(rowFor('#filesList','S-261126'))[7]);
 $('sortSel').value='clientPay'; $('sortSel').dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(30);
 ok('1: sort by client payment puts the file with a payment due first', cells(tblRows('#filesList')[0])[0].startsWith('SE100'), cells(tblRows('#filesList')[0])[0]);
 $('sortSel').value='arrival'; $('sortSel').dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(30);
 ok('1: pending group is flagged "Grp" with a yellow row', /Grp/.test(cells(rowFor('#filesList','SE200'))[11]) && rowFor('#filesList','SE200').classList.contains('yellow'));
 // grouping
 click(d.querySelector('#groupChips [data-group="company"]')); await sleep(30);
 const groups=[...d.querySelectorAll('#filesList .tbl-group')].map(g=>g.textContent.replace(/\s+/g,' ').trim());
 ok('1: grouping adds a band per company', groups.length===3 && groups.includes('Gulf Co (1)') && groups.includes('Julia Tours (1)'), JSON.stringify(groups));
 click(d.querySelector('#groupChips [data-group="none"]'));

 // ================= 2. TASKS: File | Company | Date | Task everywhere =================
 d.querySelector('nav.tabs button[data-view="followups"]').click(); await sleep(30);
 ok('2: Follow-ups headings are File / Company / Date / Task', JSON.stringify(heads('#fuOpen'))===JSON.stringify(['File','Company','Date','Task']), JSON.stringify(heads('#fuOpen')));
 const fu = tblRows('#fuOpen');
 ok('2: sorted by date, overdue first, in red', cells(fu[0])[3]==='Task: Old task' && fu[0].classList.contains('red'), JSON.stringify(cells(fu[0])));
 ok('2: row = file number, company, date, task', cells(fu[0])[0]==='SE100' && cells(fu[0])[1]==='Julia Tours' && cells(fu[0])[2]===sd(iso(-2)), JSON.stringify(cells(fu[0])));
 const hur = rowFor('#fuOpen','Report to Hurghada');
 ok('2: other task rows follow the same shape', cells(hur)[0]==='SE100' && cells(hur)[2]===sd(iso(3)), JSON.stringify(cells(hur)));
 ok('2: hotel deadlines are listed the same way', cells(rowFor('#fuOpen','Deadline: Ramses Hilton'))[0]==='SE100');
 click(hur); await sleep(80);
 ok('2: tapping one opens its file', $('overlayFileDetail').classList.contains('open') && $('detailClient').textContent==='SE100 · Julia Tours');
 $('overlayFileDetail').classList.remove('open');

 d.querySelector('nav.tabs button[data-view="dashboard"]').click(); await sleep(30);
 ok('2: the Overview "To do" list uses the same four columns', cells(tblRows('#dashTodo')[0]).length===4 && cells(tblRows('#dashTodo')[0])[0]==='SE100', JSON.stringify(cells(tblRows('#dashTodo')[0])));
 const pay = rowFor('#dashTodo','Receive 30%');
 ok('2: payments due: file, company, date, "Receive 30% from … · amount"', cells(pay)[0]==='SE100' && cells(pay)[1]==='Julia Tours' && cells(pay)[2]===sd(iso(4)) && /Receive 30% from Julia Tours · 3,000 USD/.test(cells(pay)[3]), JSON.stringify(cells(pay)));
 const today = tblRows('#dashToday')[0];
 ok('2: Today lists arrivals with file + company + date', today && cells(today)[0]==='SE200' && cells(today)[1]==='Today Co' && /^Arrival · 14 pax/.test(cells(today)[3]), today && JSON.stringify(cells(today)));
 const grp = tblRows('#dashGroups')[0];
 ok('2: pending groups listed as rows', grp && cells(grp)[0]==='SE200' && /Group pending · 14 pax/.test(cells(grp)[3]), grp && JSON.stringify(cells(grp)));
 ok('2: To receive / To pay are one-line rows', tblRows('#dashCurrency').length>=1 && /To receive/.test(cells(tblRows('#dashCurrency')[0])[0]));

 d.querySelector('nav.tabs button[data-view="calendar"]').click(); await sleep(30);
 click(d.querySelector('.cal-day.today')); await sleep(30);
 const cal = tblRows('#calDayList')[0];
 ok('2: calendar day list uses the same columns', cal && cells(cal)[0]==='SE200' && cells(cal)[1]==='Today Co' && /Arrival/.test(cells(cal)[3]), cal && JSON.stringify(cells(cal)));

 // ================= 3. INSIDE A FILE =================
 d.querySelector('nav.tabs button[data-view="files"]').click(); await sleep(20);
 click(rowFor('#filesList','SE100')); await sleep(80);
 ok('3: bookings headings', JSON.stringify(heads('#detailBookings'))===JSON.stringify(['Hotel / cruise / service','Check-in','Check-out','Nts','Deadline','Pay by','Paid / Total','']), JSON.stringify(heads('#detailBookings')));
 const hb = cells(rowFor('#detailBookings','Ramses Hilton'));
 ok('3: a hotel is one line: name, check-in, check-out, nights, deadline', /Ramses Hilton/.test(hb[0]) && hb[1]===sd(iso(11)) && hb[2]===sd(iso(15)) && hb[3]==='4' && hb[4]===sd(iso(5)), JSON.stringify(hb));
 ok('3: overlapping stays carry the overlap icon', hasIc(rowFor('#detailBookings','Overlap Inn').children[7],'swap') && hasIc(rowFor('#detailBookings','Ramses Hilton').children[7],'swap'));
 // cancelling one of them frees its nights: no more overlap, and the row says Cancelled
 click(rowFor('#detailBookings','Overlap Inn')); await sleep(40);
 ok('3: the booking form starts with "Reservation cancelled" unticked', $('bkCancelled').checked===false);
 $('bkCancelled').checked = true; $('bkCancelled').dispatchEvent(new w.Event('change',{bubbles:true}));
 ok('3: ...ticking it clears the overlap warning in the form', $('dupWarning').style.display==='none');
 $('saveBookingBtn').click(); await sleep(100);
 const oi = rowFor('#detailBookings','Overlap Inn');
 ok('3: a cancelled stay is marked Cancelled and no longer overlaps', /Cancelled/.test(cells(oi)[7]) && !hasIc(oi.children[7],'swap') && !hasIc(rowFor('#detailBookings','Ramses Hilton').children[7],'swap') && oi.classList.contains('cancelled'), JSON.stringify(cells(oi)));
 ok('3: ...and the file loses its overlap badge', !/overlapping stays/.test(d.querySelector('#overlayFileDetail').textContent));
 // a temporary / duplicate hold is a "bubble" until cancelled or turned into a normal booking
 $('addBookingBtn').click(); d.querySelector('#overlayBookingForm .seg-btype[data-val="hotel"]').click(); set('bkName','Spare Hold'); set('bkCity','Cairo'); set('bkCheckIn',iso(11)); set('bkCheckOut',iso(12));
 $('bkTemporary').checked = true; $('bkTemporary').dispatchEvent(new w.Event('change',{bubbles:true}));
 ok('3: a temporary hold has no "booked" box', $('bkConfirmedRow').style.display==='none');
 $('saveBookingBtn').click(); await sleep(100);
 ok('3: a temporary hold is labelled Bubble', /Bubble/.test(cells(rowFor('#detailBookings','Spare Hold'))[7]) && /1 bubble — cancel or book/.test(d.querySelector('#overlayFileDetail').textContent));
 click(rowFor('#detailBookings','Spare Hold')); await sleep(40);
 $('bkCancelled').checked = true; $('saveBookingBtn').click(); await sleep(100);
 ok('3: a cancelled bubble is no longer a bubble', !/Bubble/.test(cells(rowFor('#detailBookings','Spare Hold'))[7]) && /Cancelled/.test(cells(rowFor('#detailBookings','Spare Hold'))[7]) && !/cancel or book/.test(d.querySelector('#overlayFileDetail').textContent));
 const sv = cells(rowFor('#detailBookings','Airport transfer'));
 ok('3: a service has just its date, no check-out/nights', sv[1]===sd(iso(11)) && sv[2]==='' && sv[3]==='');
 ok('3: payments headings', JSON.stringify(heads('#detailPayments'))===JSON.stringify(['Date','%','Amount','Status','Details']), JSON.stringify(heads('#detailPayments')));
 const py = cells(tblRows('#detailPayments')[0]);
 ok('3: a payment is one line: date, %, amount, status', py[0]===sd(iso(4)) && py[1]==='30%' && py[2]==='3,000 USD' && py[3]==='pending', JSON.stringify(py));
 const tk = tblRows('#detailTasks');
 ok('3: tasks listed by date, overdue one in red', tk.length===2 && cells(tk[0])[2]==='Old task' && tk[0].classList.contains('red'), JSON.stringify(tk.map(cells)));
 const box = tk[1].querySelector('input[type=checkbox]');
 box.checked = true; click(box); box.dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(120);
 ok('3: ticking a task does NOT open the edit form', !$('overlayTaskForm').classList.contains('open'));
 ok('3: ...it marks it done (struck through) and logs it', tblRows('#detailTasks').some(r=>r.classList.contains('done') && /Hurghada/.test(r.textContent)) && /Task done: Report to Hurghada office/.test($('detailHistory').textContent));
 ok('3: tapping a task row opens it', (click(tblRows('#detailTasks')[0]), $('overlayTaskForm').classList.contains('open')));
 $('overlayTaskForm').classList.remove('open');
 const hist = tblRows('#detailHistory');
 ok('3: history is Date | Entry | auto', hist.length>=1 && JSON.stringify(heads('#detailHistory'))===JSON.stringify(['Date','Entry','']) && /auto/.test(cells(hist[0])[2]), JSON.stringify(hist.map(cells)));
 click(hist[0]); ok('3: tapping a history row opens it', $('overlayHistoryForm').classList.contains('open')); $('overlayHistoryForm').classList.remove('open');

 // ================= 4. PRODUCTION =================
 d.querySelector('nav.tabs button[data-view="production"]').click(); await sleep(30);
 ok('4: production is a table too', JSON.stringify(heads('#productionReport'))===JSON.stringify(['Group','Files','Pax','Production','Share']) && tblRows('#productionReport').length>=1, JSON.stringify(heads('#productionReport')));
 ok('4: row shows files, pax and the USD total', cells(tblRows('#productionReport')[0]).some(x=>/10,000 USD/.test(x)));

 // ================= 5. file number first elsewhere =================
 d.querySelector('nav.tabs button[data-view="files"]').click(); click(rowFor('#filesList','SE100')); await sleep(80);
 $('shareFileBtn').click();
 ok('5: share text starts with the file number, then the company', $('shareText').value.split('\n')[0]==='SE100 - Julia Tours', $('shareText').value.split('\n')[0]);
 $('overlayShare').classList.remove('open');

 // ================= 6. earlier features still work through the new screens =================
 $('editFileBtn').click(); ok('6: Airport sign still on group files', $('airportSignRow').style.display==='flex'); $('overlayFileForm').classList.remove('open');
 $('addBookingBtn').click(); click(d.querySelector('#overlayBookingForm .seg-btype[data-val="hotel"]')); set('bkName','Bad'); set('bkCity','Cairo'); set('bkCheckIn',iso(14)); set('bkCheckOut',iso(12)); $('saveBookingBtn').click(); await sleep(80);
 ok('6: check-out before check-in is still refused', /Check-out must be/.test(toast())); $('overlayBookingForm').classList.remove('open');
 $('addPaymentBtn').click(); sheetSet('payTable',0,'dueDate',iso(6)); sheetSet('payTable',0,'amount','2000');
 ok('6: payment amount still works out the %', sheetGet('payTable',0,'percent')==='20', sheetGet('payTable',0,'percent')); $('overlayPaySheet').classList.remove('open');
 $('overlayFileDetail').classList.remove('open');
 $('fabBtn').click(); set('fFileNo','S-261126');
 ok('6: file-number rules still pick the country', d.querySelector('#overlayFileForm .seg-country.active').dataset.val==='dubai'); $('overlayFileForm').classList.remove('open');
 ok('6: archive and cancelled lists are tables too', !!d.querySelector('#archiveList .empty, #archiveList .tbl') && !!d.querySelector('#cancelledList .empty, #cancelledList .tbl'));
 ok('6: all 8 tabs present', d.querySelectorAll('nav.tabs button').length===8);

 // ================= 7. REPORTS =================
 d.querySelector('nav.tabs button[data-view="reports"]').click(); await sleep(30);
 ok('7: reports view opens', $('view-reports').classList.contains('active'));
 ok('7: period defaults to this month', /^\d{4}-\d{2}-01$/.test($('repFrom').value) && $('repMonth').value===$('repFrom').value.slice(0,7));
 set('repFrom',iso(5)); set('repTo',iso(30));   // SE100 arrives on day 10; SE200 (today) stays out
 ok('7: picking dates by hand clears the month', $('repMonth').value==='');
 click(d.querySelector('#repOfficeChips .chip[data-office="egypt"]')); await sleep(20);
 const rep=()=>$('repSheet').textContent.replace(/\s+/g,' ');
 const repHeads=[...d.querySelectorAll('#repSheet .rep-table th')].map(x=>x.textContent.trim());
 ok('7: same general columns as the Files tab, plus hotels', JSON.stringify(repHeads)===JSON.stringify(['File · Company','Office','Nationality','Destination','Arrival','Dep.','Pax','Hotels / cruises','Reconfirmation','Company payment']), JSON.stringify(repHeads));
 ok('7: title says office and period', /Egypt files ·/.test(d.querySelector('#repSheet h1').textContent), d.querySelector('#repSheet h1').textContent);
 const repRow=[...d.querySelectorAll('#repSheet .rep-table tbody tr')].find(tr=>/SE100/.test(tr.textContent));
 ok('7: the Egypt file arriving in the period is listed', !!repRow);
 ok('7: its hotels are listed with city', repRow && /Ramses Hilton \(Cairo\)/.test(repRow.textContent), repRow && repRow.textContent);
 ok('7: ...but not the stay cancelled in step 3', repRow && !/Overlap Inn/.test(repRow.textContent), repRow && repRow.textContent);
 const repCells=tr=>[...tr.children].map(c=>c.textContent.replace(/\s+/g,' ').trim());
 ok('7: company payment is short like on Files: the next due date and amount', repRow && repCells(repRow)[9].startsWith(sd(iso(4))) && !/Pending|next /.test(repCells(repRow)[9]), repRow && repCells(repRow)[9]);
 // hiding columns
 const colChip=k=>d.querySelector('#repColChips .chip[data-col="'+k+'"]');
 ok('7: every column but File · Company has a chip, all shown at first', d.querySelectorAll('#repColChips .chip').length===9 && d.querySelectorAll('#repColChips .chip.active').length===9);
 click(colChip('hotels')); await sleep(20);
 const heads2=[...d.querySelectorAll('#repSheet .rep-table th')].map(x=>x.textContent.trim());
 const row2=[...d.querySelectorAll('#repSheet .rep-table tbody tr')].find(tr=>/SE100/.test(tr.textContent));
 ok('7: tapping Hotels / cruises hides that column, header and cells', !heads2.includes('Hotels / cruises') && heads2.length===9 && row2.children.length===9 && !/Ramses Hilton/.test(row2.textContent) && !colChip('hotels').classList.contains('active'), JSON.stringify(heads2));
 ok('7: ...and the choice is remembered', JSON.parse(w.localStorage.getItem('repHiddenCols')).includes('hotels'));
 click(colChip('hotels')); await sleep(20);
 ok('7: tapping it again brings it back', [...d.querySelectorAll('#repSheet .rep-table th')].length===10 && colChip('hotels').classList.contains('active'));
 ok('7: reconfirmation column shows a status', repRow && /^(—|Sent|Not sent|Overdue)/.test(repCells(repRow)[8]), repRow && repCells(repRow)[8]);
 ok('7: services are not listed as hotels', repRow && !/Airport transfer/.test(repRow.textContent));
 ok('7: the guest name is NOT shown', !/Secret Guest Name/.test(rep()));
 ok('7: pending/next-due columns are left out', !/Final files|Next due/.test(rep()));
 ok('7: summary counts the guests', [...d.querySelectorAll('#repSheet .rep-kpi')].some(k=>/Guests/.test(k.textContent) && k.querySelector('.num').textContent==='12'));
 click(d.querySelector('#repOfficeChips .chip[data-office="dubai"]')); await sleep(20);
 ok('7: the Dubai report leaves the Egypt file out', !/SE100/.test(rep()));
 click(d.querySelector('#repOfficeChips .chip[data-office="egypt"]')); set('repFrom',iso(40)); set('repTo',iso(60)); await sleep(20);
 ok('7: files arriving outside the period are left out', !/SE100/.test(rep()) && /No files match/.test(rep()));
 set('repBasis','overlap'); set('repFrom',iso(12)); set('repTo',iso(13)); await sleep(20);
 ok('7: "traveling in the period" catches a file mid-trip', /SE100/.test(rep()));
 ok('7: a PDF download button is there', !!$('repPdfBtn'));
 set('repPay','notfull'); await sleep(20);
 ok('7: "not paid in full" keeps the file with a pending payment', /SE100/.test(rep()) && /Not paid in full/.test(d.querySelector('#repSheet .rep-band .sub').textContent));
 set('repPay','full'); await sleep(20);
 ok('7: "paid in full" leaves it out', !/SE100/.test(rep()));
 set('repPay','any'); set('repReconf','sent'); await sleep(20);
 ok('7: "reconfirmed" leaves out a file not reconfirmed', !/SE100/.test(rep()));
 set('repReconf','notsent'); await sleep(20);
 ok('7: "not reconfirmed" keeps it', /SE100/.test(rep()));
 set('repReconf','any');

 console.log(bad?`\n${bad} FAILED`:'\nALL LAYOUT CHECKS PASSED'); process.exit(bad?1:0); })();
