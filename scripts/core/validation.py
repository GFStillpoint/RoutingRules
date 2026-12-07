"""Policy, projection and continuity checks. History is evidence, not policy."""
from core.coverage import Index
from core.models import Rule
from exporters import loon,singbox

CLIENTS={"loon":loon,"singbox":singbox}

def validate(records,config,policy,previous=None,candidate=False,assignments=None,intended=None):
    errors=[]; warnings=[]; probes=[]; conflicts=[]; continuity={}
    ranks={c:i for i,tier in enumerate(policy["tiers"]) for c in tier}
    for c,minimum in config["minimum_counts"].items():
        if len(records[c])<minimum: errors.append(f"{c}: below minimum {minimum}")
    if intended is not None:
        indices={c:Index(rs) for c,rs in records.items()}
        for c,rs in intended.items():
            for r in rs:
                if not any(idx.covers(r) for k,idx in indices.items() if k==c or ranks[k]<ranks[c]):
                    errors.append(f"Unexplained processing loss: {c} {r}")
    for fmt in policy.get("client_formats",["loon"]):
        module=CLIENTS[fmt]
        projection={c:{r for r in rs if module.supports(r)} for c,rs in records.items()}
        indices={c:Index(rs) for c,rs in projection.items()}
        for p in config["probes"]:
            host,c=p["host"],p["category"]
            matches=[k for k,idx in indices.items() if idx.host(host)]
            higher=[k for k in matches if ranks[k]<ranks[c]]
            peers=[k for k in matches if k!=c and ranks[k]==ranks[c]]
            ok=c in matches and not higher and (not peers or p.get("allow_peer",False))
            probes.append({"client":fmt,"host":host,"expected":c,"matches":matches,"passed":ok})
            if not ok: errors.append(f"{fmt}: probe {host}: expected {c}; matched {matches}")
        for r,c in (assignments or {}).items():
            if not module.supports(r):
                warnings.append(f"{fmt}: assigned rule cannot be expressed: {c} {r}")
                continue
            if not indices[c].covers(r): errors.append(f"{fmt}: missing assignment {c} {r}")
            for k,idx in indices.items():
                if k==c or not idx.overlaps(r): continue
                relation="higher" if ranks[k]<ranks[c] else "peer" if ranks[k]==ranks[c] else "lower"
                conflicts.append({"client":fmt,"category":c,"other":k,"relation":relation,"rule":r.as_dict()})
                if relation=="higher": errors.append(f"{fmt}: assignment shadowed by {k}: {r}")
    for p in config["required_rules"]:
        if Rule.from_dict(p) not in records[p["category"]]: errors.append(f"Required exact rule missing: {p}")
    if previous:
        current={c:{r for r in rs if loon.supports(r)} for c,rs in records.items()}
        indices={c:Index(rs) for c,rs in current.items()}
        for cat,old in previous.items():
            if not old:
                if not candidate: errors.append(f"No previous baseline: {cat}")
                continue
            ratio=(len(current[cat])-len(old))/len(old)
            lost=sum(not indices[cat].covers(r) for r in old)
            continuity[cat]={"count_change":ratio,"coverage_loss":lost,"previous":len(old)}
            issues=[]
            if ratio < -config["max_count_drop"] or ratio > config["max_count_growth"]: issues.append(f"{cat}: count change {ratio:.2%} outside limits")
            if lost/len(old)>config["max_coverage_loss"]: issues.append(f"{cat}: coverage loss {lost}/{len(old)}")
            (warnings if candidate else errors).extend(issues)
    return {"passed":not errors,"errors":errors,"warnings":warnings,"probes":probes,"assignment_conflicts":conflicts,"continuity":continuity}
