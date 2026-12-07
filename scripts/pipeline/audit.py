from core.coverage import Index

def compare(old,new):
    indices={c:Index(rs) for c,rs in new.items()}; result={}
    for c,rs in new.items():
        prior=old.get(c,set()); old_index=Index(prior)
        missing=sorted(r for r in prior if not indices[c].covers(r)); moved=[]; uncovered=[]
        for r in missing:
            matches=[k for k,idx in indices.items() if k!=c and idx.covers(r)]
            if matches: moved.append({"rule":r.as_dict(),"covered_by":matches})
            else: uncovered.append(r.as_dict())
        result[c]={"before":len(prior),"after":len(rs),"exact_added":len(rs-prior),"exact_removed":len(prior-rs),"new_coverage":sum(not old_index.covers(r) for r in rs),"same_category_coverage_loss":len(missing),"moved":moved,"uncovered":uncovered}
    return result

def markdown(report):
    rows=["# Rule conflicts / 规则冲突报告","","| Category | Rules |","| --- | ---: |"]
    rows.extend(f"| {c} | {n} |" for c,n in report["rule_counts"].items())
    rows+=["",f"- Removed exact duplicates: {len(report['removed_duplicates'])}",f"- Retained peer duplicates: {len(report['retained_exact_duplicates'])}",f"- Structural overlaps: {len(report['range_overlaps'])}",f"- Same-category containment compaction: {len(report.get('compacted',[]))}","","Full details / 完整明细: [conflicts.json](conflicts.json)."]
    return "\n".join(rows)+"\n"


def route_changes(old,new,tiers):
    """Historical domain witnesses; compare both legal orders within each tier."""
    from itertools import permutations,product
    before={c:Index(rs) for c,rs in old.items()}
    after={c:Index(rs) for c,rs in new.items()}
    hosts=sorted({r.value for rs in old.values() for r in rs if r.type in {"domain","domain_suffix"}})
    result=[]
    for combo in product(*(list(permutations(t)) for t in tiers)):
        order=[c for tier in combo for c in tier]; counts={}; examples={}
        for host in hosts:
            a=next((c for c in order if before[c].host(host)),"FINAL")
            b=next((c for c in order if after[c].host(host)),"FINAL")
            if a==b: continue
            key=f"{a}->{b}"; counts[key]=counts.get(key,0)+1
            examples.setdefault(key,[]).append(host)
        result.append({"order":order,"sample_count":len(hosts),"changes":counts,"hosts":examples})
    return result


def curated_coverage(root,migration,records):
    """Audit maintainer-curated source rules, not only former generated output."""
    import subprocess
    from core.models import load_classical
    from exporters import loon
    indices={c:Index(r for r in rs if loon.supports(r)) for c,rs in records.items()}
    result={}
    for cat,groups in migration.get("curated_sources",{}).items():
        for name in groups:
            path=f"sources/custom/{name}.list"
            raw=subprocess.check_output(["git","show",f"{migration['baseline']}:{path}"],cwd=root,text=True)
            rules=load_classical(raw)
            missing=[r.as_dict() for r in sorted(rules) if not indices[cat].covers(r)]
            result[name]={"category":cat,"before":len(rules),"covered":len(rules)-len(missing),"uncovered":missing}
    return result
