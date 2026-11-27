// Several hotels/cruises and several payments are entered at once, in spreadsheet-style tables.
// Every hotel has a city; on Egypt files each line must be marked Hotel or Cruise.
const fs = require('fs'); const { JSDOM } = require('jsdom');
const APP_HTML = process.env.APP_HTML || require('path').join(__dirname, '..', 'frontend', 'index.html');
const html = fs.readFileSync(APP_HTML,'utf8');
const iso=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
const st = {
  files: {
    eg:{country:'egypt',destMode:'egypt',destinations:[{code:'egypt',arrival:'',departure:''}],fileNo:'SE-EG',company:'Nile Co',pax:2,bookingType:'individual',arrival:iso(30),departure:iso(40),invoiceTotal:10000,invoiceCurrency:'USD',reconfirmAdded:true,updatedAt:1},
    db:{country:'dubai',destMode:'dubai',destinations:[{code:'dubai',arrival:'',departure:''}],fileNo:'S-DB',company:'Gulf Co',pax:2,bookingType:'individual',arrival:iso(30),departure:iso(34),reconfirmAdded:true,updatedAt:1}
  },
  tasks:{}, bookings:{}, payments:{}, history:{}
};
const ls={}; const note=c=>(ls[c]||[]).forEach(cb=>cb({docs:Object.entries(st[c]||{}).map(([id,d])=>({id,data:()=>d}))}));
const db={collection(c){ st[c]=st[c]||{}; return {doc(id){return{set:async d=>{st[c][id]=JSON.parse(JSON.stringify(d));note(c)},delete:async()=>{delete st[c][id];note(c)}}},onSnapshot(cb){(ls[c]=ls[c]||[]).push(cb);note(c)}}}};
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://x.test/',beforeParse(w){w.claude={use:async n=>n==='db'?db:null}}});
const w=dom.window,d=w.document,$=i=>d.getElementById(i); const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let bad=0;
const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(c||x===undefined?'':'  -> '+x)); if(!c)bad++;};
process.on('unhandledRejection', e=>{console.log('CRASH:', e && e.stack || e); process.exit(1)});
w.onerror=(m)=>{console.log('PAGE ERROR',m);bad++};
const set=(i,v)=>{$(i).value=v;$(i).dispatchEvent(new w.Event('input',{bubbles:true}));$(i).dispatchEvent(new w.Event('change',{bubbles:true}))};
const click=el=>el.dispatchEvent(new w.Event('click',{bubbles:true}));
const toast=()=>{const t=$('appToast'); return t?t.textContent:''};
const cells=row=>[...row.children].map(c=>c.textContent.replace(/\s+/g,' ').trim());
const tblRows=sel=>[...d.querySelectorAll(sel+' .tbl-row')];
const rowFor=(sel,txt)=>tblRows(sel).find(r=>cells(r).some(c=>c.includes(txt)));
const docs=c=>Object.entries(st[c]||{}).map(([id,x])=>Object.assign({id},x));
const cellEl=(tbl,row,f)=>d.querySelector('#'+tbl+' [data-r="'+row+'"][data-f="'+f+'"]');
const sheetSet=(tbl,row,f,v)=>{ const el=cellEl(tbl,row,f); if(el.type==='checkbox') el.checked=v; else el.value=v; el.dispatchEvent(new w.Event('input',{bubbles:true})); el.dispatchEvent(new w.Event('change',{bubbles:true})); };
const paste=(tbl,row,f,text)=>{ const el=cellEl(tbl,row,f); const ev=new w.Event('paste',{bubbles:true,cancelable:true}); ev.clipboardData={getData:()=>text}; el.dispatchEvent(ev); };
const msgOf=(tbl,row)=>{ const r=d.querySelectorAll('#'+tbl+' .tbl-row')[row]; return r ? r.querySelector('.c.msg').textContent : ''; };
const openFile=async no=>{ d.querySelectorAll('.overlay.open').forEach(o=>o.classList.remove('open')); d.querySelector('nav.tabs button[data-view="files"]').click(); click(rowFor('#filesList',no)); await sleep(80); };

(async()=>{ await sleep(400);
 // ================= hotels / cruises on an Egypt file =================
 await openFile('SE-EG');
 $('addStaysBtn').click(); await sleep(30);
 ok('stays: the sheet opens with a few empty lines', $('overlayStaySheet').classList.contains('open') && d.querySelectorAll('#stayTable .tbl-row').length===4);
 ok('stays: on an Egypt file each line offers Hotel or Cruise, nothing picked yet', [...cellEl('stayTable',0,'type').options].map(o=>o.value).join()===',hotel,cruise' && cellEl('stayTable',0,'type').value==='');
 sheetSet('stayTable',0,'name','Ramses Hilton'); sheetSet('stayTable',0,'checkIn',iso(30)); sheetSet('stayTable',0,'checkOut',iso(33));
 ok('stays: check-out calendar starts at the check-in', cellEl('stayTable',0,'checkOut').min===iso(30));
 $('saveStaysBtn').click(); await sleep(150);
 ok('stays: not choosing hotel/cruise is refused', /Choose hotel or cruise/.test(msgOf('stayTable',0)) && !docs('bookings').length, msgOf('stayTable',0));
 sheetSet('stayTable',0,'type','hotel'); $('saveStaysBtn').click(); await sleep(150);
 ok('stays: a hotel without a city is refused', /City missing/.test(msgOf('stayTable',0)) && !docs('bookings').length, msgOf('stayTable',0));
 sheetSet('stayTable',0,'city','Cairo'); sheetSet('stayTable',0,'total','900'); sheetSet('stayTable',0,'currency','USD');
 sheetSet('stayTable',1,'type','cruise'); sheetSet('stayTable',1,'name','M/S Sara'); sheetSet('stayTable',1,'checkIn',iso(33)); sheetSet('stayTable',1,'checkOut',iso(37)); sheetSet('stayTable',1,'confirmed',true);
 // two more lines pasted from Excel, starting at the Type column
 paste('stayTable',2,'type','Hotel\tWinter Palace\tLuxor\t'+iso(37)+'\t'+iso(39)+'\nhotel\tOld Cataract\tAswan\t'+iso(39).slice(8,10)+'/'+iso(39).slice(5,7)+'/'+iso(39).slice(0,4)+'\t'+iso(40));
 await sleep(30);
 ok('stays: pasted rows fill the table (dates in any format)', cellEl('stayTable',3,'name').value==='Old Cataract' && cellEl('stayTable',3,'checkIn').value===iso(39) && cellEl('stayTable',2,'city').value==='Luxor' && cellEl('stayTable',2,'type').value==='hotel', cellEl('stayTable',3,'checkIn').value);
 $('saveStaysBtn').click(); await sleep(250);
 const bk = docs('bookings').filter(b=>b.fileId==='eg');
 ok('stays: all lines are saved at once', bk.length===4 && !$('overlayStaySheet').classList.contains('open'), JSON.stringify(bk.map(b=>b.name)));
 const rh = bk.find(b=>b.name==='Ramses Hilton'), sara = bk.find(b=>b.name==='M/S Sara');
 ok('stays: a saved hotel keeps type, city, dates and money', rh.type==='hotel' && rh.city==='Cairo' && rh.checkIn===iso(30) && rh.checkOut===iso(33) && rh.date===iso(30) && rh.total===900 && rh.currency==='USD', JSON.stringify(rh));
 ok('stays: a cruise needs no city and keeps "booked"', sara.type==='cruise' && sara.city==='' && sara.confirmed===true, JSON.stringify(sara));
 ok('stays: the file shows the hotel with its city', /Ramses Hilton.*Cairo/.test(cells(rowFor('#detailBookings','Ramses Hilton'))[0]), cells(rowFor('#detailBookings','Ramses Hilton'))[0]);

 // the single form (editing) asks for the city too
 click(rowFor('#detailBookings','Ramses Hilton')); await sleep(40);
 ok('form: editing a hotel shows its city', $('bkCity').value==='Cairo' && $('bkCityBlock').style.display==='block');
 set('bkCity',''); $('saveBookingBtn').click(); await sleep(80);
 ok('form: a hotel without a city is refused', /city/i.test(toast()) && $('overlayBookingForm').classList.contains('open'), toast());
 $('overlayBookingForm').classList.remove('open');
 $('addBookingBtn').click(); await sleep(20);
 ok('form: "+ Add service" opens on Service, and Cruise is offered on an Egypt file', d.querySelector('#overlayBookingForm .seg-btype.active').dataset.val==='service' && d.querySelector('#overlayBookingForm .seg-btype[data-val="cruise"]').style.display!=='none');
 $('overlayBookingForm').classList.remove('open');

 // ================= a Dubai file: hotels only =================
 await openFile('S-DB');
 $('addStaysBtn').click(); await sleep(30);
 ok('stays: on a Dubai file the only type is Hotel', [...cellEl('stayTable',0,'type').options].map(o=>o.value).join()==='hotel');
 sheetSet('stayTable',0,'name','Atlantis'); sheetSet('stayTable',0,'city','Dubai'); sheetSet('stayTable',0,'checkIn',iso(30)); sheetSet('stayTable',0,'checkOut',iso(34));
 $('saveStaysBtn').click(); await sleep(200);
 ok('stays: saved as a hotel', docs('bookings').some(b=>b.fileId==='db' && b.name==='Atlantis' && b.type==='hotel' && b.city==='Dubai'));
 $('addBookingBtn').click(); await sleep(20);
 ok('form: no Cruise button on a Dubai file', d.querySelector('#overlayBookingForm .seg-btype[data-val="cruise"]').style.display==='none');
 $('overlayBookingForm').classList.remove('open');

 // ================= several payments =================
 await openFile('SE-EG');
 $('addPaymentBtn').click(); await sleep(30);
 ok('payments: the sheet opens', $('overlayPaySheet').classList.contains('open') && d.querySelectorAll('#payTable .tbl-row').length===3);
 sheetSet('payTable',0,'dueDate',iso(5)); sheetSet('payTable',0,'percent','30');
 ok('payments: a % works out the amount from the invoice total', cellEl('payTable',0,'amount').value==='3000');
 sheetSet('payTable',1,'dueDate',iso(20)); sheetSet('payTable',1,'amount','7000');
 ok('payments: an amount works out the %', cellEl('payTable',1,'percent').value==='70');
 ok('payments: the running total is shown', /100% of the file/.test($('paySheetSummary').textContent), $('paySheetSummary').textContent);
 paste('payTable',2,'dueDate','not a date\t10');                  // pasted text that is no date
 $('savePaysBtn').click(); await sleep(250);
 ok('payments: good lines are saved, a bad one stays with its problem', docs('payments').filter(p=>p.fileId==='eg').length===2 && /not a date/.test(msgOf('payTable',0)), msgOf('payTable',0));
 const ps = docs('payments').filter(p=>p.fileId==='eg').sort((a,b)=>a.dueDate.localeCompare(b.dueDate));
 ok('payments: each keeps date, %, amount, currency and status', ps[0].dueDate===iso(5) && ps[0].percent===30 && ps[0].amount===3000 && ps[0].currency==='USD' && ps[0].status==='pending' && ps[0].direction==='receive' && ps[1].percent===70, JSON.stringify(ps));
 $('overlayPaySheet').classList.remove('open');

 // linked files: payments entered in the sheet show up on both
 const fe = Object.assign({}, st.files.eg, {linkedFileId:'db', linkSync:false}); await db.collection('files').doc('eg').set(fe);
 const fd = Object.assign({}, st.files.db, {linkedFileId:'eg', linkSync:false}); await db.collection('files').doc('db').set(fd);
 await openFile('SE-EG');
 $('addPaymentBtn').click(); await sleep(30);
 sheetSet('payTable',0,'dueDate',iso(8)); sheetSet('payTable',0,'amount','1000');
 sheetSet('payTable',1,'dueDate',iso(9)); sheetSet('payTable',1,'amount','500');
 $('savePaysBtn').click(); await sleep(300);
 ok('payments: on linked files every line is added to both', docs('payments').filter(p=>p.fileId==='db').length===2 && docs('payments').filter(p=>p.fileId==='db').every(p=>docs('payments').some(q=>q.fileId==='eg' && q.syncKey===p.syncKey)), JSON.stringify(docs('payments')));

 console.log(bad?`\n${bad} FAILED`:'\nSHEETS OK'); process.exit(bad?1:0); })();
