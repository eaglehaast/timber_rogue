const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const base = process.env.TIMBER_URL || 'http://127.0.0.1:8741';
const mixed = process.argv.includes('--mixed');
const modes = mixed ? ['stock','paper','grouped'] : ['detail','painted','light'];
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
      const decorated = mode === 'paper' || mode === 'grouped';
      assert.equal(crownFiles.size,decorated ? 12 : 0);
      if (decorated) {
        const counts = await page.evaluate(()=>stand.game.probe().trees.map(tree=>{
          let n=0;
          tree.root.traverse(mesh=>{if(mesh.isInstancedMesh) n+=mesh.count;});
          return n;
        }));
        assert(counts.every(n=>n>0),'на каждом клёне должны быть видны художественные побеги');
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
        const sorted=[...samples].sort((a,b)=>a-b);
        return { mean:samples.reduce((a,b)=>a+b,0)/frames,p95:sorted[Math.ceil(frames*.95)-1],
          max:sorted.at(-1),pauses:samples.filter(ms=>ms>=100).length,frameSamplesMs:samples,
          draws:Math.round(draws.reduce((a,b)=>a+b,0)/frames) };
      },frames);
    }
    await route(40);
    await session.send('HeapProfiler.collectGarbage');
    await page.evaluate(()=>{
      const gl=stand.renderer.getContext();
      const webgl2=typeof gl.createQuery==='function';
      const ext=gl.getExtension(webgl2?'EXT_disjoint_timer_query_webgl2':'EXT_disjoint_timer_query');
      if(!ext){window.__gpuTimer={available:false};return;}
      const original=stand.renderer.render, queries=[];
      stand.renderer.render=function(...args){
        const query=webgl2?gl.createQuery():ext.createQueryEXT();
        if(webgl2)gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
        else ext.beginQueryEXT(ext.TIME_ELAPSED_EXT,query);
        try{return original.apply(this,args);}
        finally{
          if(webgl2)gl.endQuery(ext.TIME_ELAPSED_EXT);
          else ext.endQueryEXT(ext.TIME_ELAPSED_EXT);
          queries.push(query);
        }
      };
      window.__gpuTimer={available:true,webgl2,gl,ext,queries,original};
    });
    const metrics=await route(120);
    Object.assign(metrics,await page.evaluate(async()=>{
      const timer=window.__gpuTimer;
      if(!timer?.available)return {gpuTimerAvailable:false,gpuSamplesMs:[],gpuDisjoint:false};
      timer.gl.flush();
      const pending=[...timer.queries], samples=[], started=performance.now();
      while(pending.length&&performance.now()-started<5000){
        for(let i=pending.length-1;i>=0;i--){
          const query=pending[i];
          const available=timer.webgl2
            ? timer.gl.getQueryParameter(query,timer.gl.QUERY_RESULT_AVAILABLE)
            : timer.ext.getQueryObjectEXT(query,timer.ext.QUERY_RESULT_AVAILABLE_EXT);
          if(available){
            const nanoseconds=timer.webgl2
              ? timer.gl.getQueryParameter(query,timer.gl.QUERY_RESULT)
              : timer.ext.getQueryObjectEXT(query,timer.ext.QUERY_RESULT_EXT);
            samples.push(nanoseconds/1e6);
            if(timer.webgl2)timer.gl.deleteQuery(query);
            else timer.ext.deleteQueryEXT(query);
            pending.splice(i,1);
          }
        }
        if(pending.length)await new Promise(requestAnimationFrame);
      }
      const disjoint=Boolean(timer.gl.getParameter(timer.ext.GPU_DISJOINT_EXT));
      stand.renderer.render=timer.original;
      if(disjoint)return {gpuTimerAvailable:true,gpuSamplesMs:[],gpuDisjoint:true,gpuPending:pending.length};
      return {gpuTimerAvailable:true,gpuSamplesMs:samples,gpuDisjoint:false,gpuPending:pending.length};
    }));
    await session.send('HeapProfiler.collectGarbage');
    Object.assign(metrics,await page.evaluate(()=>({
      memoryMB:performance.memory.usedJSHeapSize/1e6,
      geometries:stand.renderer.info.memory.geometries,
      textures:stand.renderer.info.memory.textures,
      triangles:stand.renderer.info.render.triangles,
    })));
    assert.deepEqual(errors,[]);
    results.push({pass,mode,...metrics});
    console.log(JSON.stringify(results.at(-1)));
    await fs.writeFile(process.env.RESULTS_PATH || (mixed ? 'stage-02-yard-benchmark-results.json' : 'crown-yard-results.json'),JSON.stringify(results,null,2)+'\n');
  } finally { await page.close(); }
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--use-gl=angle','--use-angle=metal','--enable-precise-memory-info']});
  try {
    console.log(browser.version());
    for(let pass=0;pass<3;pass++) for(let slot=0;slot<modes.length;slot++) await run(browser,modes[(slot+pass)%modes.length],pass+1);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
