"""Content-addressed release manifests; approval authorizes only initial migration."""
import hashlib
import json
from pathlib import Path

def digest(data):
    return hashlib.sha256(data).hexdigest()

def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode("utf-8")

def policy_digest(config):
    clean=json.loads(json.dumps(config))
    clean["validation"]["migration"].pop("approved_manifest",None)
    return digest(canonical(clean))

def build_manifest(stage,config,sources):
    paths=[p for p in (stage/"subscriptions").rglob("*") if p.is_file()]
    expected={f"subscriptions/{folder}/{c}.{ext}" for c in config["policies"]["categories"] for folder,ext in (("loon","list"),("sing-box","json"),("sing-box","srs"))}
    if {p.relative_to(stage).as_posix() for p in paths}!=expected: raise ValueError("Incomplete or unexpected subscription release")
    artifacts={p.relative_to(stage).as_posix():digest(p.read_bytes()) for p in sorted(paths)}
    manifest={"schema":1,"policy_sha256":policy_digest(config),"sources":sources,"artifacts":artifacts}
    return {**manifest,"release_id":digest(canonical(manifest))}

def verify_initial_release(root,config):
    migration=config["validation"]["migration"]
    approved=migration.get("approved_manifest")
    if not approved: raise ValueError("Initial migration has no approved release manifest")
    receipt=root/"reports"/"migration-receipt.json"
    if receipt.exists():
        r=json.loads(receipt.read_text(encoding="utf-8"))
        if r!={"baseline":migration["baseline"],"release_id":approved}: raise ValueError("Migration receipt mismatch")
        return r
    manifest=json.loads((root/"reports"/"release.json").read_text(encoding="utf-8"))
    release_id=manifest.pop("release_id")
    if release_id!=approved or digest(canonical(manifest))!=approved or manifest["policy_sha256"]!=policy_digest(config):
        raise ValueError("Candidate manifest or configuration does not match approval")
    for name,expected in manifest["artifacts"].items():
        path=root/name
        if not path.is_file() or digest(path.read_bytes())!=expected: raise ValueError(f"Approved artifact mismatch: {name}")
    return {"baseline":migration["baseline"],"release_id":approved}
