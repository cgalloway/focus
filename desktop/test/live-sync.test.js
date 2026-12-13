const {test} = require('node:test');
const assert = require('node:assert/strict');
const session = require('../../focus-live');

function fixture(t) {
  const db = {row:null, offline:false};
  function open(store = new Map(), account = 'todoist') {
    const view = {state:{account,ids:['a']}, conflicts:0};
    const client = {
      channel:() => ({ on() { return this; }, subscribe() {} }),
      removeChannel(){},
      from() {
        return {
          eq(name,value) { if (name === 'revision') this.expected=value; return this; },
          select() { return this; },
          update(value) { this.value=value; return this; },
          insert(value) { this.value=value; return this; },
          async maybeSingle() {
            if (db.offline) throw Error('offline');
            if (!this.value) return {data:db.row};
            if (db.row?.revision !== this.expected) return {data:null};
            db.row = structuredClone(this.value);
            return {data:db.row};
          }
        };
      }
    };
    view.live = session({client,user:'one',busy:()=>false,read:()=>view.state,
      status:message=>view.status=message, conflict:()=>view.conflicts++,
      apply:async state=>{view.state=structuredClone(state);return true;},
      storage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
    t.after(()=>view.live.close());
    return view;
  }
  return {db,open};
}
test('pending changes survive a reload and an offline retry', async t=>{
  const {db,open}=fixture(t), store=new Map(), a=open(store);
  await a.live.refresh();
  db.offline=true;
  a.state.ids.push('b');
  a.live.changed();
  await a.live.refresh();
  assert.equal(store.size,1);
  a.live.close();
  db.offline=false;
  const b=open(store);
  await b.live.refresh();
  assert.deepEqual(b.state.ids,['a','b']);
  assert.equal(store.size,0);
});
test('an old edit cannot overwrite a newer queue or another account', async t=>{
  const {db,open}=fixture(t), a=open(), b=open();
  await Promise.all([a.live.refresh(),b.live.refresh()]);
  a.state.ids.push('new');
  a.live.changed();
  await a.live.refresh();
  b.state.ids.push('stale');
  b.live.changed();
  await b.live.refresh();
  assert.deepEqual(b.state.ids,['a','new']);
  assert.equal(b.conflicts,1);
  const c=open(new Map(),'other');
  await c.live.refresh();
  assert.equal(c.status,'Check your Todoist account');
  assert.deepEqual(db.row.state.ids,['a','new']);
});
test('only one device can claim the same completion',async t=>{
  const {open}=fixture(t), a=open(), b=open();
  await Promise.all([a.live.refresh(),b.live.refresh()]);
  const claims=await Promise.all([a.live.claim('a'),b.live.claim('a')]);
  assert.equal(claims.filter(Boolean).length,1);
});
