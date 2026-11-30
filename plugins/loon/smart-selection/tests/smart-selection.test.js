"use strict";
const createSmartSelection = require("../Smart_Selection.js");
function mockTests(factory){
  return (async()=>{
    let passed=0;const check=(v,label)=>{if(!v)throw Error("FAIL: "+label);passed++;};
    function mock(custom={}){
      let time=custom.startTime??new Date(2026,10,28,8,0,0).getTime(),store=new Map(),calls=[],logs=[],writes=0;
      const groups=custom.groups||{"所有可用线路":["JP-fast","JP-slow","US","HK","DIRECT","剩余流量: 100 GB"],"美国线路":["US"],"香港线路":["HK"],"日本线路":["JP-fast","JP-slow"]};
      const selected=custom.selected||{"所有可用线路":"JP-slow","美国线路":"US","香港线路":"HK","日本线路":"JP-slow"};
      let timerCallback=null;const changes=[];const api={setSelected:(g,n)=>{changes.push([g,n]);if(custom.rejectSwitch)return false;selected[g]=n;return true;},now:()=>time,random:()=>.123,config:()=>JSON.stringify({all_policy_groups:Object.keys(groups),all_buildin_nodes:["DIRECT","REJECT"],ssid:custom.ssid===undefined?"mock-wifi":custom.ssid}),members:(n,cb)=>cb(JSON.stringify(custom.typed?groups[n].map(x=>typeof x==="string"?{name:x,type:Object.prototype.hasOwnProperty.call(groups,x)?"group":"node"}:x):groups[n])),selected:n=>selected[n]||"",read:k=>store.get(k)||"",write:(k,v)=>{writes++;if(custom.writeFail)return false;store.set(k,v);return true;},timer:cb=>{timerCallback=cb;return 0;},clear:()=>{timerCallback=null;},log:s=>logs.push(s),request:(method,o,cb)=>{
        calls.push({method,node:o.node,url:o.url,timeout:o.timeout,secure:o.insecure===false});
        if((custom.watchdog||[]).includes(o.node)){time+=o.timeout+4000;const fire=timerCallback;if(fire)fire();return;}
        let fail=(custom.fail||[]).includes(o.node);
        if(fail){time+=1000;cb("timeout",null,null);return;}
        if(o.url.includes("/cdn-cgi/trace")){
          time+=200;const ip=o.node==="JP-fast"?"203.0.113.11":"203.0.113.22";
          cb(null,{status:200,headers:{"content-type":"text/plain"}},"ip="+ip+"\ncolo=NRT\n");return;
        }
        const m=/bytes=(\d+)/.exec(o.url),n=m?Number(m[1]):o.url.includes("cachefly")?1048576:0;
        if(method==="head"){time+=o.node==="JP-slow"?70:130;cb(null,{status:o.url.includes("gstatic")?204:200,headers:{}},new Uint8Array(0));return;}
        time+=o.node==="JP-slow"?4000:400;
        cb(null,{status:200,headers:{"content-type":"application/octet-stream"}},new Uint8Array(custom.badLength?n-1:n));
      }};
      return {api,store,calls,logs,changes,selected,advance:ms=>time+=ms};
    }
    const m=mock(),core=factory(m.api);
    const r=(await core.run({dailyMB:200},{})).report;
    check(r.groups.length===4,"four independent groups");
    check(r.groups[0].count===4&&r.groups[0].skipped===2,"built-in and pseudo-node excluded");
    check(new Set(r.batch.tested).size===r.batch.tested.length,"shared probe dedupe");
    check(m.calls.filter(x=>x.node==="JP-fast"&&x.method==="get").length===1,"overlapping group download once");
    check(r.groups[3].rows[0].node==="JP-fast","faster throughput outranks lower delay");
    check(r.groups[1].rows.every(x=>x.node==="US"),"regional isolation");
    check(m.calls.every(x=>x.secure),"TLS validation");
    check(r.chargedMB>=r.receivedMB&&r.chargedMB<=16,"budget reserve");
    const count=m.calls.length;
    const rr=(await core.run({dailyMB:200},{tag:"质量报告"})).report;
    check(m.calls.length===count&&rr.batch===null,"read-only report");
    const a=mock({fail:["US"]}),fa=(await factory(a.api).run({},{})).report;
    check(fa.groups[1].rows[0].score===null&&fa.groups[3].ranked>0,"failed group isolated");
    const b=mock({badLength:true}),br=(await factory(b.api).run({},{})).report;
    check(br.groups.every(g=>g.ranked===0),"truncated body not scored");
    const c=mock(),cc=factory(c.api);
    for(let i=0;i<8;i++)await cc.run({dailyMB:50},{});
    const cr=(await cc.run({dailyMB:50},{tag:"质量报告"})).report;
    check(cr.chargedMB<=50&&cr.chargedMB>45,"daily budget shared");
    c.advance(24*3600000);
    check((await cc.run({dailyMB:50},{tag:"质量报告"})).report.chargedMB===0,"day rollover");
    const d=mock({groups:{A:["B","JP-fast"],B:["JP-fast","REJECT"]},selected:{A:"B",B:"JP-fast"}});
    const dr=(await factory(d.api).run({},{})).report;
    check(dr.groups[0].count===1&&dr.groups[0].skipped===1,"nested group safely excluded");
    const e=mock({writeFail:true});let threw=false;try{await factory(e.api).run({},{});}catch(_){threw=true;}
    check(threw&&e.calls.length===0,"fail closed on storage error");
    const f=mock();f.store.set("routingrules.smart-selection.v1.lease",JSON.stringify({token:"other",until:f.api.now()+50000}));
    check((await factory(f.api).run({},{})).report===undefined&&f.calls.length===0,"active lease");
    const g=mock(),gr=(await factory(g.api).run({groups:"日本线路"},{group:"日本线路"})).report;
    check(gr.groups.length===1&&g.calls.every(x=>x.node.startsWith("JP")),"manual group scope");
    const z=mock();z.store.set("routingrules.smart-selection.v1","not-json");let err=false;try{await factory(z.api).run({},{});}catch(_){err=true;}
    check(err&&z.calls.length===0,"corrupt state fail closed");
    const typed=mock({typed:true}),tr=(await factory(typed.api).run({},{})).report;
    check(tr.groups[0].count===4&&tr.groups[3].ranked===2,"Loon typed object arrays parsed");
    check(tr.groups[3].selected==="JP-slow"&&tr.groups[3].rows[0].node==="JP-fast","typed nodes retain current selection and ranking");
    const mixed=mock({typed:true,groups:{A:["B","JP-fast",{name:"unexpected",type:"other"},{bad:true}],B:["JP-fast","DIRECT"]},selected:{A:"B",B:"JP-fast"}});
    const mr=(await factory(mixed.api).run({},{})).report;
    check(mr.groups[0].count===1&&mr.groups[0].skipped===3,"typed non-node and unknown entries excluded");
    check(mixed.calls.every(x=>x.node==="JP-fast"),"never probe unknown object or nested group");
    const empty=mock({groups:{A:[{bad:true}]},selected:{A:"old"}}),er=(await factory(empty.api).run({},{})).report;
    check(er.groups[0].error==="候选节点条目格式未识别"&&er.groups[0].selected==="old"&&empty.calls.length===0,"malformed entries fail safely, selected preserved");
    check(typed.logs.some(x=>x.includes('"nodes":')),"safe shape-only discovery diagnostics");
    const one=mock({typed:true}),oneResult=(await factory(one.api).run({dailyMB:200},{tag:"Smart Selection · 一键诊断",group:"日本线路",node:"JP-fast"})).report;
    check(oneResult.groups.length===4&&oneResult.diagnostic.scope==="all_configured_groups","one click includes all configured groups");
    check(oneResult.batch.samples.length===oneResult.batch.tested.length&&oneResult.batch.samples.every(x=>x.sample.targets.length>0),"consolidated raw per-node probes");
    check(oneResult.groups.every(g=>g.discovery&&Array.isArray(g.rows)),"consolidated discovery and rankings");
    check(oneResult.diagnostic.checks.downloadProbe==="pass"&&oneResult.diagnostic.checks.policySwitch==="not_attempted","diagnostic statuses");
    check(one.logs.filter(x=>x==="SMART_SELECTION_DIAGNOSTIC_BEGIN").length===1&&one.logs.filter(x=>x==="SMART_SELECTION_DIAGNOSTIC_END").length===1,"one complete diagnostic block");
    const many=mock({groups:{A:Array.from({length:12},(_,i)=>"node-"+i)},selected:{A:"node-0"}});
    const mr2=(await factory(many.api).run({}, {tag:"一键诊断"})).report;
    check(mr2.batch.tested.length<=6&&mr2.batch.remainingThisRun>0&&mr2.batch.stopReason==="达到单轮节点上限","bounded one-click coverage is explicit");
    check(r.groups[3].rows[0].deviation===null,"no cross-target jitter from single round");
    const repeat=await core.run({},{});check(repeat.report.groups[3].rows[0].deviation===0,"same-target repeat variation");
    check(m.calls.every(x=>x.timeout===(x.method==="head"?5000:15000)),"separate lightweight and download timeouts");
    const mismatch=mock({groups:{HK:["HK中转②"]},selected:{HK:"HK节点(中转)②"}});
    const mm=(await factory(mismatch.api).run({}, {tag:"一键诊断"})).report;
    check(mm.groups[0].selectedInCandidates===false&&mm.diagnostic.checks.selectedMembership==="mismatch_or_unknown","selection name mismatch flagged");
    check(mismatch.calls.every(x=>x.node==="HK中转②"),"no fuzzy route substitution");
    const follow=(await factory(many.api).run({}, {tag:"一键诊断"})).report;
    check(follow.batch.tested.every(x=>!mr2.batch.tested.includes(x)),"unattempted nodes prioritized next round");
    check(oneResult.diagnostic.checks.egressVerification==="distinct_egress_observed","distinct observed egress in manual diagnostic");
    check(oneResult.batch.egress.length===4&&oneResult.batch.egress.every(x=>/^E\d+$/.test(x.alias)),"anonymous within-run egress aliases");
    check(!JSON.stringify(oneResult).includes("203.0.113.")&&!one.logs.join("").includes("203.0.113.")&&!Array.from(one.store.values()).join("").includes("203.0.113."),"raw egress never persisted or logged");
    const fail=mock({fail:["US"]}),fc=factory(fail.api);
    await fc.run({},{});
    const next=(await fc.run({},{})).report;
    check(next.batch.deferred.some(x=>x.node==="US")&&!next.batch.tested.includes("US"),"failed node cooldown for automatic checks");
    const forced=(await fc.run({},{tag:"一键诊断"})).report;
    check(forced.batch.tested.includes("US"),"manual diagnostic can retest failed node");
    fail.advance(7*3600000);
    const recovery=(await fc.run({},{})).report;
    check(recovery.batch.tested.includes("US"),"failed nodes re-enter after cooldown");
    const ix=fail.calls.findIndex(x=>x.url.includes("/cdn-cgi/trace"));
    const lastUS=fail.calls.map(x=>x.node).lastIndexOf("US");
    check(ix>=0&&ix<lastUS,"manual egress evidence saved before known-failing candidates");
    const managed=mock(),mc=factory(managed.api),settings={managedGroups:"日本线路",autoSelect:true};
    for(let i=0;i<4;i++){await mc.run(settings,{});managed.advance(31*60000);}
    check(managed.changes.length===1&&managed.changes[0][0]==="日本线路"&&managed.changes[0][1]==="JP-fast","confirmed quality switch in managed group only");
    check(managed.selected["所有可用线路"]==="JP-slow","independent group management");
    check(managed.selected["日本线路"]==="JP-fast","confirmed readback");
    const off=mock(),oc=factory(off.api);
    for(let i=0;i<4;i++){await oc.run({managedGroups:"日本线路",autoSelect:false},{});off.advance(31*60000);}
    check(off.changes.length===0,"disable selection");
    const blank=mock(),bc=factory(blank.api);for(let i=0;i<4;i++)await bc.run({autoSelect:true},{});
    check(blank.changes.length===1&&blank.changes[0][0]==="日本线路","blank scope automatically manages eligible leaf groups");
    check(blank.selected["所有可用线路"]==="JP-slow","mixed group with DIRECT never switched");
    const manual=mock(),mcore=factory(manual.api);await mcore.run(settings,{});manual.selected["日本线路"]="JP-fast";const hold=await mcore.run(settings,{});
    check(hold.report.batch.decisions.find(x=>x.group==="日本线路").reason==="external_selection_hold","external selection detected");
    const blocked=mock({rejectSwitch:true}),bl=factory(blocked.api);
    for(let i=0;i<4;i++){await bl.run(settings,{});blocked.advance(31*60000);}
    check(blocked.changes.length===1&&blocked.selected["日本线路"]==="JP-slow","rejected switch and hold");
    const broken=mock(),brk=factory(broken.api);await brk.run(settings,{});await brk.run(settings,{});const original=broken.api.request;
    broken.api.request=(method,o,cb)=>o.node==="JP-slow"?cb("timeout",null,null):original(method,o,cb);
    await brk.run(settings,{});broken.advance(61*60000);await brk.run(settings,{});
    check(broken.selected["日本线路"]==="JP-fast","confirmed failure recovery");
    const phased=mock(),ph=factory(phased.api);for(let i=0;i<8;i++)await ph.run({dailyMB:50},{tag:"定时检测"});
    const pr=(await ph.run({dailyMB:50},{tag:"质量报告"})).report;
    check(pr.chargedMB<=50&&pr.chargedMB>25,"dynamic allocation respects daily budget without fixed morning ceiling");
    const stalledOptions={fail:["US"],watchdog:[]},stalled=mock(stalledOptions),sc=factory(stalled.api);
    await sc.run(settings,{});stalled.advance(31*60000);await sc.run(settings,{});stalled.advance(31*60000);
    stalledOptions.watchdog.push("US");
    const sr=(await sc.run(settings,{tag:"一键诊断"})).report;
    check(sr.batch.stop&&sr.batch.decisions.find(d=>d.group==="日本线路").switched===true,"healthy group decision survives unrelated late watchdog");
    check(stalled.selected["日本线路"]==="JP-fast"&&stalled.changes.length===1,"only managed group changed before watchdog");
    check(sr.batch.decisions.find(d=>d.group==="美国线路").reason==="observe_only","unmanaged group explicitly observe-only after interruption");
    check(sr.diagnostic.settings.managedGroups[0]==="日本线路"&&sr.diagnostic.settings.autoSelect,"diagnostic configuration visible");
    check(new Set(sr.batch.decisions.map(d=>d.group)).size===sr.groups.length,"one decision per group per batch");
    const only=mock(),onlyCore=factory(only.api),onlySettings={groups:"日本线路",autoSelect:true};
    let onlyReport;
    for(let i=0;i<4;i++){onlyReport=(await onlyCore.run(onlySettings,{})).report;only.advance(31*60000);}
    check(onlyReport.groups.length===1&&only.changes.length===1&&only.changes[0][0]==="日本线路","single field limits both discovery and selection");
    const all=mock(),allCore=factory(all.api);
    const ar=(await allCore.run({groups:"",autoSelect:true},{})).report;
    check(ar.mode==="智能选路"&&ar.diagnostic.settings.scopeMode==="all","empty scope exposes automatic mode");
    check(ar.diagnostic.settings.matchedManagedGroups.length===3&&!ar.diagnostic.settings.matchedManagedGroups.includes("所有可用线路"),"eligible groups shown; mixed policy excluded");
    check(ar.batch.decisions.find(d=>d.group==="所有可用线路").reason==="unsafe_group_membership","mixed policy protection reason");
    const stop=mock(),stopCore=factory(stop.api);
    const stopped=(await stopCore.run({groups:"",autoSelect:false},{})).report;
    check(stopped.mode==="观察模式"&&stopped.batch.decisions.every(d=>d.reason==="observe_only")&&stopped.diagnostic.settings.matchedManagedGroups.length===0,"off switch remains explicit observe-only");
    const unknown=mock({typed:true,groups:{A:["JP-fast","JP-slow",{name:"nested",type:"group"}]},selected:{A:"JP-slow"}});
    const un=(await factory(unknown.api).run({},{})).report;
    check(!un.groups[0].autoEligible&&un.batch.decisions[0].reason==="unsafe_group_membership","nested policy objects excluded");
    const local=(h,m=0,s=0,ms=0)=>new Date(2026,10,28,h,m,s,ms).getTime();
    const quietCore=factory(mock().api),defaults=quietCore.options({});
    check(quietCore.quietAt(defaults,local(0))&&quietCore.quietAt(defaults,local(7,59))&&!quietCore.quietAt(defaults,local(8))&&!quietCore.quietAt(defaults,local(23,59)),"default quiet period inclusive start and exclusive end");
    const night=quietCore.options({quietStart:"22:30",quietEnd:"06:15"});
    check(quietCore.quietAt(night,local(22,30))&&quietCore.quietAt(night,local(0))&&!quietCore.quietAt(night,local(6,15))&&!quietCore.quietAt(night,local(12)),"custom midnight crossing");
    const dayQuiet=quietCore.options({quietStart:"13:15",quietEnd:"15:45"});
    check(!quietCore.quietAt(dayQuiet,local(13,14))&&quietCore.quietAt(dayQuiet,local(13,15))&&!quietCore.quietAt(dayQuiet,local(15,45)),"custom daytime interval");
    const sleeping=mock({startTime:local(3)}),sleepCore=factory(sleeping.api);
    for(const tag of ["定时检测","网络变化","立即检测","一键诊断"]){
      const x=await sleepCore.run({},{tag});
      check(x.report.status==="quiet_hours"&&x.report.batch.chargedMB===0&&sleeping.calls.length===0&&sleeping.changes.length===0&&sleeping.store.size===0,"quiet period blocks "+tag);
    }
    sleeping.advance(5*3600000);
    const resumed=await sleepCore.run({},{tag:"定时检测"});
    check(resumed.report.batch.tested.length>0&&sleeping.calls.length>0,"automatic probes resume at end of quiet time");
    const disabled=mock({startTime:local(3)}),disabledCore=factory(disabled.api);
    check((await disabledCore.run({quietEnabled:false},{tag:"立即检测"})).report.batch.tested.length>0,"disabled quiet period allows manual probes");
    const malformed=mock({startTime:local(10)}),malformedCore=factory(malformed.api);
    let badClock=false,sameClock=false;try{await malformedCore.run({quietStart:"25:00"},{});}catch(_){badClock=true;}
    try{await malformedCore.run({quietStart:"08:00",quietEnd:"08:00"},{});}catch(_){sameClock=true;}
    check(badClock&&sameClock&&malformed.calls.length===0,"invalid and equal clocks fail before network");
    const boundary=mock({startTime:local(23,59,59,950)}),boundaryCore=factory(boundary.api);
    const boundaryResult=await boundaryCore.run({},{tag:"立即检测"});
    check(boundary.calls.length===1&&boundary.changes.length===0&&boundaryResult.report.batch.stopReason==="休眠时段","no new requests or switch after boundary");
    const bs=JSON.parse(boundary.store.get("routingrules.smart-selection.v1"));
    check(Object.keys(bs.records).length===0,"quiet interruption does not contaminate quality history");
    const sr2=await sleepCore.run({},{tag:"质量报告"});
    check(sr2.report.batch===null,"read-only status remains accessible");
    const userView=(await factory(mock().api).run({},{tag:"立即检测"})).content;
    check(userView.includes("今日测速预算")&&!userView.includes("预扣")&&!userView.includes("诊断")&&!userView.includes("watchdog"),"user-facing result excludes implementation details");
    const upgrade=factory(mock().api);
    check(upgrade.resolveNode("香港节点(中转)②",["香港中转节点①","香港中转节点②"]).node==="香港中转节点②","specific renamed node resolves");
    check(upgrade.resolveNode("香港节点(中转)②",["香港中转节点②","香港（中转）节点②"]).match==="ambiguous","ambiguity rejected");
    check(upgrade.resolveNode("香港节点(中转)②",["香港中转节点②","香港节点(中转)②"]).match==="exact","exact match wins");
    const mobile=mock({ssid:""}),mobileCore=factory(mobile.api);
    for(let i=0;i<4;i++){await mobileCore.run(settings,{});mobile.advance(31*60000);}
    check(mobile.selected["日本线路"]==="JP-fast","unknown network allows strictly confirmed same-batch switch");
    const oldEpoch=JSON.parse(mobile.store.get("routingrules.smart-selection.v1")).networkSession.epoch;
    await mobileCore.run(settings,{tag:"网络变化"});
    check(JSON.parse(mobile.store.get("routingrules.smart-selection.v1")).networkSession.epoch!==oldEpoch,"network change invalidates unknown comparison epoch");
    const plan=upgrade.budgetPlan(upgrade.options({}),{charged:149500000,cursor:1},local(14),true);
    check(plan.limit>=2048000&&plan.limit<=50500000,"afternoon remaining budget usable");
    const extra=mock(),ex=(await factory(extra.api).run({},{tag:"立即检测"})).report;
    check(ex.batch.supplements.length===1&&ex.batch.supplements[0].downloads.some(d=>d.source==="Cloudflare"&&d.bytes>=5000000&&d.ok),"larger download for healthy candidate");
    check(ex.batch.supplements[0].downloads.some(d=>d.source==="CacheFly"&&d.ok),"independent fixed-size CDN download");
    check(ex.batch.supplements[0].services.some(d=>d.name==="OpenAI")&&ex.batch.supplements[0].services.some(d=>d.name==="YouTube"),"real-service HTTP response probes");
    check(ex.chargedMB<=16&&ex.batch.samples.every(x=>x.sample.bytes<=2000000),"supplemental data bounded and base comparison preserved");
    return {passed};
  })();
}
mockTests(createSmartSelection).then(r=>console.log("Passed "+r.passed+" assertions")).catch(e=>{console.error(e);process.exitCode=1;});
