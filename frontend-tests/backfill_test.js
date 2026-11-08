// Tasks created before Contact guest had a date get one when the data first loads; done / hand-dated ones are left alone.
const fs = require('fs'); const { JSDOM } = require('jsdom');
const APP_HTML = process.env.APP_HTML || require('path').join(__dirname, '..', 'frontend', 'index.html');
const html = fs.readFileSync(APP_HTML,'utf8');
const iso=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
const st = {
  files: {
    f1:{country:'egypt',fileNo:'SE1',company:'A',pax:2,bookingType:'individual',destMode:'combined',arrival:iso(10),departure:iso(20),
        destinations:[{code:'egypt',arrival:iso(10),departure:iso(14)},{code:'jordan',arrival:iso(14),departure:iso(20)}],updatedAt:1},
    f2:{country:'egypt',fileNo:'SE2',company:'B',pax:2,bookingType:'individual',destMode:'combined',arrival:iso(30),departure:iso(35),
        destinations:[{code:'jordan',arrival:'',departure:''}],updatedAt:1}
  },
  tasks: {
    t1:{fileId:'f1',title:'Contact guest',note:'Jordan',done:false,dueDate:'',autoDest:'jordan',updatedAt:1},                       // made before dates existed
    t2:{fileId:'f2',title:'Contact guest',note:'Jordan',done:true,dueDate:'',autoDest:'jordan',updatedAt:1},                        // finished
    t3:{fileId:'f1',title:'Contact guest',note:'Turkey',done:false,dueDate:iso(5),autoDue:'',autoDest:'turkey',updatedAt:1},         // date set by hand
    t4:{fileId:'f1',title:'Ordinary task',done:false,dueDate:'',updatedAt:1}
  },
  bookings:{}, payments:{}, history:{}
};
const ls={}; const db={collection(c){ st[c]=st[c]||{}; return {doc(id){return{set:async d=>{st[c][id]=JSON.parse(JSON.stringify(d));(ls[c]||[]).forEach(cb=>cb(snap(c)))},delete:async()=>{delete st[c][id]}}},onSnapshot(cb){(ls[c]=ls[c]||[]).push(cb);cb(snap(c))}}}};
const snap=c=>({docs:Object.entries(st[c]||{}).map(([id,d])=>({id,data:()=>d}))});
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://x.test/',beforeParse(w){w.claude={use:async n=>n==='db'?db:null}}});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let bad=0;
const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(c||x===undefined?'':'  -> '+x)); if(!c)bad++;};
(async()=>{ await sleep(500);
  ok('backfill: an older undated Contact guest task gets the arrival day of its country', st.tasks.t1.dueDate===iso(14) && st.tasks.t1.autoDue===iso(14), JSON.stringify(st.tasks.t1));
  ok('backfill: a finished one is left alone', st.tasks.t2.dueDate==='' && st.tasks.t2.done===true);
  ok('backfill: a date set by hand is left alone', st.tasks.t3.dueDate===iso(5));
  ok('backfill: ordinary tasks are never touched', st.tasks.t4.dueDate==='');
  console.log(bad?`\n${bad} FAILED`:'\nBACKFILL OK'); process.exit(bad?1:0); })();
