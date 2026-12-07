from core.coverage import Index
from core.models import Rule

def validate(records,config,policy,previous=None,candidate=False):
    errors=[]; probes=[]; indices={c:Index(rs) for c,rs in records.items()}
    ranks={c:i for i,tier in enumerate(policy["tiers"]) for c in tier}
    for c,minimum in config["minimum_counts"].items():
        if len(records[c])<minimum: errors.append(f"{c}: below minimum {minimum}")
    for p in config["probes"]:
        host,c=p["host"],p["category"]
        matches=[k for k,idx in indices.items() if idx.host(host)]
        higher=[k for k in matches if ranks[k]<ranks[c]]
        peers=[k for k in matches if k!=c and ranks[k]==ranks[c]]
        ok=c in matches and not higher and (not peers or p.get("allow_peer",False))
        probes.append({"host":host,"expected":c,"matches":matches,"passed":ok})
        if not ok: errors.append(f"Probe {host}: expected {c}; matched {matches}")
    for p in config["required_rules"]:
        if Rule.from_dict(p) not in records[p["category"]]: errors.append(f"Required exact rule missing: {p}")
    if not candidate and not config["migration"]["approved"]: errors.append("Initial migration not approved")
    if previous and not candidate:
        for cat,old in previous.items():
            if not old: errors.append(f"No previous baseline: {cat}"); continue
            ratio=(len(records[cat])-len(old))/len(old)
            if ratio < -config["max_count_drop"] or ratio > config["max_count_growth"]: errors.append(f"{cat}: count change {ratio:.2%} outside limits")
            lost=sum(not indices[cat].covers(r) for r in old)
            if lost/len(old)>config["max_coverage_loss"]: errors.append(f"{cat}: coverage loss {lost}/{len(old)}")
    return {"passed":not errors,"errors":errors,"probes":probes}
