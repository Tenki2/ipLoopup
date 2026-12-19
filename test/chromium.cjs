// No browser, network or live API key needed. The build uses Python 3.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'iploopup-chromium-'));
const dir = path.join(temp, 'package');
execFileSync('python3', [path.join(__dirname, '../build_chromium.py'), dir]);
const read = name => fs.readFileSync(path.join(dir,name),'utf8');
const manifest = JSON.parse(read('manifest.json'));
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('Chromium manifest references present assets, Firefox ID omitted, minimal permissions', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.minimum_chrome_version, '127');
  assert.deepEqual(manifest.permissions, ['storage','clipboardWrite','offscreen']);
  assert.deepEqual(manifest.background, { service_worker: 'worker.js' });
  assert.ok(!manifest.browser_specific_settings);
  assert.ok(fs.existsSync(path.join(dir,'routing.js')));
  for (const filename of [
    ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts[0].js, manifest.action.default_popup, manifest.background.service_worker,
    'offscreen.html', 'offscreen.js',
  ]) assert.ok(fs.existsSync(path.join(dir, filename)), filename);
  assert.equal(manifest.content_scripts[0].js[0], 'compat.js');
  assert.match(read('settings.html'), /compat\.js"><\/script>\s*<script src="settings\.js"/);
  assert.match(read('content.js'), /caretRangeFromPoint\?\.\(x, y\)/);
  assert.match(read('content.js'), /caret\?\.offset \?\? legacy\?\.startOffset/);
});

function workerHarness() {
  let listener, offscreenListener, changes, contexts=0, created=0;
  const cache={}, config={ rev:'test', abuse:'demo', abuseOn:true, spurOn:false };
  const requests=[], copies=[], tabs=[], popups=[];
  const chrome = {
    runtime:{
      id:'test-id',
      getURL:s=>'chrome-extension://test-id/'+s,
      getContexts:async ()=>Array(contexts).fill({}),
      onMessage:{addListener: l=>listener=l},
      sendMessage:async m=>new Promise(resolve=>offscreenListener(m,{id:'test-id'},resolve)),
    },
    storage:{
      local:{get:async ()=>({config})},
      session:{get:async ()=>structuredClone(cache),set:async v=>Object.assign(cache,structuredClone(v)),remove:async ks=>ks.forEach(k=>delete cache[k])},
      onChanged:{addListener:l=>changes=l},
    },
    offscreen:{createDocument:async opts=>{
      assert.deepEqual([...opts.reasons],['CLIPBOARD']);
      assert.equal(opts.url,'offscreen.html');
      created++;await Promise.resolve();contexts=1;
    }},
    action:{openPopup:async opts=>popups.push(opts.windowId)},
    tabs:{sendMessage:async (id,m,options)=>tabs.push([id,m.command,m.requestId,options?.frameId])},
  };
  const sandbox=vm.createContext({chrome,URL,AbortController,setTimeout,clearTimeout,fetch:async (url,opts)=>{
    requests.push({url,opts});
    const ip=new URL(url).searchParams.get('ipAddress');
    return {ok:true,json:async()=>({data:{ipAddress:ip,abuseConfidenceScore:30,totalReports:1,reports:[{reportedAt:'2026-12-19T11:00:00Z',reporterId:123,categories:[14],comment:'Example'}]}})};
  }});
  sandbox.importScripts=(...files)=>files.forEach(f=>vm.runInContext(read(f),sandbox,{filename:f}));
  vm.runInContext(read('worker.js'),sandbox);
  const field={value:'',focus(){},select(){}};
  vm.runInNewContext(read('offscreen.js'),{
    chrome:{runtime:{id:'test-id',onMessage:{addListener:l=>offscreenListener=l}}},
    document:{getElementById:()=>field,execCommand:cmd=>{assert.equal(cmd,'copy');copies.push(field.value);return true;}},
  });
  const sender={id:'test-id',tab:{id:7,windowId:2}};
  const message=m=>new Promise(resolve=>assert.equal(listener(m,sender,resolve),true));
  return {message,listener,offscreenListener,requests,copies,tabs,popups,field,cache,changes,created:()=>created,sender};
}

test('Chromium async lookup callback, cache, toolbar popup, frame shortcut, clipboard and security checks', async () => {
  const h=workerHarness();
  const result=await h.message({type:'lookup',ip:'8.8.8.8'});
  assert.equal(result.results[0].score,30);
  assert.equal(result.results[0].reports[0].categories[0],'Port Scan');
  assert.equal(h.requests.length,1);
  assert.equal((await h.message({type:'lookup',ip:'8.8.8.8'})).results[0].cached,true);
  assert.equal(h.requests.length,1);
  assert.equal((await h.message({type:'lookup',ip:'192.168.1.2'})).local,true);
  assert.equal(h.requests.length,1);
  assert.equal(await h.message({type:'settings'}),true);
  assert.deepEqual(h.popups,[2]);
  h.listener({type:'shortcut',command:'lookup'},h.sender,()=>{});
  const probe=h.tabs.at(-1);
  assert.deepEqual(probe.slice(0,2),[7,'probe']);
  h.listener({type:'lookup-candidate',requestId:probe[2],quality:2,seenAt:100},{...h.sender,frameId:4},()=>{});
  await new Promise(resolve=>setTimeout(resolve,160));
  assert.deepEqual(h.tabs.at(-1),[7,'present',probe[2],4]);
  await Promise.all([h.message({type:'copy',text:'8.8.8.8'}),h.message({type:'copy',text:'IP: 8.8.8.8\nAbuse Confidence Score: 30%'})]).then(results=>assert.ok(results.every(Boolean)));
  assert.equal(h.created(),1);
  assert.equal(h.copies.length,2);
  assert.ok(h.copies.includes('8.8.8.8'));
  assert.equal(h.field.value,'');
  assert.equal(await h.message({type:'copy',text:'another'}),true);
  assert.equal(h.created(),1);
  assert.equal(h.listener({type:'copy',text:'x'},{id:'external',tab:{id:7}},()=>assert.fail()),undefined);
  assert.equal(h.listener({type:'copy',text:'x'.repeat(6001)},h.sender,()=>assert.fail()),undefined);
  assert.equal(h.offscreenListener({target:'clipboard-offscreen',type:'write',text:'bad'},h.sender,()=>assert.fail()),undefined);
  assert.equal(h.offscreenListener({target:'clipboard-offscreen',type:'write',text:'bad'},{id:'other'},()=>assert.fail()),undefined);
  assert.equal(h.copies.length,3);
});
