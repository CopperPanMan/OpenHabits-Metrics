const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {createFixture} = require('./helpers/apps_script_fixture');
const logger = fs.readFileSync(path.join(__dirname,'..','OpenHabits Logger.js'),'utf8');
function client(extra={}) {
  const api=vm.createContext({Date,JSON,...extra});
  vm.runInContext(logger.slice(0,logger.indexOf("if (typeof Script !==")),api);
  return api;
}
function history() {
  return createFixture({days:180, now:'2026-12-30T12:00:00Z', timezone:'America/New_York',
    config:{lateExtensionHours:5}, metrics:[
      {metricID:'work',displayName:'Work',dataType:'duration',recordType:'add',points:{pointsID:'pts',value:1}},
      {metricID:'score',dataType:'number',recordType:'overwrite'},
      {metricID:'water',dataType:'number',recordType:'add'},
      {metricID:'done',dataType:'number',inputMode:'completion'},
      {metricID:'notes',dataType:'text'},
      {metricID:'time',dataType:'timestamp'}
    ],history:(id,d)=>{
      if (d===0) return 9999;
      if (d===2) return '';
      return {work:d===1?'25:13:01':0.5,pts:3,score:d===1?0:8,water:2,done:1,notes:'do not return',time:'private',daily:d>7?8:10}[id]??'';
    }});
}

test('progress uses authenticated, bounded read-only history and isolates missing, zero and private values',()=>{
  const f=history(), c=client();
  assert.equal(f.post(null,'progress_snapshot',{secret:'invalid'}).ok,false);
  assert.equal(f.counts.reads.length,0);
  const raw=f.post(null,'progress_snapshot');
  const result=c.progressData(raw);
  assert.equal(result.days.length,60);
  assert.equal(result.days.at(-1),'2026-12-29');
  assert.equal(result.days[0],'2026-10-31');
  assert.doesNotMatch(JSON.stringify(raw),/9999|do not return|private|test-secret|unrelated|cumulative/);
  assert.ok(f.counts.reads.every(r=>r.nc<=61));
  assert.equal(f.counts.writes.length,0);
  const [work,score,water,done,note,time]=result.metrics;
  assert.deepEqual(work.values.slice(-3),[43200,null,90781]);
  assert.deepEqual(score.values.slice(-3),[8,null,0]);
  assert.equal(c.progressStats(work,7).points,18);
  assert.equal(c.progressStats(score,7).value,40/6);
  assert.equal(c.progressStats(water,14).value,26);
  for(const row of [done,note,time]) {
    assert.equal(row.kind,'days');
    assert.equal(c.progressStats(row,7).value,6);
    assert.equal(c.progressStats(row,30).previous,30);
  }
  assert.equal(c.progressStats({values:result.totals,kind:'sum'},7).delta,4);
  assert.throws(()=>c.progressData({...raw,days:raw.days.slice(1)}));
  assert.throws(()=>c.progressData({...raw,totals:raw.totals.map(()=>false)}));
  f.setNow('2026-12-30T06:00:00Z');
  assert.equal(f.post(null,'progress_snapshot').days.at(-1),'2026-12-28');
});

test('short history stays aligned by date. A missing column is not a missing day at the end',()=>{
  const f=history();
  for(const row of f.grid) {row.splice(2,175);row.splice(-3,1);}
  const data=f.post(null,'progress_snapshot');
  assert.deepEqual(data.totals.slice(-6),[null,10,10,10,null,10]);
  assert.equal(client().progressStats({values:data.totals,kind:'sum'},7).delta,null);
  f.grid[0][3]=f.grid[0][2];
  assert.equal(f.post(null,'progress_snapshot').ok,false);
  assert.equal(f.counts.writes.length,0);
});

test('the dashboard caches a valid projection locally, scopes it by deployment and ignores late replies',async()=>{
  const settings={webAppId:'example',openHabitsSecret:'local-secret'};
  const raw=history().post(null,'progress_snapshot');
  const pages=[],updates=[],posts=[],storage=new Map();
  let reply=async()=>raw;
  const c=client({Request:class{async loadJSON(){posts.push(JSON.parse(this.body));return reply();}},
    FileManager:{local:()=>({libraryDirectory:()=>'local',joinPath:(a,b)=>a+'/'+b,
      fileExists:k=>storage.has(k),readString:k=>storage.get(k),writeString:(k,v)=>storage.set(k,v)})}});
  async function visit(id) {
    let done;
    const result=c.openProgress({...settings,webAppId:id},code=>new Promise(resolve=>{pages.push(code);done=resolve;}),
      async code=>updates.push(code));
    await new Promise(resolve=>setImmediate(resolve));
    done('menu');
    assert.equal(await result,true);
  }
  await visit('example');
  assert.equal(storage.size,1);
  assert.match(updates[0],/2026-12-29/);
  reply=async()=>{throw Error('offline');};
  await visit('example');
  assert.match(pages[1],/2026-12-29/);
  assert.match(updates[1],/,null\)/);
  let unblock;
  reply=()=>new Promise(resolve=>{unblock=resolve;});
  await visit('other');
  assert.doesNotMatch(pages[2],/2026-12-29/);
  unblock(raw);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(updates.length,2);
  assert.equal(posts.length,3);
  assert.ok(posts.every(post=>post.key==='progress_snapshot'));
  assert.doesNotMatch([...pages,...updates,...storage.values()].join(''),/local-secret|do not return/);
});

test('comparison separates number of logged days from amount per logged day, including zero',()=>{
  const m=client().progressStats({kind:'duration',values:[null,3600,0,1800,null,1800]},3);
  assert.equal(m.previousCount,2);
  assert.equal(m.count,2);
  assert.equal(m.previousAverage,1800);
  assert.equal(m.average,1800);
  const empty=client().progressStats({kind:'sum',values:[null,null,0,1]},2);
  assert.equal(empty.previousAverage,null);
  assert.equal(empty.average,0.5);
});

test('home chart only uses seven completed days from a local cache on this deployment',()=>{
  const snapshot=history().post(null,'progress_snapshot');
  const cache={deployment:'mine',snapshot};
  const c=client({FileManager:{local:()=>({libraryDirectory:()=>'',joinPath:()=>'',fileExists:()=>true,
    readString:()=>JSON.stringify(cache)})}});
  const settings={webAppId:'mine'};
  assert.deepEqual(c.menuWeek(settings,'2026-12-30'),snapshot.totals.slice(-7));
  assert.equal(c.menuWeek(settings,'2026-12-31'),null);
  assert.equal(c.menuWeek({webAppId:'other'},'2026-12-30'),null);
  snapshot.totals.fill(null);
  assert.equal(c.menuWeek(settings,'2026-12-30'),null);
});
