const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const base = process.env.TIMBER_URL || 'http://127.0.0.1:8741';
const mixed = process.argv.includes('--mixed');
const modes = mixed ? ['stock','paper'] : ['detail','painted','light'];
let referenceLayout;
const results = [];
async function run(browser, mode, pass) {
  const page = await browser.newPage({ viewport:{width:800,height:460} });
  const errors = [], crownFiles = new Set();
  page.on('response',response=>{
    const url = new URL(response.url());
    if (url.pathname.includes('/crown-study/samples/') && response.ok()) crownFiles.add(url.pathname);
  });
  page.on('pageerror',error=>errors.push(error.message));
  try {
    if (!mixed) await page.route(url => url.pathname.endsWith('/src/main.js'),async route=>{
      const response = await route.fetch();
      let code = await response.text();
      assert(code.includes('loadMaple(plot.r, seeds[slot])'));
      code = code.replace('loadMaple(plot.r, seeds[slot])','loadMaple(0.12, 27)');
      if(mode!=='detail') {
        code = code.replace('if (!fallStand?.compareCrowns && !yardCrowns) glue(round);','')
          .replace('if (!fallStand?.compareCrowns && !yardCrowns) regroup(tree);','');
      }
      await route.fulfill({response,body:code});
    });
    const variant = mixed ? '&planting=library&canopy='+mode : '';
    await page.goto(base+'/game.html?stand=fly&maples=30&seed=1'+variant,{waitUntil:'commit'});
    await page.waitForFunction(()=>window.stand?.game?.probe().trees.length===30,null,{timeout:180000});
    const session = await page.context().newCDPSession(page);
    if (mixed) {
      const layout = await page.evaluate(()=>stand.game.probe().trees.map(tree=>[tree.base.x,tree.base.z,tree.seed,tree.shape.stems.length]));
      referenceLayout ??= layout;
      assert.deepEqual(layout,referenceLayout);
      assert.equal(crownFiles.size,mode==='paper' ? 12 : 0);
      if (mode==='paper') {
        const counts = await page.evaluate(()=>stand.game.probe().trees.map(tree=>{
          let n=0;
          tree.root.traverse(mesh=>{if(mesh.isInstancedMesh) n+=mesh.count;});
          return n;
        }));
        assert(counts.every(n=>n>0),'на каждом клёне должны быть видны новые побеги');
      }
    }
    await page.evaluate(async mode=>{
      const {trees} = stand.game.probe();
      if(mode==='painted' || mode==='light') {
        const update = await (await import('./src/crown-study.js')).crownStudy(mode);
        const limbs = trees.flatMap(tree=>tree.stems.flatMap(stem=>[stem.crown,...stem.lows.map(low=>low.limb)]));
        update(limbs,0);
        stand.scene.onBeforeRender = () => update(limbs,performance.now()/1000);
      }
      stand.view.dist=9;
      stand.view.pitch=.15;
    },mode);
    async function route(frames) {
      return page.evaluate(async frames=>{
        const samples=[], draws=[];
        let last;
        for(let step=0;step<=frames;step++) {
          const phase=step/frames;
          stand.view.target.set(-14+28*phase,4,-5);
          stand.view.yaw=.55*Math.sin(phase*Math.PI*2);
          const now=await new Promise(requestAnimationFrame);
          if(last!==undefined){samples.push(now-last); draws.push(stand.renderer.info.render.calls);}
          last=now;
        }
        samples.sort((a,b)=>a-b);
        return { mean:samples.reduce((a,b)=>a+b,0)/frames,p95:samples[Math.ceil(frames*.95)-1],
          pauses:samples.filter(ms=>ms>=100).length,draws:Math.round(draws.reduce((a,b)=>a+b,0)/frames) };
      },frames);
    }
    await route(40);
    await session.send('HeapProfiler.collectGarbage');
    const metrics=await route(120);
    await session.send('HeapProfiler.collectGarbage');
    metrics.memoryMB=await page.evaluate(()=>performance.memory.usedJSHeapSize/1e6);
    assert.deepEqual(errors,[]);
    results.push({pass,mode,...metrics});
    console.log(JSON.stringify(results.at(-1)));
    await fs.writeFile(process.env.RESULTS_PATH || (mixed ? 'mixed-yard-results.json' : 'crown-yard-results.json'),JSON.stringify(results,null,2)+'\n');
  } finally { await page.close(); }
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--use-gl=angle','--use-angle=metal','--enable-precise-memory-info']});
  try {
    console.log(browser.version());
    for(let pass=0;pass<3;pass++) for(let slot=0;slot<modes.length;slot++) await run(browser,modes[(slot+pass)%modes.length],pass+1);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
