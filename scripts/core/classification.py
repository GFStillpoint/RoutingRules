from collections import defaultdict
from core.models import Rule,Origin

def classify(datasets,policy):
    cats=policy["categories"]; tiers=policy["tiers"]
    ordered=[c for tier in tiers for c in tier]
    if len(ordered)!=len(set(ordered)) or set(ordered)!=set(cats): raise ValueError("Categories and tiers disagree")
    records={c:set() for c in ordered}; origins=defaultdict(set); exclusive=[]
    for cat,selectors in cats.items():
        for s in selectors:
            rules=set()
            for r,origin in datasets[s["source"]].lists[s["list"]]:
                attrs=set(origin.attributes)
                if not set(s.get("require_attributes",[]))<=attrs or set(s.get("exclude_attributes",[]))&attrs: continue
                records[cat].add(r); origins[(cat,r)].add(origin); rules.add(r)
            if not rules: raise ValueError(f"Empty selected group: {s}")
            if s.get("exclusive_within_tier",False): exclusive.append((cat,rules))
    claims=defaultdict(set)
    for cat,rules in exclusive:
        tier=next(t for t in tiers if cat in t)
        for r in rules: claims[(tuple(tier),r)].add(cat)
    for (tier,r),owners in claims.items():
        if len(owners)!=1: raise ValueError(f"Conflicting exclusive selectors: {r}")
        for other in set(tier)-owners: records[other].discard(r)
    return records,origins

def apply_overrides(records,origins,config):
    assignments={}; exclusions=set()
    for group in config["groups"]:
        cat=group["category"]; action=group["action"]
        if cat not in records or not group.get("reason") or action not in {"add","assign","exclude"}: raise ValueError("Invalid override")
        for item in group["rules"]:
            r=Rule.from_dict(item)
            if action=="assign":
                if r in assignments and assignments[r]!=cat: raise ValueError(f"Conflicting explicit assignments: {r}")
                assignments[r]=cat
            elif action=="exclude": exclusions.add((cat,r))
            else:
                records[cat].add(r); origins[(cat,r)].add(Origin("override",str(group.get("origin","add"))))
    for r,cat in assignments.items():
        if (cat,r) in exclusions: raise ValueError(f"Assigned and excluded: {r}")
        for c in records: records[c].discard(r)
        records[cat].add(r); origins[(cat,r)].add(Origin("override","assign"))
    for cat,r in exclusions: records[cat].discard(r)
    return assignments
