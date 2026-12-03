const fs = require('fs'); const { JSDOM } = require('jsdom');
const APP_HTML = process.env.APP_HTML || require('path').join(__dirname, '..', 'frontend', 'index.html');
const html = fs.readFileSync(APP_HTML,'utf8');
const iso=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
const st = { files:{}, tasks:{}, payments:{}, bookings:{}, history:{} };
const ls={}; const snap=c=>({docs:Object.entries(st[c]||{}).map(([id,d])=>({id,data:()=>d}))});
const db={collection(c){ st[c]=st[c]||{}; return {doc(id){return{set:async d=>{st[c][id]=JSON.parse(JSON.stringify(d));(ls[c]||[]).forEach(cb=>cb(snap(c)))},delete:async()=>{delete st[c][id];(ls[c]||[]).forEach(cb=>cb(snap(c)))}}},onSnapshot(cb){(ls[c]=ls[c]||[]).push(cb);cb(snap(c))}}}};
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://x.test/',beforeParse(w){w.claude={use:async n=>n==='db'?db:null}}});
const w=dom.window,d=w.document,$=i=>d.getElementById(i); const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let bad=0;
const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(c||x===undefined?'':'  -> '+x)); if(!c)bad++;};
process.on('unhandledRejection', e=>{console.log('CRASH:', e && e.stack || e); process.exit(1)});
w.onerror=(m)=>{console.log('PAGE ERROR',m);bad++};
const cells=row=>[...row.children].map(c=>c.textContent.replace(/\s+/g,' ').trim());
const put=async(c,id,o)=>{ await db.collection(c).doc(id).set(o); };
(async()=>{ await sleep(300);
 await put('files','A',{country:'egypt',fileNo:'SE1',company:'Julia Tours',pax:4,bookingType:'individual',arrival:iso(5),departure:iso(12),invoiceTotal:10000,invoiceCurrency:'USD',updatedAt:1});
 await put('files','B',{country:'egypt',fileNo:'SE2',company:'Cancelled Co',pax:2,bookingType:'individual',cancelled:true,arrival:iso(5),updatedAt:1});
 const T=(id,file,title,due,extra)=>put('tasks',id,Object.assign({fileId:file,title,dueDate:due,done:false,note:'',updatedAt:1},extra||{}));
 await T('t1','A','Call hotel',iso(-3)); await T('t2','A','Send vouchers',iso(0)); await T('t3','A','Book transfer',iso(5)); await T('t4','A','Confirm cruise',iso(10));
 await T('t5','A','Far future',iso(30)); await T('t6','A','Undated thing',''); await T('t7','A','Already done',iso(0),{done:true}); await T('t8','B','Cancelled file task',iso(0));
 await put('payments','p1',{fileId:'A',direction:'receive',percent:30,amount:0,currency:'USD',dueDate:iso(-2),status:'pending',updatedAt:1});
 await put('payments','p2',{fileId:'A',direction:'receive',percent:20,amount:0,currency:'USD',dueDate:iso(3),status:'pending',updatedAt:1});
 await put('payments','p3',{fileId:'A',direction:'receive',percent:10,amount:0,currency:'USD',dueDate:iso(1),status:'paid',updatedAt:1});
 await put('payments','p4',{fileId:'A',direction:'pay',party:'Hotel X',amount:500,currency:'USD',dueDate:iso(8),status:'pending',updatedAt:1});
 await put('bookings','b1',{fileId:'A',type:'hotel',name:'Ramses Hilton',date:iso(6),checkIn:iso(6),checkOut:iso(9),bookBy:iso(2),payBy:'',total:0,paid:0,currency:'',temporary:false,confirmed:false,note:'',updatedAt:1});
 await sleep(80);

 // ---- order on the screen: date, KPIs, To do, then the rest ----
 const order=['dashDate','todoCount','dashTodo','dashToday','dashGroups','dashCurrency'].map(id=>d.documentElement.innerHTML.indexOf('id="'+id+'"'));
 ok('order: date, then the four tiles, then To do, then the other sections', order.every((x,i)=>x>0 && (i===0 || x>order[i-1])) && d.querySelector('#view-dashboard > .kpis').previousElementSibling===$('dashDate'));
 const longDate=new Date(iso(0)+'T00:00:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 ok('today\'s date is at the top (with a calendar icon)', $('dashDate').textContent===longDate && !!$('dashDate').querySelector('svg'), $('dashDate').textContent);
 ok('the four tiles sit in one row and are small', /\.kpis\{ display:grid; grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/.test(html) && /\.kpi \.num\{ font-size:19px/.test(html) && d.querySelectorAll('.kpis .kpi').length===4);

 // ---- the To do list ----
 const nodes=[...d.querySelectorAll('#dashTodo .tbl-group, #dashTodo .tbl-row')];
 const seq=nodes.map(n=>n.classList.contains('tbl-group') ? '['+n.textContent.replace(/\s+/g,' ').trim()+']' : cells(n)[3]);
 const todayBand='Today · '+new Date(iso(0)+'T00:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
 const expected=['[Overdue]','Task: Call hotel','Receive 30% from Julia Tours · 3,000 USD','['+todayBand+']','Task: Send vouchers','[Next 7 days]','Book hotel: Ramses Hilton','Receive 20% from Julia Tours · 2,000 USD','Task: Book transfer','[Later]','Pay to Hotel X · 500 USD','Task: Confirm cruise','[No date]','Task: Undated thing'];
 ok('To do: overdue first, then today (with its date), next 7 days, later, and undated last', JSON.stringify(seq)===JSON.stringify(expected), JSON.stringify(seq));
 ok('To do: the Overdue and Today bands are coloured', d.querySelector('#dashTodo .tbl-group.red') && d.querySelector('#dashTodo .tbl-group.today'));
 ok('To do: money to receive from the company is in the list, with the amount', seq.some(x=>/Receive 30% from Julia Tours · 3,000 USD/.test(x)) && seq.some(x=>/Receive 20% from Julia Tours · 2,000 USD/.test(x)));
 ok('To do: finished tasks, paid money, cancelled files and things beyond two weeks stay out', !seq.some(x=>/Already done|Cancelled file task|Far future|Receive 10%/.test(x)));
 const first=cells(d.querySelector('#dashTodo .tbl-row'));
 ok('To do: each row is file number | company | date | task', first[0]==='SE1' && first[1]==='Julia Tours' && first[3]==='Task: Call hotel' && first[2]!=='', JSON.stringify(first));
 ok('To do: the heading counts them', $('todoCount').textContent==='(9)', $('todoCount').textContent);
 ok('KPI "Overdue" counts overdue money as well (task + payment)', $('kOverdue').textContent==='2', $('kOverdue').textContent);
 ok('KPI "Next 7 days" counts everything due in the week, money included', $('kUpcoming').textContent==='4', $('kUpcoming').textContent);
 ok('KPI "To receive" counts pending money from companies', $('kReceive').textContent==='2', $('kReceive').textContent);
 d.querySelector('#dashTodo .tbl-row').dispatchEvent(new w.Event('click',{bubbles:true})); await sleep(60);
 ok('tapping a row opens its file', $('overlayFileDetail').classList.contains('open') && $('detailClient').textContent==='SE1 · Julia Tours');
 $('overlayFileDetail').classList.remove('open');

 // ---- pending payments and unbooked hotels stay in To do until dealt with, whatever their date ----
 await put('payments','p5',{fileId:'A',direction:'receive',percent:40,amount:0,currency:'USD',dueDate:iso(40),status:'pending',updatedAt:1});
 await put('payments','p6',{fileId:'A',direction:'pay',party:'Guide Co',amount:200,currency:'USD',dueDate:'',status:'pending',updatedAt:1});
 await put('payments','p7',{fileId:'A',direction:'receive',percent:5,amount:0,currency:'USD',dueDate:iso(1),status:'guaranteed',updatedAt:1});
 const H=(id,name,extra)=>put('bookings',id,Object.assign({fileId:'A',type:'hotel',name,date:iso(6),checkIn:iso(6),checkOut:iso(9),bookBy:'',payBy:'',total:0,paid:0,currency:'',temporary:false,confirmed:false,note:'',updatedAt:1},extra||{}));
 await H('b2','Nile Palace'); await H('b3','Desert Camp',{temporary:true,bookBy:iso(30)}); await H('b4','Booked Inn',{confirmed:true}); await H('b5','Released Hold',{temporary:true,confirmed:true,bookBy:iso(3)});
 await H('b6','Dropped Hotel',{cancelled:true,bookBy:iso(2)}); await H('b7','Dropped Bubble',{temporary:true,cancelled:true,bookBy:iso(2)});
 await sleep(80);
 const seq2=[...d.querySelectorAll('#dashTodo .tbl-row')].map(r=>cells(r)[3]);
 ok('To do: a pending payment due beyond two weeks is listed', seq2.includes('Receive 40% from Julia Tours · 4,000 USD'), JSON.stringify(seq2));
 ok('To do: a pending payment with no date is listed', seq2.includes('Pay to Guide Co · 200 USD'), JSON.stringify(seq2));
 ok('To do: a guaranteed payment is not', !seq2.some(x=>/Receive 5%/.test(x)));
 ok('To do: a hotel still to book is listed, even with no deadline', seq2.includes('Book hotel: Nile Palace'), JSON.stringify(seq2));
 ok('To do: a bubble (temporary hold) is listed to cancel or book, even a month away', seq2.includes('Bubble — cancel or book: Desert Camp'), JSON.stringify(seq2));
 ok('To do: booked hotels, cancelled holds and cancelled reservations are not', !seq2.some(x=>/Booked Inn|Released Hold|Dropped Hotel|Dropped Bubble/.test(x)), JSON.stringify(seq2));

 // ---- Arrivals & departures today are separate from the to-do list ----
 await put('files','C',{country:'egypt',fileNo:'SE3',company:'Today Co',pax:6,bookingType:'individual',arrival:iso(0),departure:iso(4),updatedAt:1});
 await T('t9','C','Welcome call',iso(0)); await sleep(60);
 const today=[...d.querySelectorAll('#dashToday .tbl-row')].map(cells);
 ok('Arrivals & departures today lists only arrivals/departures', today.length===1 && today[0][0]==='SE3' && /🛬 Arrival · 6 pax/.test(today[0][3]), JSON.stringify(today));
 ok('...while the task due today for that file is in the To do list under Today', [...d.querySelectorAll('#dashTodo .tbl-row')].some(r=>cells(r)[0]==='SE3' && cells(r)[3]==='Task: Welcome call'));
 ok('the section is titled for what it now shows', /Arrivals & departures today/.test(d.querySelector('#view-dashboard').textContent));

 // ---- a long list is capped, with a way to the rest ----
 for(let i=0;i<30;i++) await T('x'+i,'A','Bulk task '+i,iso(1+(i%6)));
 await sleep(120);
 const rows=d.querySelectorAll('#dashTodo .tbl-row').length, more=$('todoMore');
 // 25 rows, plus the 8 payments/hotels that are never cut (p1, p2, p4, p5, p6, b1, b2, b3)
 ok('a long list shows 25 rows (plus every pending payment and hotel) and offers the rest', rows===25+8 && more && /^\+\d+ more — see Follow-ups$/.test(more.textContent.trim()), rows+' / '+(more&&more.textContent));
 more.dispatchEvent(new w.Event('click',{bubbles:true,cancelable:true})); await sleep(30);
 ok('...the link takes you to Follow-ups', $('view-followups').classList.contains('active'));
 ok('...where everything is listed, the money too', d.querySelectorAll('#fuOpen .tbl-row').length>=39 && [...d.querySelectorAll('#fuOpen .tbl-row')].some(r=>/Receive 30% from Julia Tours/.test(r.textContent)));

 console.log(bad?`\n${bad} FAILED`:'\nOVERVIEW OK'); process.exit(bad?1:0); })();
