const fs = require('fs'); const { JSDOM } = require('jsdom');
const APP_HTML = process.env.APP_HTML || require('path').join(__dirname, '..', 'frontend', 'index.html');
const html = fs.readFileSync(APP_HTML,'utf8');
function fakeDb(){ const st={}, ls={}; const note=c=>(ls[c]||[]).forEach(cb=>cb({docs:Object.entries(st[c]||{}).map(([id,d])=>({id,data:()=>d}))}));
  return {_st:st, collection(c){ st[c]=st[c]||{}; return {doc(id){return{set:async d=>{st[c][id]=JSON.parse(JSON.stringify(d));note(c)},delete:async()=>{delete st[c][id];note(c)}}},onSnapshot(cb){(ls[c]=ls[c]||[]).push(cb);note(c)}}}}; }
const db = fakeDb();
const dom = new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://x.test/',beforeParse(w){ w.claude={use:async n=>n==='db'?db:null}; }});
const w=dom.window,d=w.document,$=i=>d.getElementById(i); let bad=0;
const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(c||x===undefined?'':'  -> '+x)); if(!c)bad++;}; const sleep=ms=>new Promise(r=>setTimeout(r,ms));
process.on('unhandledRejection', e=>{console.log('CRASH:', e && e.stack || e); process.exit(1)});
w.onerror=(m)=>{console.log('PAGE ERROR',m);bad++};
const set=(i,v)=>{$(i).value=v;$(i).dispatchEvent(new w.Event('input',{bubbles:true}));$(i).dispatchEvent(new w.Event('change',{bubbles:true}))};
const click=el=>el.dispatchEvent(new w.Event('click',{bubbles:true}));
const toast=()=>{const t=$('appToast'); return t?t.textContent:''};
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const sd=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(s||''); if(!m) return ''; const y=+m[1]; return (+m[3])+' '+MON[+m[2]-1]+(y!==new Date().getFullYear()?" '"+String(y).slice(2):'');};
const iso=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
const cells=row=>[...row.children].map(c=>c.textContent.replace(/\s+/g,' ').trim());
const tblRows=sel=>[...d.querySelectorAll(sel+' .tbl-row')];
const rowFor=(sel,txt)=>tblRows(sel).find(r=>cells(r).some(c=>c.includes(txt)));
const docs=c=>Object.entries(db._st[c]||{}).map(([id,x])=>Object.assign({id},x));
const fileNo=no=>docs('files').find(f=>f.fileNo===no);
const autoTasks=id=>docs('tasks').filter(t=>t.fileId===id && t.autoDest);
const office=v=>click(d.querySelector('#overlayFileForm .seg-country[data-val="'+v+'"]'));
const dest=v=>click(d.querySelector('#overlayFileForm .seg-dest[data-val="'+v+'"]'));
const destActive=()=>d.querySelector('#overlayFileForm .seg-dest.active').dataset.val;
const chip=code=>click(d.querySelector('#destChips [data-dest="'+code+'"]'));
const chipOn=code=>d.querySelector('#destChips [data-dest="'+code+'"]').classList.contains('active');
const leg=(code,a,dp)=>{ const A=d.querySelector('.leg-arr[data-code="'+code+'"]'); A.value=a; A.dispatchEvent(new w.Event('input',{bubbles:true}));
  const D=d.querySelector('.leg-dep[data-code="'+code+'"]'); D.value=dp; D.dispatchEvent(new w.Event('input',{bubbles:true})); };
const save=async()=>{ $('saveFileBtn').click(); await sleep(300); };
const openFile=async no=>{ d.querySelector('nav.tabs button[data-view="files"]').click(); click(rowFor('#filesList',no)); await sleep(80); };
const edit=async no=>{ await openFile(no); $('editFileBtn').click(); await sleep(30); };
const closeAll=()=>d.querySelectorAll('.overlay.open').forEach(o=>o.classList.remove('open'));

(async()=>{ await sleep(300);

 // ============ NATIONALITY ============
 $('fabBtn').click();
 const opts=[...d.querySelectorAll('#fNationality option')].map(o=>o.value);
 const MAIN=['Spain','Portugal','Egypt','United States','Israel','India','Vietnam','China'];
 const LATAM=['Argentina','Bolivia','Brazil','Chile','Colombia','Costa Rica','Cuba','Dominican Republic','Ecuador','El Salvador','Guatemala','Haiti','Honduras','Mexico','Nicaragua','Panama','Paraguay','Peru','Puerto Rico','Uruguay','Venezuela'];
 ok('N: nationality is a list with the countries you asked for, in your order', JSON.stringify(opts.slice(1,9))===JSON.stringify(MAIN), opts.slice(0,10).join());
 ok('N: ...all of Latin America, grouped', LATAM.every(c=>opts.includes(c)) && !!d.querySelector('#fNationality optgroup[label="Latin America"]'));
 ok('N: ...starts "not set" and ends with Other', opts[0]==='' && opts[opts.length-1]==='__other' && d.querySelector('#fNationality option[value="__other"]').textContent.startsWith('Other'));
 ok('N: the "Other" text box is hidden until Other is picked', $('fNationalityOther').style.display==='none');
 set('fFileNo','SE100'); set('fCompany','Julia Tours'); set('fNationality','Spain'); set('fClient','Ana'); set('fArrival',iso(10)); set('fDeparture',iso(18)); set('fPax','12'); await save();
 $('fabBtn').click(); set('fFileNo','SE101'); set('fCompany','Abreu'); set('fNationality','Portugal'); await save();
 $('fabBtn').click(); set('fFileNo','SE102'); set('fCompany','Levant Co'); set('fNationality','__other');
 ok('N: picking Other shows a box to type in', $('fNationalityOther').style.display==='block');
 set('fNationalityOther','Lebanon'); await save();
 ok('N: nationality has its own column', cells(rowFor('#filesList','SE100'))[2]==='Spain', JSON.stringify(cells(rowFor('#filesList','SE100'))));
 ok('N: a typed (Other) nationality shows in the list', cells(rowFor('#filesList','SE102'))[2]==='Lebanon');
 await edit('SE102'); ok('N: ...and reopens as Other with the text kept', $('fNationality').value==='__other' && $('fNationalityOther').value==='Lebanon' && $('fNationalityOther').style.display==='block'); closeAll();
 await edit('SE100'); ok('N: a listed one reopens selected', $('fNationality').value==='Spain' && $('fNationalityOther').style.display==='none'); closeAll();
 set('fileSearch','portugal');
 ok('N: search finds files by company nationality', tblRows('#filesList').length===1 && cells(tblRows('#filesList')[0])[0].startsWith('SE101'));
 set('fileSearch','');
 click(d.querySelector('#groupChips [data-group="nationality"]')); await sleep(30);
 const bands=[...d.querySelectorAll('#filesList .tbl-group')].map(g=>g.textContent.replace(/\s+/g,' ').trim());
 ok('N: group by nationality', bands.includes('Spain (1)') && bands.includes('Portugal (1)') && bands.includes('Lebanon (1)'), JSON.stringify(bands));
 click(d.querySelector('#groupChips [data-group="none"]'));
 // files saved when the field was free text ("Spanish") are read as the country
 await db.collection('files').doc('legacynat').set({country:'egypt', fileNo:'SE-OLD', company:'Old Spanish Co', companyNationality:'Spanish', pax:2, bookingType:'individual', updatedAt:1});
 await sleep(60);
 ok('N: an older "Spanish" entry shows as Spain', cells(rowFor('#filesList','SE-OLD'))[2]==='Spain', cells(rowFor('#filesList','SE-OLD'))[2]);
 click(d.querySelector('#groupChips [data-group="nationality"]')); await sleep(30);
 ok('N: ...and groups with the other Spain files', [...d.querySelectorAll('#filesList .tbl-group')].some(g=>/^Spain \(2\)$/.test(g.textContent.replace(/\s+/g,' ').trim())));
 click(d.querySelector('#groupChips [data-group="none"]'));
 await edit('SE-OLD'); ok('N: ...and opens selected as Spain', $('fNationality').value==='Spain'); closeAll();
 // the nationality belongs to the company
 $('fabBtn').click(); set('fFileNo','SC1'); set('fCompany','Same Co'); set('fNationality','Portugal'); await save();
 $('fabBtn').click(); set('fFileNo','SC2'); set('fCompany','same co ');
 ok('N: typing a known company fills in its nationality', $('fNationality').value==='Portugal', $('fNationality').value);
 set('fCompany','Brand New Co'); ok('N: ...and clears it again for an unknown company', $('fNationality').value==='', $('fNationality').value);
 set('fCompany','Same Co'); set('fNationality','Brazil'); await save();
 ok('N: saving a nationality moves every file of the company to it', fileNo('SC1').companyNationality==='Brazil' && fileNo('SC2').companyNationality==='Brazil', fileNo('SC1').companyNationality);
 ok('N: ...other companies are left alone', fileNo('SE101').companyNationality==='Portugal');
 $('fabBtn').click(); set('fNationality','Chile'); set('fCompany','Same Co');
 ok('N: a nationality picked by hand is not overwritten by the company', $('fNationality').value==='Chile', $('fNationality').value); closeAll();
 await openFile('SE100'); ok('N: detail shows company · nationality', /Julia Tours\s*·\s*Spain/.test($('detailMeta').textContent.replace(/\s+/g,' ')), $('detailMeta').textContent.replace(/\s+/g,' ').slice(0,200)); closeAll();

 // ============ DESTINATION ============
 $('fabBtn').click();
 ok('D: destination starts as Egypt, combined options hidden', destActive()==='egypt' && $('destCombinedBlock').style.display==='none' && $('arrDepBlock').style.display!=='none');
 office('dubai'); ok('D: destination follows the office until you choose one', destActive()==='dubai');
 dest('egypt'); office('egypt'); office('dubai');
 ok('D: ...once chosen by hand it stays put', destActive()==='egypt');
 closeAll(); $('fabBtn').click(); set('fFileNo','S-261126');
 ok('D: a Dubai file number sets office AND destination to Dubai', d.querySelector('#overlayFileForm .seg-country.active').dataset.val==='dubai' && destActive()==='dubai');
 closeAll();

 // combined file: Egypt office -> Egypt + Jordan, each with its own dates
 $('fabBtn').click(); set('fFileNo','SE200'); set('fCompany','Combo Co'); set('fPax','4');
 dest('combined');
 ok('D: Combined shows the country picker with the office country already ticked', $('destCombinedBlock').style.display==='block' && chipOn('egypt') && !chipOn('jordan'));
 ok('D: all 14 countries are offered', d.querySelectorAll('#destChips .chip').length===14 && ['egypt','dubai','jordan','turkey','morocco','holyland','saudi','qatar','oman','bahrain','kuwait','maldives','india','thailand'].every(c=>d.querySelector('#destChips [data-dest="'+c+'"]')));
 ok('D: one country = the normal Arrival/Departure row', $('arrDepBlock').style.display!=='none' && d.querySelectorAll('#destLegs .leg-row').length===0);
 chip('jordan');
 ok('D: two countries = a date row for each, and the single row steps aside', d.querySelectorAll('#destLegs .leg-row').length===2 && $('arrDepBlock').style.display==='none');
 leg('egypt', iso(40), iso(44)); leg('jordan', iso(44), iso(47));
 await save();
 let f=fileNo('SE200');
 ok('D: file dates become the whole trip (first arrival → last departure)', f.arrival===iso(40) && f.departure===iso(47), f.arrival+' / '+f.departure);
 ok('D: destinations saved with their own dates', f.destMode==='combined' && f.destinations.length===2 && f.destinations[0].code==='egypt' && f.destinations[1].code==='jordan' && f.destinations[1].arrival===iso(44));
 const row=cells(rowFor('#filesList','SE200'));
 ok('D: list shows each country with its dates', /Egypt .* · Jordan /.test(row[3]), row[3]);
 ok('D: list arrival/departure show the whole trip', row[4]===sd(iso(40)) && row[5]===sd(iso(47)), row[4]+' / '+row[5]);
 ok('D: Jordan adds one automatic "Contact guest" task', autoTasks(f.id).length===1 && autoTasks(f.id)[0].title==='Contact guest' && autoTasks(f.id)[0].note==='Jordan' && autoTasks(f.id)[0].autoDest==='jordan' && !autoTasks(f.id)[0].done);
 ok('D: ...due on the day the guests arrive in Jordan', autoTasks(f.id)[0].dueDate===iso(44), autoTasks(f.id)[0].dueDate);
 ok('D: Egypt/Dubai never add that task', !autoTasks(f.id).some(t=>t.autoDest==='egypt'||t.autoDest==='dubai'));
 await edit('SE200'); await save();
 ok('D: saving again does not duplicate the task', autoTasks(f.id).length===1);
 await edit('SE200'); chip('turkey'); leg('turkey', iso(47), iso(50)); await save();
 ok('D: adding Turkey adds a second task', autoTasks(f.id).map(t=>t.autoDest).sort().join()==='jordan,turkey');
 ok('D: ...each due on its own arrival day', autoTasks(f.id).find(t=>t.autoDest==='turkey').dueDate===iso(47) && autoTasks(f.id).find(t=>t.autoDest==='jordan').dueDate===iso(44));
 ok('D: trip now ends with Turkey', fileNo('SE200').departure===iso(50));
 await edit('SE200'); chip('turkey'); await save();
 ok('D: taking Turkey off removes its (still open) task', autoTasks(f.id).map(t=>t.autoDest).join()==='jordan');
 ok('D: ...and the trip end goes back', fileNo('SE200').departure===iso(47));

 // follow-ups
 d.querySelector('nav.tabs button[data-view="followups"]').click(); await sleep(30);
 const fu=tblRows('#fuOpen'); const cg=fu.find(r=>/Contact guest \(Jordan\)/.test(r.textContent));
 ok('D: the task is listed in Follow-ups with file number, company and its country', cg && cells(cg)[0]==='SE200' && cells(cg)[1]==='Combo Co' && cells(cg)[3]==='Task: Contact guest (Jordan)', cg && JSON.stringify(cells(cg)));
 ok('D: ...dated the day the guests arrive there', cells(cg)[2]===sd(iso(44)), cells(cg)[2]);

 // the task follows the arrival date, but never overrides a date you typed on it
 await edit('SE200'); leg('jordan', iso(45), iso(47)); await save();
 ok('D: change the arrival and the open task moves with it', autoTasks(f.id)[0].dueDate===iso(45) && autoTasks(f.id)[0].autoDue===iso(45), autoTasks(f.id)[0].dueDate);
 await openFile('SE200'); click(rowFor('#detailTasks','Contact guest')); await sleep(40);
 set('tkDueDate', iso(43)); $('saveTaskBtn').click(); await sleep(100);
 await edit('SE200'); leg('jordan', iso(46), iso(47)); await save();
 ok('D: ...but a date you typed on the task yourself is left alone', autoTasks(f.id)[0].dueDate===iso(43), autoTasks(f.id)[0].dueDate);
 closeAll();

 // done task stays when the country is removed
 await openFile('SE200');
 const box=rowFor('#detailTasks','Contact guest').querySelector('input[type=checkbox]'); box.checked=true; click(box); box.dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(120);
 ok('D: the task shows its country in the file', /Contact guest/.test($('detailTasks').textContent) && /Jordan/.test($('detailTasks').textContent));
 $('editFileBtn').click(); chip('jordan'); await save();
 ok('D: a finished task is kept even if the country is removed', autoTasks(f.id).length===1 && autoTasks(f.id)[0].done===true);
 ok('D: one country left = back to the normal date row, saved as combined', fileNo('SE200').destMode==='combined' && fileNo('SE200').destinations.length===1);

 // a combined file with one non-main country: the file's own arrival is the day
 $('fabBtn').click(); set('fFileNo','SE-J'); set('fCompany','Jordan Only'); dest('combined'); chip('egypt'); chip('jordan'); set('fArrival',iso(30)); set('fDeparture',iso(33)); await save();
 ok('D: a trip to Jordan only: the task is due on the file arrival', autoTasks(fileNo('SE-J').id).length===1 && autoTasks(fileNo('SE-J').id)[0].dueDate===iso(30), JSON.stringify(autoTasks(fileNo('SE-J').id)));

 // validation
 await edit('SE200'); chip('egypt');
 await save(); ok('D: a combined file with no country is refused', /Pick at least one country/.test(toast()) && $('overlayFileForm').classList.contains('open'), toast());
 chip('egypt'); chip('qatar'); leg('egypt', iso(60), iso(62)); leg('qatar', iso(70), iso(65));
 await save(); ok('D: a country whose departure is before its arrival is refused', /In Qatar, departure must be/.test(toast()), toast());
 closeAll();

 // today + calendar use each country's own arrival
 $('fabBtn').click(); set('fFileNo','SE300'); set('fCompany','Today Combo'); set('fPax','6'); dest('combined'); chip('oman');
 leg('egypt', iso(-3), iso(0)); leg('oman', iso(0), iso(4)); await save();
 d.querySelector('nav.tabs button[data-view="dashboard"]').click(); await sleep(30);
 const today=tblRows('#dashToday').map(cells);
 ok('D: Today shows the Egypt departure and the Oman arrival for the same file', today.some(c=>c[0]==='SE300' && /^Departure · Egypt · 6 pax/.test(c[3])) && today.some(c=>c[0]==='SE300' && /^Arrival · Oman · 6 pax/.test(c[3])), JSON.stringify(today));
 d.querySelector('nav.tabs button[data-view="calendar"]').click(); click(d.querySelector('.cal-day.today')); await sleep(30);
 ok('D: calendar day list shows them too', tblRows('#calDayList').some(r=>/Arrival · Oman/.test(r.textContent)) && tblRows('#calDayList').some(r=>/Departure · Egypt/.test(r.textContent)));
 await openFile('SE300'); $('shareFileBtn').click();
 ok('D: share text lists the countries with dates', /Destinations: Egypt \(.* -> .*\), Oman \(.* -> .*\)/.test($('shareText').value), $('shareText').value);
 closeAll();
 await openFile('SE300');
 ok('D: detail shows destinations with dates', /Destination:\s*Egypt .* · Oman /.test($('detailMeta').textContent.replace(/\s+/g,' ')), $('detailMeta').textContent.replace(/\s+/g,' ').slice(0,260)); closeAll();

 // files saved before this change have no destination: they simply follow their office
 await db.collection('files').doc('oldfile').set({country:'dubai', fileNo:'S-250101', company:'Old Co', arrival:iso(80), departure:iso(85), pax:2, bookingType:'individual', updatedAt:1});
 await sleep(60);
 const old=cells(rowFor('#filesList','S-250101'));
 ok('D: an older file shows its office as the destination', old[1]==='DXB' && old[3]==='Dubai', JSON.stringify(old));
 await edit('S-250101'); ok('D: ...and opens with Dubai selected, no combined options', destActive()==='dubai' && $('destCombinedBlock').style.display==='none'); closeAll();

 // ============ LINKED FILES ============
 $('fabBtn').click(); set('fFileNo','SE-L1'); set('fCompany','Link Co'); set('fNationality','Spain'); set('fClient','Ana'); set('fGuestContact','111'); set('fPax','8');
 set('fArrival',iso(20)); set('fDeparture',iso(25)); set('fInvoiceTotal','5000'); set('fInvoiceCurrency','USD'); await save();
 $('fabBtn').click(); set('fFileNo','S-LINK'); set('fCompany','Link Co'); set('fNationality','Spain'); set('fClient','Ana'); set('fGuestContact','222'); set('fPax','8');
 set('fArrival',iso(26)); set('fDeparture',iso(30)); set('fInvoiceTotal','7000'); set('fInvoiceCurrency','USD');
 ok('L: type the other file number and it is recognised', (set('fLinkedInput','SE-L1'), /^SE-L1 · Link Co · Egypt office$/.test($('linkHint').textContent) && $('linkHint').querySelector('svg')), $('linkHint').textContent);
 ok('L: the "edit both files at once" option appears', $('linkSyncRow').style.display==='flex' && $('fLinkSync').checked);
 ok('L: the picker lists available files', [...d.querySelectorAll('#linkFileList option')].some(o=>o.value==='SE-L1'));
 await save();
 const a=fileNo('SE-L1'), b=fileNo('S-LINK');
 ok('L: the link is saved on BOTH files', a.linkedFileId===b.id && b.linkedFileId===a.id && a.linkSync===true && b.linkSync===true);
 ok('L: both files get a history note', docs('history').some(h=>h.fileId===a.id && /Linked to S-LINK/.test(h.text)) && docs('history').some(h=>h.fileId===b.id && /Linked to SE-L1/.test(h.text)));
 ok('L: linked files carry a link icon in the list', !!rowFor('#filesList','SE-L1').children[11].querySelector('.pill.link svg') && !!rowFor('#filesList','S-LINK').children[11].querySelector('.pill.link svg'));
 await openFile('S-LINK');
 ok('L: detail shows the linked file', /Linked file:\s*SE-L1 · Link Co \(Egypt office\)/.test($('detailMeta').textContent.replace(/\s+/g,' ')), $('detailMeta').textContent.replace(/\s+/g,' ').slice(0,300));
 click($('linkedFileLink')); await sleep(60);
 ok('L: tapping it opens the other file', $('detailClient').textContent==='SE-L1 · Link Co', $('detailClient').textContent);
 closeAll();

 // edit once, both updated
 await edit('SE-L1'); set('fPax','15'); set('fClient','Ana & Luis'); set('fCompanyPhone','+34 600'); set('fGuestContact','333'); await save();
 const b2=fileNo('S-LINK');
 ok('L: shared details reach the other file (pax, guest, company phone)', b2.pax===15 && b2.guestName==='Ana & Luis' && b2.companyPhone==='+34 600', JSON.stringify([b2.pax,b2.guestName,b2.companyPhone]));
 ok('L: the lead guest contact is shared too', b2.guestContact==='333', b2.guestContact);
 ok('L: separate things stay separate (number, dates, destination, invoice)', b2.fileNo==='S-LINK' && b2.arrival===iso(26) && b2.departure===iso(30) && b2.invoiceTotal===7000 && b2.country==='dubai' && (b2.destMode||'dubai')==='dubai', JSON.stringify([b2.fileNo,b2.arrival,b2.invoiceTotal,b2.country,b2.destMode]));
 ok('L: ...and the first file kept its own too', fileNo('SE-L1').arrival===iso(20) && fileNo('SE-L1').invoiceTotal===5000);
 ok('L: you are told the other file was updated, and it logs why', /linked file was updated/.test(toast()) && docs('history').some(h=>h.fileId===b2.id && /Updated from linked file SE-L1 · Link Co/.test(h.text)), toast());

 // sync off
 await edit('SE-L1'); $('fLinkSync').checked=false; set('fPax','9'); await save();
 ok('L: with "edit both" off the other file is left alone', fileNo('S-LINK').pax===15 && fileNo('SE-L1').pax===9 && fileNo('S-LINK').linkSync===false);
 await openFile('S-LINK'); ok('L: detail says they are edited separately', /edited separately/.test($('detailMeta').textContent)); closeAll();
 await edit('SE-L1'); $('fLinkSync').checked=true; await save();
 ok('L: switching it back on brings the other file in line', fileNo('S-LINK').pax===9 && fileNo('S-LINK').linkSync===true);

 // already-linked files can't be taken
 $('fabBtn').click(); set('fLinkedInput','SE-L1');
 ok('L: a file that is already linked is not offered again', linkDraft()===null && /No available file/.test($('linkHint').textContent) && $('linkSyncRow').style.display==='none', $('linkHint').textContent);
 function linkDraft(){ return ($('linkHint').querySelector('svg') && $('linkHint').style.color.includes('green')) ? 'yes' : null; }
 closeAll();

 // a combined trip across a linked pair: one Contact guest task for the trip, each country's dates shown once
 await edit('SE-L1'); dest('combined'); chip('dubai'); chip('jordan');
 leg('egypt', iso(0), iso(2)); leg('dubai', iso(0), iso(4)); leg('jordan', iso(0), iso(6)); await save();
 const a3=fileNo('SE-L1'), b3=fileNo('S-LINK');
 ok('L: destinations and dates are NOT copied to the linked file', b3.destMode!=='combined' && b3.country==='dubai' && b3.arrival===iso(26) && b3.departure===iso(30), JSON.stringify([b3.destMode,b3.arrival,b3.departure]));
 await edit('S-LINK'); dest('combined'); if(!chipOn('dubai')) chip('dubai'); chip('jordan'); leg('dubai', iso(0), iso(4)); leg('jordan', iso(0), iso(6)); await save();
 ok('L: ...and editing the Dubai file\'s trip leaves the Egypt file\'s alone', fileNo('SE-L1').destinations.length===3 && fileNo('SE-L1').destinations[0].code==='egypt');
 ok('L: only ONE Contact guest task exists for Jordan across the pair', autoTasks(a3.id).concat(autoTasks(b3.id)).filter(t=>t.autoDest==='jordan').length===1);
 await edit('S-LINK'); await save();
 ok('L: ...due on that country\'s arrival day', autoTasks(a3.id).concat(autoTasks(b3.id)).find(t=>t.autoDest==='jordan').dueDate===iso(0));
 ok('L: saving the other file does not add a second one', autoTasks(a3.id).concat(autoTasks(b3.id)).filter(t=>t.autoDest==='jordan').length===1);
 d.querySelector('nav.tabs button[data-view="dashboard"]').click(); await sleep(30);
 const arrs=tblRows('#dashToday').map(cells).filter(c=>/Arrival/.test(c[3]) && (c[0]==='SE-L1'||c[0]==='S-LINK'));
 const count=(no,country)=>arrs.filter(c=>c[0]===no && c[3].includes('Arrival · '+country)).length;
 ok('L: Today shows Egypt\'s arrival on the Egypt file only', count('SE-L1','Egypt')===1 && count('S-LINK','Egypt')===0, JSON.stringify(arrs));
 ok('L: ...Dubai\'s on the Dubai file only', count('S-LINK','Dubai')===1 && count('SE-L1','Dubai')===0);
 ok('L: ...and Jordan\'s once, not twice', count('SE-L1','Jordan')+count('S-LINK','Jordan')===1);

 // taking a country off one file must not cost the linked file its reminder
 await edit('SE-L1'); if(chipOn('jordan')) chip('jordan'); await save();
 ok('L: taking Jordan off one file leaves it on the linked file', fileNo('S-LINK').destinations.some(x=>x.code==='jordan') && !fileNo('SE-L1').destinations.some(x=>x.code==='jordan'));
 ok('L: ...and the linked file still has its Contact guest task, on its own date', autoTasks(b3.id).filter(t=>t.autoDest==='jordan' && t.dueDate===iso(0)).length===1 && !autoTasks(a3.id).some(t=>t.autoDest==='jordan'), JSON.stringify(autoTasks(b3.id)));

 // unlink + delete
 await edit('S-LINK'); set('fLinkedInput',''); await save();
 ok('L: clearing the box unlinks both files', !fileNo('S-LINK').linkedFileId && !fileNo('SE-L1').linkedFileId);
 await edit('S-LINK'); set('fLinkedInput','SE-L1'); await save();
 ok('L: ...and they can be linked again', fileNo('S-LINK').linkedFileId===fileNo('SE-L1').id);
 await edit('S-LINK'); $('deleteFileBtn').click(); await sleep(60); click($('confirmYesBtn')); await sleep(300);
 ok('L: deleting one file frees the other', !fileNo('S-LINK') && !fileNo('SE-L1').linkedFileId);

 console.log(bad?`\n${bad} FAILED`:'\nALL DESTINATION/LINK CHECKS PASSED'); process.exit(bad?1:0); })();
