#!/usr/bin/env python3
"""Single build orchestrator; validate and compile in staging before replacing outputs."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from adapters import load_sources
from core.classification import classify,apply_overrides
from core.coverage import deduplicate,compact
from core.conflicts import inspect
from core.models import load_classical,Rule
from core.validation import validate
from exporters import loon,singbox
from pipeline.audit import compare,markdown,route_changes
from pipeline.release import build_manifest,verify_initial_release

ROOT=Path(__file__).resolve().parents[1]

def read_config(root):
    return {n:json.loads((root/"config"/f"{n}.json").read_text(encoding="utf-8")) for n in ("sources","policies","overrides","validation")}

def old_records(root,categories,ref=None):
    out={}
    for c in categories:
        path=f"subscriptions/loon/{c}.list"
        if ref: text=subprocess.check_output(["git","show",f"{ref}:{path}"],cwd=root,text=True)
        else:
            f=root/path; text=f.read_text(encoding="utf-8") if f.exists() else ""
        out[c]=load_classical(text)
    return out

def dump(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(obj,indent=2,ensure_ascii=False,sort_keys=True)+"\n",encoding="utf-8")

def build(root=ROOT,candidate=False,datasets=None,compiler="sing-box"):
    cfg=read_config(root); policy=cfg["policies"]
    receipt=None if candidate else verify_initial_release(root,cfg)
    datasets=datasets if datasets is not None else load_sources(cfg["sources"],policy)
    records,origins=classify(datasets,policy)
    assignments=apply_overrides(records,origins,cfg["overrides"])
    intended={c:set(rs) for c,rs in records.items()}
    removed=deduplicate(records,policy["tiers"],assignments)
    protected=set(assignments)|{Rule.from_dict(r) for r in cfg["validation"]["required_rules"]}
    compacted=compact(records,protected)
    prev=old_records(root,records)
    quality=validate(records,cfg["validation"],policy,prev,candidate,assignments,intended)
    report=inspect(records,policy["tiers"],removed)
    report["compacted"]=compacted
    report["sources_by_category"]={c:sorted({o.source+":"+o.group for r in rs for o in origins[(c,r)]}) for c,rs in records.items()}
    report["unsupported_upstream"]={k:{n:v for n,v in ds.unsupported.items() if v} for k,ds in datasets.items()}
    report["format_limitations"]={c:{"loon_unsupported":[r.as_dict() for r in sorted(rs) if not loon.supports(r)],"singbox_unsupported":[r.as_dict() for r in sorted(rs) if not singbox.supports(r)],"singbox_no_resolve_client_specific":sum(r.no_resolve for r in rs)} for c,rs in records.items()}
    loon_records={c:{r for r in rs if loon.supports(r)} for c,rs in records.items()}
    changes=compare(prev,loon_records)
    print(json.dumps({"counts":report["rule_counts"],"quality":quality,"changes":{c:{k:v for k,v in x.items() if k not in ("moved","uncovered")} for c,x in changes.items()}},ensure_ascii=False),flush=True)
    if not quality["passed"]: raise ValueError("Publishing gate: "+"; ".join(quality["errors"]))
    with tempfile.TemporaryDirectory(prefix="routingrules-",dir=root) as tmp:
        stage=Path(tmp); subs=stage/"subscriptions"; reports=stage/"reports"; reports.mkdir()
        exporters={"loon":loon,"singbox":singbox}
        outputs={}
        for fmt in policy["client_formats"]:
            outputs.update(exporters[fmt].export(records,subs))
        for p,text in outputs.items():
            p.parent.mkdir(parents=True,exist_ok=True); p.write_text(text,encoding="utf-8")
        if "singbox" in policy["client_formats"]: singbox.compile_all(records,subs,compiler)
        dump(reports/"conflicts.json",report)
        (reports/"conflicts.md").write_text(markdown(report),encoding="utf-8")
        dump(reports/"upstream.json",{"schema":1,"sources":{k:ds.metadata for k,ds in datasets.items()}})
        dump(reports/"validation.json",quality)
        dump(reports/"release.json",build_manifest(stage,cfg,{k:ds.metadata for k,ds in datasets.items()}))
        if receipt: dump(reports/"migration-receipt.json",receipt)
        last=root/"reports"/"changes.json"
        if any(x["exact_added"] or x["exact_removed"] for x in changes.values()) or not last.exists(): dump(reports/"changes.json",changes)
        else: shutil.copy2(last,reports/"changes.json")
        if candidate:
            m=cfg["validation"]["migration"]; baseline=old_records(root,records,m["baseline"]); diff=compare(baseline,loon_records)
            dump(reports/"migration.json",{"baseline":m["baseline"],"coverage":diff,"routing":route_changes(baseline,loon_records,policy["tiers"]),"format_limitations":report["format_limitations"]})
            print("MIGRATION SUMMARY",json.dumps({c:{"before":x["before"],"after":x["after"],"same_category_loss":x["same_category_coverage_loss"],"moved":len(x["moved"]),"uncovered":len(x["uncovered"])} for c,x in diff.items()}),flush=True)
        for p in sorted(stage.rglob("*")):
            if p.is_file():
                dst=root/p.relative_to(stage); dst.parent.mkdir(parents=True,exist_ok=True)
                if not dst.exists() or dst.read_bytes()!=p.read_bytes(): p.replace(dst)
    return report

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--candidate",action="store_true")
    parser.add_argument("--compiler",default="sing-box")
    args=parser.parse_args(); build(candidate=args.candidate,compiler=args.compiler)
