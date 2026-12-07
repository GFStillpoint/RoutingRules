from collections import defaultdict
import json
from pathlib import Path
import subprocess
import tempfile

FIELDS={"domain":"domain","domain_suffix":"domain_suffix","domain_keyword":"domain_keyword","ip_cidr":"ip_cidr","domain_regex":"domain_regex"}

def supports(r):
    return r.type!="user_agent"

def convert(rules):
    fields=defaultdict(set)
    for r in rules:
        if supports(r): fields[FIELDS[r.type]].add(r.value)
    if not fields: raise ValueError("Empty sing-box rule set")
    return {"version":2,"rules":[{k:sorted(v)} for k,v in sorted(fields.items())]}

def export(records,root):
    return {root/"sing-box"/f"{c}.json":json.dumps(convert(rs),indent=2,ensure_ascii=False)+"\n" for c,rs in records.items()}

def compile_all(categories,root,compiler="sing-box"):
    for c in categories:
        src=(root/"sing-box"/f"{c}.json").resolve(); binary=src.with_suffix(".srs")
        subprocess.run([compiler,"rule-set","compile","--output",str(binary),str(src)],check=True)
        b=binary.read_bytes()
        if len(b)<=4 or b[:4]!=b"SRS\x02": raise ValueError(f"Invalid binary: {binary}")
        config={"outbounds":[{"type":"direct","tag":"direct"}],"route":{"rules":[{"rule_set":["check"],"outbound":"direct"}],"rule_set":[{"type":"local","tag":"check","format":"binary","path":str(binary)}],"final":"direct"}}
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"config.json"; p.write_text(json.dumps(config),encoding="utf-8")
            subprocess.run([compiler,"check","-c",str(p)],check=True)
