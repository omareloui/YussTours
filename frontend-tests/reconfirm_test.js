// Every file gets an automatic "Reconfirmation sent" task 21 days before arrival; on linked files that task's
// tick and the payments from the company are mirrored onto the other file.
const fs = require('fs'); const { JSDOM } = require('jsdom');
const APP_HTML = process.env.APP_HTML || require('path').join(__dirname, '..', 'frontend', 'index.html');
const html = fs.readFileSync(APP_HTML,'utf8');
const iso=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
// Already in the store when the app loads: files from before this feature existed.
const st = {
  files: {
    old1:{country:'egypt',fileNo:'SE-OLD1',company:'Old Co',pax:2,bookingType:'individual',arrival:iso(60),departure:iso(65),updatedAt:1},
    past:{country:'egypt',fileNo:'SE-PAST',company:'Past Co',pax:2,bookingType:'individual',arrival:iso(-5),departure:iso(-1),updatedAt:1},
    canc:{country:'egypt',fileNo:'SE-CANC',company:'Gone Co',pax:2,bookingType:'individual',arrival:iso(40),departure:iso(45),cancelled:true,updatedAt:1},
    gone:{country:'egypt',fileNo:'SE-DEL',company:'Deleted Co',pax:2,bookingType:'individual',arrival:iso(50),departure:iso(55),reconfirmAdded:true,updatedAt:1}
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
const cells=row=>[...row.children].map(c=>c.textContent.replace(/\s+/g,' ').trim());
const tblRows=sel=>[...d.querySelectorAll(sel+' .tbl-row')];
const rowFor=(sel,txt)=>tblRows(sel).find(r=>cells(r).some(c=>c.includes(txt)));
const docs=c=>Object.entries(st[c]||{}).map(([id,x])=>Object.assign({id},x));
const fileNo=no=>docs('files').find(f=>f.fileNo===no);
const recon=id=>docs('tasks').filter(t=>t.fileId===id && t.autoReconfirm);
const pays=id=>docs('payments').filter(p=>p.fileId===id);
const sheetSet=(tbl,row,f,v)=>{ const el=d.querySelector('#'+tbl+' [data-r="'+row+'"][data-f="'+f+'"]'); el.value=v; el.dispatchEvent(new w.Event('input',{bubbles:true})); el.dispatchEvent(new w.Event('change',{bubbles:true})); };
const save=async()=>{ $('saveFileBtn').click(); await sleep(300); };
const openFile=async no=>{ d.querySelectorAll('.overlay.open').forEach(o=>o.classList.remove('open')); d.querySelector('nav.tabs button[data-view="files"]').click(); click(rowFor('#filesList',no)); await sleep(80); };
const edit=async no=>{ await openFile(no); $('editFileBtn').click(); await sleep(30); };
const tick=async(no, on)=>{ await openFile(no); const box=rowFor('#detailTasks','Reconfirmation sent').querySelector('input[type=checkbox]'); box.checked=on; box.dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(200); };

(async()=>{ await sleep(400);
 // ---- files that were already there ----
 ok('backfill: an upcoming file gets "Reconfirmation sent" 21 days before arrival', recon('old1').length===1 && recon('old1')[0].title==='Reconfirmation sent' && recon('old1')[0].dueDate===iso(39) && !recon('old1')[0].done, JSON.stringify(recon('old1')));
 ok('backfill: ...and the file remembers it got one', st.files.old1.reconfirmAdded===true);
 ok('backfill: files that already arrived, cancelled files, and files whose task was deleted get none', !recon('past').length && !recon('canc').length && !recon('gone').length);

 // ---- a new file ----
 $('fabBtn').click(); set('fFileNo','SE-NEW'); set('fCompany','New Co'); set('fArrival',iso(30)); set('fDeparture',iso(36)); set('fPax','2'); await save();
 const nf = fileNo('SE-NEW');
 ok('new file: gets the task, due 21 days before arrival', recon(nf.id).length===1 && recon(nf.id)[0].dueDate===iso(9), JSON.stringify(recon(nf.id)));
 await edit('SE-NEW'); set('fArrival',iso(35)); set('fDeparture',iso(40)); await save();
 ok('new file: moving the arrival moves the task (no duplicate)', recon(nf.id).length===1 && recon(nf.id)[0].dueDate===iso(14), JSON.stringify(recon(nf.id)));
 ok('new file: it is listed in the file', /Reconfirmation sent/.test((await openFile('SE-NEW'), $('detailTasks').textContent)));
 const rcCell=no=>rowFor('#filesList',no).children[8];
 ok('files list: the Reconfirm column shows the due date in yellow until it is sent', !!rcCell('SE-NEW').querySelector('.rc-due') && /\d+ [A-Z][a-z]{2}/.test(rcCell('SE-NEW').textContent), rcCell('SE-NEW').innerHTML);

 // ---- linked files ----
 $('fabBtn').click(); set('fFileNo','S-LINK1'); set('fCompany','New Co'); set('fArrival',iso(33)); set('fDeparture',iso(37)); set('fPax','2');
 d.querySelector('#overlayFileForm .seg-country[data-val="dubai"]') && click(d.querySelector('#overlayFileForm .seg-country[data-val="dubai"]'));
 set('fLinkedInput','SE-NEW'); await save();
 const lf = fileNo('S-LINK1');
 ok('link: the two files are linked', lf.linkedFileId===nf.id && fileNo('SE-NEW').linkedFileId===lf.id);
 ok('link: each file has its own task, due 21 days before its own arrival', recon(lf.id).length===1 && recon(lf.id)[0].dueDate===iso(12) && recon(nf.id).length===1, JSON.stringify(recon(lf.id)));

 await tick('SE-NEW', true);
 ok('link: ticking it on one file ticks it on the other', recon(nf.id)[0].done===true && recon(lf.id)[0].done===true, JSON.stringify([recon(nf.id)[0], recon(lf.id)[0]]));
 ok('files list: once ticked the Reconfirm column says "Sent"', rcCell('SE-NEW').textContent.trim()==='✓ Sent' && rcCell('S-LINK1').textContent.trim()==='✓ Sent', rcCell('SE-NEW').textContent);
 ok('link: ...and the other file\'s history says so', docs('history').some(h=>h.fileId===lf.id && /Task done: Reconfirmation sent \(from linked file SE-NEW/.test(h.text)));
 await tick('S-LINK1', false);
 ok('link: unticking it on the other one unticks both', recon(nf.id)[0].done===false && recon(lf.id)[0].done===false);

 // payments from the company
 await openFile('SE-NEW'); $('addPaymentBtn').click(); sheetSet('payTable',0,'dueDate',iso(7)); sheetSet('payTable',0,'amount','500'); sheetSet('payTable',0,'currency','USD'); $('savePaysBtn').click(); await sleep(250);
 ok('payment: adding one on a linked file adds it to both', pays(nf.id).length===1 && pays(lf.id).length===1 && pays(lf.id)[0].amount===500 && pays(lf.id)[0].dueDate===iso(7) && pays(lf.id)[0].syncKey===pays(nf.id)[0].syncKey && !!pays(nf.id)[0].syncKey, JSON.stringify(docs('payments')));
 await openFile('S-LINK1'); click(tblRows('#detailPayments')[0]); await sleep(40);
 set('pyStatus','paid'); set('pyAmount','600'); $('savePaymentBtn').click(); await sleep(250);
 ok('payment: editing it on the other file updates both', pays(nf.id).length===1 && pays(lf.id).length===1 && pays(nf.id)[0].status==='paid' && pays(nf.id)[0].amount===600, JSON.stringify(docs('payments')));
 await openFile('SE-NEW'); click(tblRows('#detailPayments')[0]); await sleep(40);
 $('deletePaymentBtn').click(); await sleep(250);
 ok('payment: deleting it on one file deletes both', !pays(nf.id).length && !pays(lf.id).length, JSON.stringify(docs('payments')));

 // unlinked files are left alone
 await openFile('SE-OLD1'); $('addPaymentBtn').click(); sheetSet('payTable',0,'amount','100'); $('savePaysBtn').click(); await sleep(200);
 ok('payment: on a file with no link it is added only there', pays('old1').length===1 && docs('payments').length===1 && !pays('old1')[0].syncKey);

 console.log(bad?`\n${bad} FAILED`:'\nRECONFIRM OK'); process.exit(bad?1:0); })();
