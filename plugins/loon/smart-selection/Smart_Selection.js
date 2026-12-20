// Smart Selection 1.1.0 | RoutingRules | speed-first selection
// Loon 3.5.1 (983)+. Scoped leaf groups only; no MitM or credential collection.
function createSmartSelection(api) {
  "use strict";
  const VERSION="1.1.0", KEY="routingrules.smart-selection.v1", LOCK=KEY+".lease";
  const MB=1000000, H=3600000, BATCH=6, RUN_BYTES=16*MB, RUN_MS=155000, HEALTH_BYTES=320000, HEALTH_MS=45000, HEALTH_COST=8000;
  const now=api.now, own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const unique=a=>Array.from(new Set(a));
  const validName=x=>typeof x==="string"&&x.trim().length>0&&x.length<=300;
  const builtIn=x=>/^(DIRECT|PROXY|REJECT(?:[-_].*)?|DROP|PASS)$/i.test(x.trim());
  const pseudo=x=>/剩余|到期|套餐|联系邮箱|导航网址|续费|流量重置|^Q群|^QQ群|官网地址/i.test(x);
  const day=t=>{const d=new Date(t);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
  const median=a=>{const b=a.slice().sort((x,y)=>x-y);return b.length?(b[Math.floor((b.length-1)/2)]+b[Math.ceil((b.length-1)/2)])/2:null;};
  const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16);};
  const safeParse=x=>typeof x==="string"?JSON.parse(x):x;
  const format=x=>typeof x==="number"&&Number.isFinite(x)?x.toFixed(1):"—";
  const fresh=(s,t,age)=>s&&Number.isFinite(s.at)&&t>=s.at&&t-s.at<=age;
  function config() {
    const c=safeParse(api.config())||{};
    if(!Array.isArray(c.all_policy_groups)||!c.all_policy_groups.every(validName))throw Error("无法识别 all_policy_groups；请检查 Loon 版本");
    return c;
  }
  function clock(value,fallback){
    const raw=value==null||String(value).trim()===""?fallback:String(value).trim();
    const m=/^([01]?\d|2[0-3]):([0-5]\d)$/.exec(raw);
    if(!m)throw Error("休眠时间格式有误，请使用 HH:mm");
    return Number(m[1])*60+Number(m[2]);
  }
  const clockText=m=>String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
  function quietAt(opts,t){
    if(!opts.quiet.enabled)return false;
    const d=new Date(t),m=d.getHours()*60+d.getMinutes(),{start,end}=opts.quiet;
    return start<end?m>=start&&m<end:m>=start||m<end;
  }
  function quietStop(opts,run){
    if(!quietAt(opts,now()))return false;
    if(!run.stop){run.stop=true;run.stopReason="休眠时段";}
    return true;
  }
  const quietLabel=opts=>clockText(opts.quiet.start)+"–"+clockText(opts.quiet.end);
  function options(args) {
    args=args&&typeof args==="object"?args:{};
    let budget=Number(args.dailyMB==null?200:args.dailyMB);
    if(![50,100,200,300].includes(budget))throw Error("不支持的每日预算");
    const multiplier=Number(args.trafficMultiplier??1);
    if(![1,2].includes(multiplier))throw Error("不支持的计费倍率");
    const groups=String(args.groups||"").split(/[;；\n]/).map(x=>x.trim()).filter(Boolean);
    // New installations use a single scope. Preserve nonempty legacy restrictions
    // while an older cached plugin definition still sends managedGroups.
    const legacy=String(args.managedGroups||"").split(/[;；\n]/).map(x=>x.trim()).filter(Boolean);
    const managed=legacy.length?legacy:groups;
    const quiet={enabled:args.quietEnabled!==false&&args.quietEnabled!=="false",start:0,end:480};
    if(quiet.enabled){
      quiet.start=clock(args.quietStart,"00:00");quiet.end=clock(args.quietEnd,"08:00");
      if(quiet.start===quiet.end)throw Error("休眠开始时间和结束时间不能相同");
    }
    return {budget:Math.floor(budget*MB/multiplier),quotaBudget:budget*MB,multiplier,groups:unique(groups),managed:unique(managed),autoSelect:args.autoSelect!==false&&args.autoSelect!=="false",notify:args.notify===true||args.notify==="true",autoRecovery:args.autoRecovery===true||args.autoRecovery==="true",autoProbe:args.autoProbe!==false&&args.autoProbe!=="false",quiet};
  }
  const inScope=(opts,name)=>opts.managed.length===0||opts.managed.includes(name);
  function nodeKey(x){
    return String(x).normalize("NFKC").replace(/\s+/g,"")
      .replace(/节点\((中转|直连)\)/g,"$1节点")
      .replace(/\((中转|直连)\)节点/g,"$1节点");
  }
  function resolveNode(raw,nodes){
    if(nodes.includes(raw))return {node:raw,match:"exact"};
    if(!validName(raw))return {node:raw,match:"unknown"};
    const matches=nodes.filter(x=>nodeKey(x)===nodeKey(raw));
    return matches.length===1?{node:matches[0],match:"alias"}:{node:raw,match:matches.length?"ambiguous":"unmatched"};
  }
  function network(c){
    // Never persist SSID itself. An unidentified network is deliberately not trusted
    // as a stable network identity: history is short-lived and marked unverified.
    return typeof c.ssid==="string"&&c.ssid.trim()?{key:"wifi-"+hash(c.ssid),label:"Wi-Fi",known:true}:{key:"unknown",label:"其他网络",known:false};
  }
  const sameNetwork=net=>network(config()).key===(net.baseKey||net.key);
  function sessionNetwork(s,net,tag){
    const old=s.networkSession||{};
    const epoch=old.base!==net.key||tag.includes("网络变化")||now()-(old.last||0)>2*H?String(now()):String(old.epoch||now());
    s.networkSession={base:net.key,epoch,last:now()};
    return net.known?net:{...net,baseKey:net.key,key:"unknown-"+epoch};
  }
  function activeMinutes(opts,t){
    const d=new Date(t),m=d.getHours()*60+d.getMinutes();
    if(!opts.quiet.enabled)return 1440-m;
    const {start,end}=opts.quiet;
    const overlap=(a,b)=>Math.max(0,Math.min(1440,b)-Math.max(m,a));
    return Math.max(0,1440-m-(start<end?overlap(start,end):overlap(0,end)+overlap(start,1440)));
  }
  function budgetPlan(opts,s,t,automatic){
    const left=Math.max(0,opts.budget-s.charged);
    if(!automatic)return {limit:Math.min(RUN_BYTES,left),left};
    const slots=Math.max(1,Math.ceil(activeMinutes(opts,t)/30)),share=left/slots;
    const floor=Math.min(left,Math.min(6.2*MB,Math.max(4.2*MB,share)));
    const deepTurn=(s.cursor||0)%4===0&&left>=12*MB&&share>=3*MB;
    return {limit:Math.floor(Math.min(left,RUN_BYTES,Math.max(floor,1.35*share,deepTurn?10.2*MB:0))),left,slots,deepTurn};
  }
  const recoveryOn=opts=>opts.autoRecovery&&opts.autoSelect;
  const recoveryReserve=opts=>recoveryOn(opts)?Math.floor(opts.budget*.2):0;
  const qualityCap=(opts,s)=>Math.max(0,opts.budget-Math.max(0,recoveryReserve(opts)-(s.recoveryCharged||0)));
  function newState(t) {return {v:1,day:day(t),charged:0,actual:0,recoveryCharged:0,records:{},last:null,cursor:0};}
  function load(){
    const raw=api.read(KEY);
    if(!raw)return newState(now());
    const s=safeParse(raw);
    if(!s||s.v!==1||typeof s.day!=="string"||!Number.isSafeInteger(s.charged)||s.charged<0||!Number.isSafeInteger(s.actual)||s.actual<0||!s.records||typeof s.records!=="object"||Array.isArray(s.records))throw Error("本地记录异常；为避免重复消耗预算，停止测速");
    // Do not reset after a backwards clock change.
    if(s.recoveryCharged==null)s.recoveryCharged=0;
    if(!Number.isSafeInteger(s.recoveryCharged)||s.recoveryCharged<0||s.recoveryCharged>s.charged)throw Error("本地预算记录异常");
    if(day(now())>s.day){s.day=day(now());s.charged=0;s.actual=0;s.recoveryCharged=0;}
    return s;
  }
  function save(s){if(api.write(KEY,JSON.stringify(s))!==true)throw Error("本地存储失败，停止测速");}
  function claim(){
    const old=api.read(LOCK);
    if(old){const x=safeParse(old);if(x&&x.until>now())return null;}
    const token=String(now())+"-"+String(api.random());
    if(api.write(LOCK,JSON.stringify({token,until:now()+240000}))!==true)throw Error("无法保存任务锁");
    const x=safeParse(api.read(LOCK));
    return x&&x.token===token?token:null;
  }
  function verifyLease(token){
    const x=safeParse(api.read(LOCK)||"null");
    if(!x||x.token!==token||x.until<=now())throw Error("任务锁已失效，停止测速");
  }
  function release(token){
    const x=safeParse(api.read(LOCK)||"null");
    if(x&&x.token===token)api.write(LOCK,JSON.stringify({token:"",until:0}));
  }
  function callbackCall(start,ms){
    return new Promise(resolve=>{
      let done=false;
      const timer=api.timer(()=>finish({watchdog:true}),ms);
      function finish(v){if(done)return;done=true;api.clear(timer);resolve(v);}
      try{start(finish);}catch(e){finish({error:"API 调用异常"});}
    });
  }
  async function discover(c,opts,context) {
    const all=unique(c.all_policy_groups), known=new Set(all);
    const requested=opts.groups.length?opts.groups:all;
    const scoped=context.group?requested.filter(x=>x===context.group):requested;
    if(context.group&&!scoped.length)throw Error("该策略组未纳入检测范围");
    const groups=[];
    const built=new Set(Array.isArray(c.all_buildin_nodes)?c.all_buildin_nodes:[]);
    // Flat leaf groups only in V0.1. Nested groups are not treated as individual nodes.
    for(const name of scoped){
      let g={name,nodes:[],selected:"",skipped:0,error:null,discovery:null,autoEligible:false};
      groups.push(g);
      if(!known.has(name)){g.error="策略组不存在";continue;}
      try{
        try{const selected=api.selected(name);g.selected=validName(selected)?selected:"";}catch(_){}
        const r=await callbackCall(cb=>api.members(name,x=>cb({value:x})),3500);
        if(r.watchdog||r.error)throw Error("候选节点读取超时或失败");
        const a=r.value===""||r.value==null?[]:safeParse(r.value);
        // Loon returns JSON arrays of {name,type} in actual clients.
        // Accept legacy name strings too; never probe typed non-node policies.
        if(!Array.isArray(a)){
          g.discovery={array:false,kind:typeof a};
          api.log(JSON.stringify({group:name,discovery:g.discovery}));
          throw Error("候选节点返回格式未识别");
        }
        const names=[], shape={strings:0,nodes:0,nonNodes:0,unknown:0};
        for(const item of a){
          if(validName(item)){shape.strings++;names.push(item);}
          else if(item&&typeof item==="object"&&validName(item.name)&&typeof item.type==="string"){
            if(item.type.toLowerCase()==="node"){shape.nodes++;names.push(item.name);}
            else shape.nonNodes++;
          }else shape.unknown++;
        }
        // Log only shape counts, not raw node descriptions or secrets.
        g.discovery={total:a.length,...shape};
        api.log(JSON.stringify({group:name,discovery:g.discovery}));
        if(a.length&&shape.strings+shape.nodes+shape.nonNodes===0)throw Error("候选节点条目格式未识别");
        g.nodes=unique(names.filter(x=>!known.has(x)&&!built.has(x)&&!builtIn(x)&&!pseudo(x)));
        g.skipped=a.length-g.nodes.length;
        g.selectedRaw=g.selected;const resolved=resolveNode(g.selected,g.nodes);g.selected=resolved.node;g.selectionMatch=resolved.match;
        // A mixed group may encode business routing choices (DIRECT/REJECT or
        // nested groups). Never override it just because it contains leaf nodes.
        g.autoEligible=g.nodes.length>0&&shape.nonNodes===0&&shape.unknown===0&&
          !names.some(x=>known.has(x)||built.has(x)||builtIn(x));
        if(context.node)g.nodes=g.nodes.filter(x=>x===context.node);
        if(!g.nodes.length)g.error="无可直接测速的叶子节点";
      }catch(e){g.error=e.message;}
    }
    return groups;
  }
  const recKey=(net,node)=>JSON.stringify([net.key,node]);
  function getRecord(s,net,node){
    const k=recKey(net,node);
    return own(s.records,k)?s.records[k]:null;
  }
  function record(s,net,node,result){
    const k=recKey(net,node), old=getRecord(s,net,node)||{samples:[],lastDownload:0,lastAttempt:0};
    const samples=(Array.isArray(old.samples)?old.samples:[]).filter(x=>fresh(x,now(),7*24*H)).slice(-7);
    samples.push(result);
    s.records[k]={samples,supplement:old.supplement||null,lastDownload:result.mbps!=null?result.at:old.lastDownload||0,lastAttempt:result.at};
  }
  function prune(s){
    for(const k of Object.keys(s.records)){const r=s.records[k];if(!r||!fresh({at:r.lastAttempt},now(),7*24*H))delete s.records[k];}
    const keys=Object.keys(s.records).sort((a,b)=>s.records[b].lastAttempt-s.records[a].lastAttempt);
    for(const k of keys.slice(600))delete s.records[k];
  }
  // Smooth, monotonic speed curve: no hard 50 Mbps ceiling. Reliability is also
  // an eligibility gate, not merely a compensable part of the score.
  function scoreFor(speed,delay,success,deviation){
    const v=100*speed/(speed+25),l=100/(1+Math.max(0,delay-50)/1000),
      j=deviation==null?null:100/(1+deviation/150);
    return Math.round(((.6*v+.1*l+.2*success+(j==null?0:.1*j))/(j==null?.9:1))*10)/10;
  }
  function quality(r,net,t){
    if(!r||!Array.isArray(r.samples))return {status:"待测",score:null};
    const age=net.known?24*H:2*H;
    const samples=r.samples.filter(x=>fresh(x,t,age));
    if(!samples.length)return {status:"过期",score:null};
    const latest=samples[samples.length-1];
    const lat=samples.flatMap(x=>Array.isArray(x.lat)?x.lat:[]);
    const down=samples.filter(x=>Number.isFinite(x.mbps));
    const success=100*samples.reduce((a,x)=>a+x.ok,0)/Math.max(1,samples.reduce((a,x)=>a+x.attempts,0));
    const delay=median(lat);
    // Compare repeat observations of the same target, not Apple against Google.
    const targetLats=["Google","Apple"].map(target=>samples.flatMap(x=>(x.targets||[]).filter(y=>y.target===target&&y.ok&&Number.isFinite(y.ms)).map(y=>y.ms)));
    const deviations=targetLats.filter(a=>a.length>=2).map(a=>{const m=median(a);return median(a.map(x=>Math.abs(x-m)));});
    const deviation=median(deviations);
    let speed=null;
    if(down.length){let num=0,den=0;down.forEach((x,i)=>{const w=Math.pow(.65,down.length-1-i);num+=x.mbps*w;den+=w;});speed=num/den;}
    const extra=r.supplement&&fresh(r.supplement,t,net.known?6*H:2*H)?r.supplement:null;
    const deep=extra?.downloads?.find(x=>x.source==="Cloudflare"&&x.ok);
    const q={status:"样本不足",score:null,baseScore:null,delay,speed,deepSpeed:deep?.mbps??null,deepBytes:deep?.bytes??null,secondary:extra?.downloads?.find(x=>x.source==="CacheFly")||null,services:extra?.services||[],success,deviation,samples:samples.length,last:latest.at,lastError:latest.error||null,lastErrorKind:latest.errorKind||null};
    if(latest.ok===0){q.status=String(latest.error||"").includes("回调超时")?"回调超时·待复核":"最近连接失败";return q;}
    if(!latest.mbps||speed==null||delay==null){q.status="待有效下载";return q;}
    q.baseScore=scoreFor(speed,delay,success,deviation);
    // A successful larger transfer is measured end-to-end, not a claimed raw link
    // bandwidth. Match equal-size, recent deep samples before using them to switch.
    q.deepComparable=!!(deep&&extra.baseAt&&fresh({at:extra.baseAt},t,net.known?3*H:H));
    q.speedEstimate=q.deepComparable ? .4*speed+.6*deep.mbps : speed;
    q.score=scoreFor(q.speedEstimate,delay,success,deviation);
    q.status=latest.ok<latest.attempts?"部分失败":(!net.known||down.length<2||deviation==null?"初步":"已复测");
    return q;
  }
  function retryInfo(r){
    if(!r||!Array.isArray(r.samples)||!r.samples.length)return {failures:0,retryAt:0};
    let failures=0;
    for(let i=r.samples.length-1;i>=0;i--){
      const x=r.samples[i];
      if(x.mbps!=null||!x.error)break;
      failures++;
    }
    return {failures,retryAt:failures?r.lastAttempt+Math.min(6,2**Math.min(3,failures-1))*H:0};
  }
  function queue(groups,s,net,manual=false,automatic=false){
    const valid=groups.filter(g=>g.nodes.length);
    if(!valid.length)return [];
    const current=unique(valid.filter(g=>g.nodes.includes(g.selected)).map(g=>g.selected));
    // Round-robin group ordering across batches; at least one oldest candidate per group.
    const offset=(s.cursor||0)%valid.length;
    const ordered=valid.slice(offset).concat(valid.slice(0,offset));
    const oldest=g=>g.nodes.slice().sort((a,b)=>(getRecord(s,net,a)?.lastAttempt||0)-(getRecord(s,net,b)?.lastAttempt||0)||a.localeCompare(b));
    const lists=ordered.map(oldest);
    const urgent=ordered.filter(g=>g.nodes.includes(g.selected)).map(g=>g.selected).filter(x=>current.includes(x)&&(!getRecord(s,net,x)||now()-getRecord(s,net,x).lastAttempt>=H));
    const unseen=unique(lists.flat().filter(x=>!getRecord(s,net,x)));
    const first=lists.map(a=>a[0]);
    // First-time coverage takes precedence over retesting previously attempted nodes.
    const merged=unique(urgent.filter(x=>unseen.includes(x)).concat(unseen,urgent,first));
    for(let i=1;i<Math.max(...lists.map(a=>a.length));i++)for(const a of lists)if(a[i]!==undefined&&!merged.includes(a[i]))merged.push(a[i]);
    const untested=merged.filter(x=>!getRecord(s,net,x));
    const normal=merged.filter(x=>getRecord(s,net,x)&&!retryInfo(getRecord(s,net,x)).failures);
    const retry=merged.filter(x=>{const r=retryInfo(getRecord(s,net,x));return r.failures&&(manual||r.retryAt<=now());})
      .sort((a,b)=>(getRecord(s,net,a).lastAttempt-getRecord(s,net,b).lastAttempt));
    // Leave a slot for eligible recovery probes while testing healthy nodes first.
    const candidates=unique(untested.concat(normal.slice(0,BATCH-1),retry,normal.slice(BATCH-1))).filter(n=>!faultActive(s,net,n)||current.includes(n));
    if(!automatic||manual)return candidates;
    // Back off repeated downloads only after three fully successful, similar samples.
    const due=candidates.filter(n=>{
      const rec=getRecord(s,net,n),samples=rec?.samples?.slice(-3)||[];
      const speeds=samples.map(x=>x.mbps);
      const stable=samples.length===3&&samples.every(x=>fresh(x,now(),4*H)&&x.ok===x.attempts&&x.attempts>=3&&Number.isFinite(x.mbps)&&x.mbps>0)&&Math.max(...speeds)<=1.3*Math.min(...speeds);
      return !stable||now()-rec.lastAttempt>=(current.includes(n)?H:2*H);
    });
    // Compare a due challenger with its current node in the same batch if possible.
    const comparison=unique(valid.filter(g=>g.nodes.some(n=>n!==g.selected&&due.includes(n))).map(g=>g.selected)).filter(n=>candidates.includes(n));
    return unique(untested.filter(n=>candidates.includes(n)).concat(comparison,due));
  }
  function reserve(s,opts,run,bytes,token){
    verifyLease(token);
    if(day(now())!==s.day||s.charged+bytes>opts.budget||run.charged+bytes>(run.limit??RUN_BYTES))return false;
    if(run.health&&s.recoveryCharged+bytes>recoveryReserve(opts))return false;
    s.charged+=bytes;run.charged+=bytes;if(run.health)s.recoveryCharged+=bytes;save(s);return true;
  }
  function classifyError(e){
    // Allowlisted labels only; callbacks can include URLs, addresses or credentials.
    const value=typeof e==="object"&&e? [e.code,e.name,e.message,e.localizedDescription].filter(x=>typeof x==="string"||typeof x==="number").join(" "):String(e??"");
    if(/certificate|cert verify|证书|(?:^|\D)-120[1-6](?:\D|$)/i.test(value))return ["certificate","TLS 证书校验失败"];
    if(/TLS|SSL|handshake|握手|(?:^|\D)-1200(?:\D|$)/i.test(value))return ["tls","TLS 握手失败"];
    if(/DNS|resolve|host not found|could not find host|域名解析|(?:^|\D)-100[36](?:\D|$)/i.test(value))return ["dns","DNS 解析失败"];
    if(/timed? ?out|timeout|超时|(?:^|\D)-1001(?:\D|$)/i.test(value))return ["timeout","连接超时"];
    if(/not connected|network.*(?:down|unreachable)|网络不可用|(?:^|\D)-1009(?:\D|$)/i.test(value))return ["network","网络不可用"];
    if(/connection|connect|socket|TCP|连接|(?:^|\D)-100[45](?:\D|$)/i.test(value))return ["connection","连接失败"];
    return ["unknown","连接异常（原因未明）"];
  }
  async function request(node,url,method,bytes,s,opts,run,token,trace=false) {
    // Reserve requested payload plus a conservative per-request allowance.
    // This is an estimate, not a physical transport-layer byte counter.
    if(quietStop(opts,run))return {skipped:true};
    if(run.net&&!sameNetwork(run.net)){run.stop=true;run.stopReason="网络环境变化";return {skipped:true};}
    const allowance=bytes+(run.health?HEALTH_COST:16000);
    if(!reserve(s,opts,run,allowance,token))return {skipped:true};
    const start=now();
    const timeout=method==="head"||trace?5000:15000;
    const options={url,node,timeout,"binary-mode":!trace,"auto-redirect":false,"auto-cookie":false,insecure:false,headers:{"Cache-Control":"no-cache, no-store","Pragma":"no-cache","Accept-Encoding":"identity"}};
    const r=await callbackCall(cb=>api.request(method,options,(err,res,data)=>cb({err,res,data})),timeout+4000);
    const elapsed=Math.max(1,now()-start);
    let n=0;
    if(r.data&&typeof r.data.byteLength==="number")n=r.data.byteLength;
    else if(typeof r.data==="string")n=r.data.length;
    if(!Number.isSafeInteger(n)||n<0)n=0;
    // Unexpected oversized responses are charged retrospectively, then halt the run.
    if(n>bytes){const extra=Math.max(0,n-allowance);s.charged+=extra;run.charged+=extra;if(run.health)s.recoveryCharged+=extra;}
    s.actual+=n;run.actual+=n;verifyLease(token);save(s);
    if(r.watchdog){run.stop=true;return {ok:false,error:"回调超时，停止本批",errorKind:"watchdog",elapsed,n};}
    if(n>allowance){run.stop=true;return {ok:false,error:"响应超过预期，停止本批",errorKind:"oversize",elapsed,n};}
    if(r.error||r.err||!r.res){
      const [errorKind,error]=classifyError(r.err||r.error);
      return {ok:false,error,errorKind,elapsed,n};
    }
    const status=Number(r.res.status??r.res.statusCode);
    const headers=r.res.headers||{};
    const header=name=>{const k=Object.keys(headers).find(x=>x.toLowerCase()===name);return k?String(headers[k]):"";};
    if(trace){
      // Raw IP lives only in this request result and an in-memory map for this run.
      const body=typeof r.data==="string"&&n<=4096?r.data:"";
      const ip=(body.match(/^ip=([0-9a-fA-F:.]{3,45})\s*$/m)||[])[1];
      const colo=(body.match(/^colo=([A-Z]{3})\s*$/m)||[])[1]||null;
      return {ok:status===200&&!!ip,status,elapsed,n,ip:ip||null,colo};
    }
    return {ok:true,status,elapsed,n,contentType:header("content-type"),encoding:header("content-encoding"),binary:r.data!=null&&typeof r.data!=="string"&&typeof r.data.byteLength==="number"};
  }
  async function probe(node,s,opts,run,token){
    const p={at:now(),lat:[],ok:0,attempts:0,mbps:null,bytes:0,error:null,errorKind:null,targets:[]};
    const can=()=>!run.stop&&now()-run.start<RUN_MS-20000;
    for(const [url,status] of [["https://www.gstatic.com/generate_204",204],["https://www.apple.com/library/test/success.html",200]]){
      if(!can())break;
      const r=await request(node,url,"head",0,s,opts,run,token);
      if(r.skipped)break;
      p.attempts++;
      const pass=r.ok&&r.status===status;
      p.targets.push({target:status===204?"Google":"Apple",ok:pass,status:r.status||null,ms:r.elapsed,errorKind:pass?null:(r.errorKind||"http")});
      if(pass){p.ok++;p.lat.push(r.elapsed);}else {p.error=r.error||"轻量目标状态异常";p.errorKind=r.errorKind||"http";}
    }
    // Even when both light targets fail, try the independent download target
    // to distinguish target-specific failures from a dead route.
    for(const bytes of [2*MB]){
      if(!can())break;
      const r=await request(node,"https://speed.cloudflare.com/__down?bytes="+bytes+"&rr="+String(now()),"get",bytes,s,opts,run,token);
      if(r.skipped)break;
      p.attempts++;
      const pass=r.ok&&r.status===200&&r.binary&&r.n===bytes&&!/html|json|text\/plain/i.test(r.contentType)&&(!r.encoding||r.encoding==="identity");
      p.targets.push({target:"Cloudflare",ok:pass,status:r.status||null,ms:r.elapsed,bytes:r.n,expected:bytes,errorKind:pass?null:(r.errorKind||"response")});
      if(!pass){p.error=r.error||"下载响应校验失败";p.errorKind=r.errorKind||"response";break;}
      p.ok++;p.bytes+=r.n;p.mbps=8*r.n/(r.elapsed*1000);
      if(r.elapsed>=300||bytes===5*MB)break;
    }
    p.at=now();
    return p;
  }
  // Larger transfers supplement, but never replace, the common 2 MB samples.
  async function supplement(node,s,net,opts,run,token){
    const rec=getRecord(s,net,node),latest=run.samples.find(x=>x.node===node)?.sample;
    if(!rec||!latest||latest.mbps==null||run.stop)return;
    const info={at:now(),baseAt:latest.at,downloads:[],services:[]};
    const remaining=()=>Math.min(opts.budget-s.charged,(run.limit??RUN_BYTES)-run.charged);
    const valid=(r,sizes)=>r.ok&&r.status===200&&r.binary&&sizes.includes(r.n)&&!["html","json","text/plain"].some(x=>String(r.contentType||"").toLowerCase().includes(x))&&(!r.encoding||r.encoding==="identity");
    const desired=latest.mbps>=15?10*MB:5*MB;
    const size=remaining()>=desired+1100000?desired:remaining()>=5*MB+1100000?5*MB:0;
    if(latest.mbps>=2&&size&&now()-run.start<RUN_MS-30000){
      const r=await request(node,"https://speed.cloudflare.com/__down?bytes="+size+"&rr="+now(),"get",size,s,opts,run,token);
      const ok=valid(r,[size]);
      if(!r.skipped)info.downloads.push({source:"Cloudflare",bytes:size,ok,mbps:ok?8*r.n/(r.elapsed*1000):null,ms:r.elapsed,errorKind:ok?null:(r.errorKind||"response")});
    }
    if(!run.stop&&remaining()>=1048576+16000&&now()-run.start<RUN_MS-25000){
      const r=await request(node,"https://cachefly.cachefly.net/1mb.test","get",1048576,s,opts,run,token);
      const ok=valid(r,[1000000,1048576]);
      if(!r.skipped)info.downloads.push({source:"CacheFly",bytes:r.n,ok,mbps:ok?8*r.n/(r.elapsed*1000):null,ms:r.elapsed});
    }
    for(const [name,url] of [["YouTube","https://www.youtube.com/generate_204"],["OpenAI","https://api.openai.com/v1/models"]]){
      if(run.stop||remaining()<16000||now()-run.start>RUN_MS-20000)break;
      const r=await request(node,url,"head",0,s,opts,run,token);
      if(!r.skipped)info.services.push({name,responded:!!r.ok,status:r.status||null,ms:r.elapsed||null});
    }
    if(info.downloads.length||info.services.length){
      // A service-only check must not erase an otherwise fresh large-file sample.
      const old=rec.supplement,oldDeep=old?.downloads?.find(x=>x.source==="Cloudflare");
      const stored=!info.downloads.some(x=>x.source==="Cloudflare")&&oldDeep&&old?.baseAt
        ? {...info,baseAt:old.baseAt,downloads:[oldDeep,...info.downloads]}:info;
      rec.supplement=stored;run.supplements.push({node,...info});save(s);
    }
  }
  // Optional, paced health checks: two separate rounds and a viable same-group backup.
  async function recover(groups,s,net,opts,token,force=false){
    const start=now(),run={start,net,health:true,limit:HEALTH_BYTES,charged:0,actual:0,stop:false,stopReason:null};
    const eligible=groups.filter(g=>g.autoEligible&&!g.error&&g.nodes.includes(g.selected)&&inScope(opts,g.name));
    const targets=[["Google","https://www.gstatic.com/generate_204",204],["Apple","https://www.apple.com/library/test/success.html",200]];
    const cache=new Map(),decisions=[],observed=new Map();
    const key=n=>recKey(net,n);
    if(!s.healthFaults||typeof s.healthFaults!=="object"||Array.isArray(s.healthFaults))s.healthFaults={};
    if(!s.recoveryAttempts||typeof s.recoveryAttempts!=="object"||Array.isArray(s.recoveryAttempts))s.recoveryAttempts={};
    for(const k of Object.keys(s.healthFaults))if(s.healthFaults[k]<=now())delete s.healthFaults[k];
    for(const k of Object.keys(s.recoveryAttempts))if(s.recoveryAttempts[k]<=now())delete s.recoveryAttempts[k];
    if(!s.healthSuspects||typeof s.healthSuspects!=="object"||Array.isArray(s.healthSuspects))s.healthSuspects={};
    for(const k of Object.keys(s.healthSuspects))if(start-(s.healthSuspects[k]?.at||0)>20*60000)delete s.healthSuspects[k];
    const left=Math.max(0,Math.min(opts.budget-s.charged,recoveryReserve(opts)-s.recoveryCharged));
    const current=unique(eligible.map(g=>g.selected));
    // Keep a share for emergency confirmation, and pace low-budget configurations.
    const need=Math.max(1,current.length)*HEALTH_COST;
    const interval=Math.max(5*60000,Math.ceil(Math.max(1,activeMinutes(opts,start))*60000*need/Math.max(1,left*.8)));
    const last=s.healthCheck||{};
    if(!force&&last.net===net.key&&start-last.at<interval-1000){
      return {status:"paced",chargedMB:0,decisions:[],checks:[],stop:false,intervalMs:interval};
    }
    const can=()=>!run.stop&&!quietStop(opts,run)&&sameNetwork(net)&&now()-start<HEALTH_MS-10000;
    async function check(node,both=false){
      let checks=cache.get(node);if(!checks){checks=[];cache.set(node,checks);}
      for(let i=checks.length;i<targets.length;i++){
        if(!both&&checks.some(x=>x.ok))break;
        if(!can())break;
        const [name,url,status]=targets[i],r=await request(node,url,"head",0,s,opts,run,token);
        if(r.skipped)break;
        checks.push({target:name,ok:r.ok&&r.status===status,status:r.status||null,ms:r.elapsed||null,transportFailure:["connection","timeout","network"].includes(r.errorKind),errorKind:r.errorKind||null,error:r.error||null});
      }
      const good=checks.filter(x=>x.ok).length;
      // Unexpected HTTP responses or missing callbacks are not proof that the path is dead.
      return {good,failed:checks.length===2&&checks.every(x=>x.transportFailure),confirmed:checks.length===2&&good===2};
    }
    for(const g of eligible){
      if(!can())break;
      const from=g.selected,base={group:g.name,from,to:null};
      const live=await check(from);
      if(live.good){delete s.healthFaults[key(from)];delete s.healthSuspects[key(from)];decisions.push({...base,reason:"healthy"});continue;}
      if(!live.failed){delete s.healthSuspects[key(from)];decisions.push({...base,reason:"health_unconfirmed"});continue;}
      if(g.nodes.length<2){decisions.push({...base,reason:"no_backup"});continue;}
      if(!observed.has(from)){
        const prior=s.healthSuspects[key(from)],confirmed=prior&&start-prior.at>=3*60000&&start-prior.at<=20*60000;
        observed.set(from,!!confirmed);
        if(!prior||confirmed||start-prior.at>20*60000)s.healthSuspects[key(from)]={at:start};
      }
      if(!observed.get(from)){decisions.push({...base,reason:"awaiting_health_confirmation"});continue;}
      const holdKey=JSON.stringify([net.key,g.name]),hold=s.control?.[holdKey];
      if(hold&&hold.observed!==from){
        s.control[holdKey]={...hold,observed:from,holdUntil:start+2*H,pending:null};
        save(s);decisions.push({...base,reason:"manual_hold"});continue;
      }
      if(hold&&hold.holdUntil>start){decisions.push({...base,reason:"manual_hold"});continue;}
      s.healthFaults[key(from)]=now()+30*60000;save(s);
      const ordered=g.nodes.filter(n=>n!==from).sort((a,b)=>
        (quality(getRecord(s,net,b),net,now()).score??-1)-(quality(getRecord(s,net,a),net,now()).score??-1)||a.localeCompare(b));
      let target=null;
      for(const candidate of ordered){
        if(!can())break;
        const q=await check(candidate,true);
        if(q.confirmed){target=candidate;delete s.healthFaults[key(candidate)];break;}
        if(q.failed)s.healthFaults[key(candidate)]=now()+30*60000;
      }
      if(!target){decisions.push({...base,reason:"no_available_backup"});continue;}
      const controlKey=JSON.stringify([net.key,g.name]);
      if(s.recoveryAttempts[controlKey]>now()){decisions.push({...base,reason:"recovery_write_hold"});continue;}
      if(!can())break;
      verifyLease(token);
      const latest=await discover(config(),{...opts,groups:[g.name]},{});
      if(!can()||latest.length!==1||latest[0].error||!latest[0].autoEligible||latest[0].selected!==from||latest[0].selectedRaw!==g.selectedRaw||!latest[0].nodes.includes(target)||!latest[0].nodes.includes(from)){
        decisions.push({...base,reason:"preflight_changed"});continue;
      }
      if(typeof api.setSelected!=="function"){decisions.push({...base,reason:"selection_api_unavailable"});continue;}
      s.recoveryAttempts[controlKey]=now()+5*60000;save(s);
      verifyLease(token);
      if(!can())break;
      let accepted=false,actual=from;
      try{accepted=api.setSelected(g.name,target)===true;actual=resolveNode(api.selected(g.name),latest[0].nodes).node;}catch(_){}
      const switched=accepted&&actual===target;
      if(!s.control||typeof s.control!=="object"||Array.isArray(s.control))s.control={};
      if(switched){
        g.selected=actual;g.selectedRaw=api.selected(g.name);g.selectionMatch=resolveNode(g.selectedRaw,g.nodes).match;
        s.control[controlKey]={observed:actual,holdUntil:0,lastSwitch:now(),pending:null};
        delete s.recoveryAttempts[controlKey];delete s.healthSuspects[key(from)];
      }else s.control[controlKey]={observed:actual,holdUntil:now()+2*H,lastSwitch:0,pending:null};
      save(s);decisions.push({...base,to:target,actual,accepted,switched,reason:switched?"recovered":"switch_not_confirmed"});
    }
    const checks=Array.from(cache,([node,results])=>({node,results}));
    for(const k of Object.keys(s.healthSuspects).slice(0,Math.max(0,Object.keys(s.healthSuspects).length-600)))delete s.healthSuspects[k];
    if(checks.length)s.healthCheck={at:start,net:net.key,signature:JSON.stringify(unique(eligible.map(g=>g.selected)).sort())};
    for(const k of Object.keys(s.healthFaults).slice(0,Math.max(0,Object.keys(s.healthFaults).length-600)))delete s.healthFaults[k];
    for(const k of Object.keys(s.recoveryAttempts).slice(0,Math.max(0,Object.keys(s.recoveryAttempts).length-300)))delete s.recoveryAttempts[k];
    save(s);
    const changes=decisions.filter(d=>d.switched);
    if(opts.notify&&changes.length&&typeof api.notify==="function")try{api.notify("线路已恢复",changes.map(d=>d.group+"："+d.to).join("\n"));}catch(_){}
    return {status:run.stop?"interrupted":changes.length?"recovered":decisions.some(d=>d.reason!=="healthy")?"attention":checks.length?"checked":"skipped",chargedMB:run.charged/MB,decisions,checks,stop:run.stop,stopReason:run.stopReason,intervalMs:interval};
  }
  const faultActive=(s,net,node)=>(s.healthFaults?.[recKey(net,node)]||0)>now();
  // Decision engine: pure scoring and selection; never mutates Loon configuration.
  function choose(g,s,net,run,opts,control,t){
    const current=g.selected;
    const result=(reason,extra={})=>({group:g.name,from:current,to:null,reason,...extra});
    if(!opts.autoSelect||!inScope(opts,g.name))return result("observe_only");
    if(!g.autoEligible)return result("unsafe_group_membership");
    if(g.error||!g.nodes.includes(current))return result("selection_not_in_candidates");
    if(!net.known&&!net.baseKey)return result("network_identity_unknown");
    if(g.nodes.length===1)return result("single_node");
    if(!control||typeof control!=="object")return result("initial_baseline");
    if(control.observed!==current)return result("external_selection_hold");
    if(t<(control.holdUntil||0))return result("manual_hold");
    const currentRec=getRecord(s,net,current),cq=quality(currentRec,net,t);
    const thisCurrent=run.samples.find(x=>x.node===current)?.sample;
    // Quality selection never acts as a hidden fallback when the health toggle is off.
    // Match large-file sample sizes, otherwise compare the common 2 MB baseline.
    function comparison(q){
      const matched=q.deepComparable&&cq.deepComparable&&q.deepBytes===cq.deepBytes;
      return {speed:matched?q.speedEstimate:q.speed,score:matched?q.score:q.baseScore,
        currentSpeed:matched?cq.speedEstimate:cq.speed,currentScore:matched?cq.score:cq.baseScore,matched};
    }
    const eligible=g.nodes.filter(x=>x!==current&&!faultActive(s,net,x)).map(node=>({node,q:quality(getRecord(s,net,node),net,t),record:getRecord(s,net,node)}))
      .filter(x=>x.q.score!=null&&x.q.samples>=2&&x.q.success>=80&&x.record&&t-x.record.lastDownload<=H&&x.record.samples.filter(y=>Number.isFinite(y.mbps)&&fresh(y,t,net.known?24*H:2*H)).length>=2)
      .sort((a,b)=>(comparison(b.q).score??-1)-(comparison(a.q).score??-1));
    const best=eligible.find(x=>run.samples.some(y=>y.node===x.node&&y.sample.mbps!=null&&!String(y.sample.error||"").includes("回调超时")));
    if(!best)return result("no_fresh_confirmed_candidate");
    if(t-(control.lastSwitch||0)<30*60000)return result("switch_cooldown");
    if(cq.score==null||cq.samples<2||!thisCurrent||thisCurrent.mbps==null)return result("current_not_comparable");
    const pair=comparison(best.q),gain=pair.score-pair.currentScore,ratio=pair.speed/pair.currentSpeed;
    // Throughput is the main selection criterion, including above 50 Mbps.
    // A smaller improvement must also improve the joint score.
    const significant=net.known?(ratio>=1.35||(ratio>=1.20&&gain>=3)||(ratio>=.95&&gain>=6)):(ratio>=1.5||(ratio>=1.35&&gain>=5));
    if(!significant)return result("no_material_gain",{gain});
    const sampleAt=best.record.lastDownload;
    const prior=control.pending;
    if(!prior||prior.node!==best.node||prior.sampleAt===sampleAt||prior.current!==current||t-prior.sampleAt>(net.known?3*H:2*H))return result("awaiting_confirmation",{candidate:best.node,gain,sampleAt});
    return result("confirmed_improvement",{to:best.node,gain,speedRatio:ratio,matchedDeep:pair.matched,score:pair.score,previousScore:pair.currentScore});
  }
  async function manage(groups,s,net,run,opts,token){
    if(!s.control||typeof s.control!=="object"||Array.isArray(s.control))s.control={};
    const decisions=[];
    for(const g of groups){
      if(quietStop(opts,run)){decisions.push({group:g.name,from:g.selected,to:null,reason:"quiet_hours"});continue;}
      const key=JSON.stringify([net.key,g.name]);
      const old=own(s.control,key)?s.control[key]:null;
      const signature=JSON.stringify(g.nodes.slice().sort());
      const membershipChanged=!!old&&old.membership!==signature;
      const state=old?{...old,membership:signature}:{observed:g.selected,holdUntil:0,lastSwitch:0,pending:null,membership:signature};
      if(membershipChanged)state.pending=null;
      const t=now();
      let d;
      try{
        d=choose(g,s,net,run,opts,membershipChanged?null:old,t);
        if(d.reason==="external_selection_hold"){state.holdUntil=t+2*H;state.pending=null;}
        if(d.reason==="awaiting_confirmation")state.pending={node:d.candidate,current:g.selected,sampleAt:d.sampleAt};
        else if(!["confirmed_improvement","confirmed_failure","no_fresh_confirmed_candidate","current_not_comparable"].includes(d.reason))state.pending=null;
        if(state.pending&&t-state.pending.sampleAt>3*H)state.pending=null;
        if(d.to){
          verifyLease(token);
          // Read exact live membership and selection before writing.
          const latest=await discover(config(),{...opts,groups:[g.name]},{});
          if(quietStop(opts,run)){
            d={...d,reason:"quiet_hours",to:null};state.pending=null;
          }else if(!sameNetwork(net)||latest.length!==1||latest[0].error||!latest[0].autoEligible||latest[0].selected!==g.selected||latest[0].selectedRaw!==g.selectedRaw||!latest[0].nodes.includes(d.to)||!latest[0].nodes.includes(g.selected)){
            d={...d,reason:"preflight_changed",to:null};
            state.pending=null;
          }else if(typeof api.setSelected!=="function"){
            d={...d,reason:"selection_api_unavailable",to:null};
          }else{
            verifyLease(token);
            // Persist intent before mutation. A later run detects interruption.
            state.pending=null;state.holdUntil=t+30*60000;
            s.control[key]=state;save(s);
            if(quietStop(opts,run)){
              d={...d,reason:"quiet_hours",to:null};state.holdUntil=0;s.control[key]=state;save(s);decisions.push(d);continue;
            }
            const target=d.to;
            const accepted=api.setSelected(g.name,target)===true;
            const raw=api.selected(g.name),actual=resolveNode(raw,latest[0].nodes).node;
            d={...d,accepted,actual,switched:accepted&&actual===target};
            if(d.switched){state.observed=actual;state.lastSwitch=t;state.holdUntil=0;g.selected=actual;g.selectedRaw=raw;g.selectionMatch=resolveNode(raw,g.nodes).match;}
            else {state.observed=validName(actual)?actual:g.selected;state.holdUntil=t+2*H;d.reason="switch_not_confirmed";}
          }
        }
      }catch(_){d={group:g.name,from:g.selected,to:null,reason:"decision_or_api_error"};state.pending=null;state.holdUntil=t+2*H;}
      if(!d.switched&&d.reason!=="switch_not_confirmed")state.observed=g.selected;
      s.control[key]=state;decisions.push(d);save(s);
    }
    const keys=Object.keys(s.control);for(const k of keys.slice(0,Math.max(0,keys.length-300)))delete s.control[k];
    return decisions;
  }
  function buildReport(groups,s,net,opts,run){
    return {version:VERSION,mode:opts.autoSelect?"智能选路":"观察模式",network:net.label,networkIdentified:net.known,networkSessionScoped:!!net.baseKey,
      day:s.day,budgetMB:opts.budget/MB,quotaBudgetMB:opts.quotaBudget/MB,trafficMultiplier:opts.multiplier,estimatedQuotaMB:Math.round(s.charged*opts.multiplier/MB*100)/100,recoveryBudgetMB:recoveryReserve(opts)/MB,recoveryChargedMB:(s.recoveryCharged||0)/MB,chargedMB:Math.round(s.charged/MB*100)/100,receivedMB:Math.round(s.actual/MB*100)/100,
      batch:run?{tested:run.tested,chargedMB:Math.round(run.charged/MB*100)/100,stop:run.stop,stopReason:run.stopReason||null,
        elapsedMs:now()-run.start,uniqueCandidates:unique(groups.flatMap(g=>g.nodes)).length,
        remainingThisRun:unique(groups.flatMap(g=>g.nodes)).filter(x=>!run.tested.includes(x)).length,
        samples:run.samples||[],supplements:run.supplements||[],budgetThisRunMB:Math.round((run.limit??RUN_BYTES)/MB*100)/100,egress:run.egress||[],deferred:run.deferred||[],decisions:run.decisions||[]}:null,
      groups:groups.map(g=>{const rows=g.nodes.map(node=>({node,current:node===g.selected,...quality(getRecord(s,net,node),net,now()),...retryInfo(getRecord(s,net,node))})).sort((a,b)=>(b.score??-1)-(a.score??-1)||a.node.localeCompare(b.node));
        const scored=rows.filter(r=>r.score!=null),deepAligned=scored.length>1&&scored.every(r=>r.deepComparable&&r.deepBytes===scored[0].deepBytes);
        const metric=deepAligned?"score":"baseScore";
        rows.sort((a,b)=>(b[metric]??-1)-(a[metric]??-1)||a.node.localeCompare(b.node));
        return {name:g.name,selected:g.selected,selectedRaw:g.selectedRaw||g.selected,selectionMatch:g.selectionMatch||"unknown",selectedInCandidates:g.nodes.includes(g.selected),autoEligible:g.autoEligible,count:g.nodes.length,skipped:g.skipped,error:g.error,discovery:g.discovery,ranked:scored.length,rankingBasis:deepAligned?"matched_deep":"common_2mb",rows};})};
  }
  function summary(r){
    const lines=[r.mode==="智能选路"?"自动选路已开启":"仅检测模式",`今日测速预算：${r.chargedMB} / ${r.budgetMB} MB`];
    if(r.trafficMultiplier>1)lines.push(`预计套餐扣费：${r.estimatedQuotaMB} / ${r.quotaBudgetMB} MB（${r.trafficMultiplier}倍）`);
    const reasons={observe_only:"仅检测",unsafe_group_membership:"保留原策略",selection_not_in_candidates:"请检查当前节点",network_identity_unknown:"暂不切换",single_node:"仅有一条线路",initial_baseline:"正在收集数据",external_selection_hold:"保留手动选择",manual_hold:"保留手动选择",no_fresh_confirmed_candidate:"继续观察",switch_cooldown:"保持当前线路",current_not_comparable:"继续观察",no_material_gain:"保持当前线路",awaiting_confirmation:"发现更优线路，继续确认",preflight_changed:"策略组已变化",selection_api_unavailable:"无法切换",switch_not_confirmed:"切换未成功",decision_or_api_error:"选路暂不可用",run_interrupted:"检测未完成",quiet_hours:"休眠中"};
    if(r.batch){
      lines.push(`本次检测：${r.batch.tested.length} 条线路`);
      if(r.batch.stopReason==="休眠时段")lines.push("已进入休眠时段");
      else if(r.batch.stop)lines.push("部分线路检测未完成");
    }
    for(const g of r.groups){
      lines.push("\n"+g.name);
      const current=g.rows.find(x=>x.current);
      lines.push("当前："+(g.selected||"未选择")+(current&&current.score!=null?` · ${g.rankingBasis==="matched_deep"?current.score:current.baseScore} 分 · ${format(current.speed)} Mbps`:""));
      if(current?.deepSpeed!=null)lines.push("大文件下载："+format(current.deepSpeed)+" Mbps");
      const best=g.rows.find(x=>x.score!=null);
      if(best&&best.node!==g.selected)lines.push(`推荐：${best.node} · ${g.rankingBasis==="matched_deep"?best.score:best.baseScore} 分`);
      const decision=r.batch?.decisions.find(x=>x.group===g.name);
      if(decision)lines.push(decision.switched?"已切换至更优线路":reasons[decision.reason]||"保持当前线路");
      else if(g.error||!g.selectedInCandidates)lines.push("请检查策略组设置");
      if(!g.ranked)lines.push("暂无有效测速结果");
    }
    return lines.join("\n");
  }
  async function run(args,context={}){
    const opts=options(args);
    const tag=String(context.tag||"");
    const isHealth=tag.includes("连接保障"),isNetwork=tag.includes("网络变化");
    const isReport=tag.includes("质量报告"); // backward compatibility for cached old entry
    const unified=tag.includes("一键诊断")||tag.includes("立即检测");
    if(unified||isHealth||isNetwork)context={...context,group:"",node:""};
    if((isHealth&&!recoveryOn(opts))||(isNetwork&&!opts.autoProbe))return {title:"线路优选",content:"自动检测已关闭"};
    if(!isReport&&quietAt(opts,now())){
      const report={version:VERSION,status:"quiet_hours",quietHours:{enabled:true,start:clockText(opts.quiet.start),end:clockText(opts.quiet.end)},batch:{tested:[],chargedMB:0,decisions:[],stopReason:"休眠时段"},diagnostic:{schema:3,generatedAt:new Date(now()).toISOString(),checks:{lightProbe:"not_run",downloadProbe:"not_run",policySwitch:"not_attempted"}}};
      if(!isHealth){api.log("SMART_SELECTION_DIAGNOSTIC_BEGIN");api.log(JSON.stringify(report));api.log("SMART_SELECTION_DIAGNOSTIC_END");}
      return {title:"休眠中",content:"休眠时段 "+quietLabel(opts)+"，结束后恢复自动检测。",report};
    }
    const c=config();let net=network(c);
    const token=claim();
    if(!token)return {title:"Smart Selection",content:"已有任务执行，稍后重试"};
    try{
      let s=load();
      if(!isReport){net=sessionNetwork(s,net,tag);save(s);}else if(!net.known&&s.networkSession?.base==="unknown"){net={...net,baseKey:net.key,key:"unknown-"+s.networkSession.epoch};}
      const groups=await discover(c,opts,context);
      if(isReport){const report=buildReport(groups,s,net,opts,null);api.log(JSON.stringify(report));return {title:"线路质量报告",content:summary(report),report};}
      const automatic=tag.includes("定时检测")||isNetwork||tag.includes("自动检测");
      const guardStarted=now();
      let health=null;
      if(recoveryOn(opts)&&isHealth){
        health=await recover(groups,s,net,opts,token);
        if(isHealth||isNetwork&&!opts.autoProbe||health.stop||health.status==="recovered"||health.status==="attention"){
          const report={version:VERSION,mode:"连接保障",network:net.label,day:s.day,budgetMB:opts.budget/MB,quotaBudgetMB:opts.quotaBudget/MB,trafficMultiplier:opts.multiplier,estimatedQuotaMB:s.charged*opts.multiplier/MB,chargedMB:s.charged/MB,recoveryBudgetMB:recoveryReserve(opts)/MB,recoveryChargedMB:s.recoveryCharged/MB,health};
          api.log("SMART_SELECTION_HEALTH "+JSON.stringify(report));
          const restored=health.decisions.filter(d=>d.switched);
          const content=restored.length?restored.map(d=>d.group+"："+d.to).join("\n"):health.status==="attention"?"部分线路暂未恢复":health.status==="interrupted"?"检测未完成":health.status==="paced"?"连接保障已启用":"连接检查完成";
          return {title:restored.length?"线路已恢复":"连接保障",content,report};
        }
      }
      const cap=qualityCap(opts,s),probeOpts={...opts,budget:cap};
      const plan=budgetPlan(probeOpts,s,now(),automatic);
      const run={start:now(),net,limit:plan.limit,charged:0,actual:0,tested:[],samples:[],supplements:[],egress:[],deferred:[],decisions:[],stop:false,stopReason:null};
      const candidates=queue(groups,s,net,unified,automatic);
      const decided=new Set();
      async function checkpoint(final=false){
        if(quietStop(opts,run)||run.stop||!sameNetwork(net))return;
        const tested=new Map(run.samples.map(x=>[x.node,x.sample]));
        const ready=groups.filter(g=>!decided.has(g.name)&&(final||(
          opts.autoSelect&&inScope(opts,g.name)&&g.autoEligible&&
          tested.has(g.selected)&&g.nodes.some(n=>n!==g.selected&&tested.get(n)?.mbps!=null)
        )));
        if(!ready.length)return;
        const results=await manage(ready,s,net,run,opts,token);
        for(const d of results){decided.add(d.group);run.decisions.push(d);}
      }
      run.deferred=unique(groups.flatMap(g=>g.nodes)).filter(x=>!candidates.includes(x)).map(node=>{const retry=retryInfo(getRecord(s,net,node));return {node,...retry,reason:retry.failures?"failure_backoff":"not_due_or_health_hold"};});
      // Manual diagnostic: inspect reachable nodes' observed egress after core probes.
      // Alias labels are local to this run; no raw IP or IP hash is logged or persisted.
      const aliases=new Map();
      async function observeEgress(){
        if(!unified||quietStop(opts,run)||run.stop||health&&now()-guardStarted>=40000)return;
        for(const item of run.samples.filter(x=>x.sample.ok>0&&!run.egress.some(e=>e.node===x.node))){
          if(run.stop||now()-run.start>RUN_MS-20000||!sameNetwork(net))break;
          const r=await request(item.node,"https://speed.cloudflare.com/cdn-cgi/trace","get",4096,s,probeOpts,run,token,true);
          if(r.skipped)break;
          if(r.ok){
            if(!aliases.has(r.ip))aliases.set(r.ip,"E"+(aliases.size+1));
            run.egress.push({node:item.node,status:"observed",alias:aliases.get(r.ip),colo:r.colo,ms:r.elapsed});
          }else run.egress.push({node:item.node,status:"unverified",error:r.error||"出口响应无法校验"});
        }
      }
      for(const node of candidates){
        if(quietStop(opts,run))break;
        if(health&&now()-guardStarted>=40000){run.stopReason="连接保障优先";break;}
        if(retryInfo(getRecord(s,net,node)).failures){
          await checkpoint();
          await observeEgress();
        }
        if(run.stop){run.stopReason=run.stopReason||"请求异常，提前结束";break;}
        if((plan.deepTurn||tag.includes("立即检测"))&&run.tested.length>=2&&run.samples.filter(x=>x.sample.mbps!=null).length>=2&&run.limit-run.charged>=6.1*MB&&run.limit-run.charged<8.2*MB){run.stopReason="安排大文件测速";break;}
        if(run.tested.length>=BATCH){run.stopReason="达到单轮节点上限";break;}
        if(now()-run.start>RUN_MS-20000){run.stopReason="达到单轮时间上限";break;}
        if(s.charged+2*MB+48000>probeOpts.budget){run.stopReason="当日剩余预算不足";break;}
        if(run.charged+2*MB+48000>run.limit){run.stopReason="达到单轮流量上限";break;}
        // Abort if identified Wi-Fi changes during a batch.
        if(!sameNetwork(net)){run.stop=true;run.stopReason="网络环境变化";break;}
        const sample=await probe(node,s,probeOpts,run,token);
        if(sample.attempts){if(!["休眠时段","网络环境变化"].includes(run.stopReason)||sample.attempts>=3)record(s,net,node,sample);run.tested.push(node);run.samples.push({node,sample});api.log(JSON.stringify({node,sample}));save(s);}
      }
      await checkpoint(true);
      if(!run.stop&&(!health||now()-guardStarted<25000)&&(tag.includes("立即检测")||automatic)&&!quietStop(opts,run)){
        const eligible=run.samples.filter(x=>x.sample.mbps!=null).sort((a,b)=>
          (getRecord(s,net,a.node)?.supplement?.at||0)-(getRecord(s,net,b.node)?.supplement?.at||0)||Math.max(b.sample.mbps,median(b.sample.lat)/20)-Math.max(a.sample.mbps,median(a.sample.lat)/20));
        if(eligible.length)await supplement(eligible[0].node,s,net,opts,run,token);
      }
      await observeEgress();
      for(const g of groups.filter(x=>!decided.has(x.name))){
        const reason=!opts.autoSelect||!inScope(opts,g.name)?"observe_only":!g.autoEligible?"unsafe_group_membership":g.error||!g.nodes.includes(g.selected)?"selection_not_in_candidates":run.stopReason==="休眠时段"?"quiet_hours":"run_interrupted";
        run.decisions.push({group:g.name,from:g.selected,to:null,reason});
      }
      if(opts.notify&&typeof api.notify==="function"){
        const changes=run.decisions.filter(x=>x.switched);
        if(changes.length)try{api.notify("Smart Selection",changes.map(x=>x.group+": "+x.to).join("\n"));}catch(_){}
      }
      s.cursor=(s.cursor||0)+1;prune(s);s.last=now();save(s);
      if(!run.stopReason)run.stopReason=run.stop?"请求异常，提前结束":candidates.length===0?(run.deferred.length?"候选节点暂不需要复测":"没有可测速节点"):"本轮候选检测完成";
      const report=buildReport(groups,s,net,opts,run);
      if(health)report.health=health;
      report.diagnostic={schema:6,settings:{quietHours:{enabled:opts.quiet.enabled,start:clockText(opts.quiet.start),end:clockText(opts.quiet.end)},autoSelect:opts.autoSelect,autoRecovery:opts.autoRecovery,scopeMode:opts.managed.length?"specified":"all",managedGroups:opts.managed,matchedManagedGroups:opts.autoSelect?groups.filter(g=>inScope(opts,g.name)&&g.autoEligible).map(g=>g.name):[],groupTypeVerification:"not_exposed_by_documented_api"},generatedAt:new Date(now()).toISOString(),scope:unified?"all_configured_groups":"configured_scope",checks:{
        groupDiscovery:groups.length>0&&groups.every(g=>!g.error)?"pass":groups.some(g=>!g.error)?"partial":"fail",
        selectedRead:groups.every(g=>g.selected)?"pass":"partial",
        selectedMembership:groups.every(g=>g.selected&&g.nodes.includes(g.selected))?"pass":"mismatch_or_unknown",
        lightProbe:run.samples.some(x=>x.sample.lat.length)?"pass":run.samples.length?"no_success":"not_run",
        downloadProbe:run.samples.some(x=>x.sample.mbps!=null)?"pass":run.samples.length?"no_valid_download":"not_run",
        sharedBudget:s.charged<=opts.budget?"within_limit":"over_estimate",
        ranking:report.groups.some(g=>g.ranked>0)?"available":"not_available",
        egressVerification:new Set(run.egress.filter(x=>x.status==="observed").map(x=>x.alias)).size>1?"distinct_egress_observed":run.egress.some(x=>x.status==="observed")?"single_egress_observed":"not_verified",policySwitch:run.decisions.some(x=>x.switched)?"confirmed":run.decisions.some(x=>x.accepted!==undefined)?"attempted_unconfirmed":"not_attempted"}};
      api.log("SMART_SELECTION_DIAGNOSTIC_BEGIN");
      api.log(JSON.stringify(report));
      api.log("SMART_SELECTION_DIAGNOSTIC_END");
      return {title:run.stopReason==="休眠时段"?"休眠中":"线路优选",content:summary(report),report};
    }finally{release(token);}
  }
  return {run,quality,queue,options,network,newState,buildReport,choose,quietAt,resolveNode,budgetPlan,recoveryReserve,qualityCap,classifyError,scoreFor};
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = createSmartSelection;
} else {
  const api = {
    now: Date.now, random: Math.random,
    config: () => $config.getConfig(),
    members: (name, cb) => $config.getSubPolicies(name, cb),
    selected: name => $config.getSelectedPolicy(name),
    setSelected: (name,node) => $config.setSelectPolicy(name,node),
    notify: (title,body) => $notification.post(title,"",body),
    read: key => $persistentStore.read(key),
    write: (key, value) => $persistentStore.write(value, key),
    request: (method, opts, cb) => $httpClient[method](opts, cb),
    timer: (cb, ms) => setTimeout(cb, ms),
    clear: id => { if (typeof clearTimeout === "function") clearTimeout(id); },
    log: text => console.log(text)
  };
  const params = typeof $environment !== "undefined" && $environment ? ($environment.params || {}) : {};
  const args = typeof $argument !== "undefined" ? $argument : {};
  const tag = typeof $script !== "undefined" && $script ? $script.name : "";
  const node = typeof params.node === "string" ? params.node : (params.nodeInfo && typeof params.nodeInfo.name === "string" ? params.nodeInfo.name : "");
  createSmartSelection(api).run(args, { tag, group: typeof params.policyGroup === "string" ? params.policyGroup : "", node })
    .then(result => { $done({title:result.title, content:result.content}); })
    .catch(error => { console.log("Smart Selection: " + String(error.message || error)); $done({title:"暂时无法检测",content:String(error.message || error)}); });
}
