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
