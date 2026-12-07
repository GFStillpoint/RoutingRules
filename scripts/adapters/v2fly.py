"""Verified, official flattened V2Fly release; no upstream code execution."""
import hashlib
import os
import json
import re
import time
import urllib.request
import urllib.error
import urllib.parse
import yaml
from adapters.base import Adapter,Dataset
from core.models import Rule,Origin

LIMIT=40*1024*1024
TYPES={"domain":"domain_suffix","full":"domain","keyword":"domain_keyword"}
ATTRS=re.compile(r":(@[A-Za-z0-9_!.-]+(?:,@[A-Za-z0-9_!.-]+)*)$")

def download(url,limit=LIMIT):
    if not url.startswith("https://"): raise ValueError("HTTPS required")
    req=urllib.request.Request(url,headers={"User-Agent":"RoutingRules/2","Accept":"*/*"})
    if urllib.parse.urlparse(url).hostname=="api.github.com" and os.environ.get("GH_TOKEN"):
        req.add_unredirected_header("Authorization","Bearer "+os.environ["GH_TOKEN"])
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req,timeout=50) as res: body=res.read(limit+1)
            if not body or len(body)>limit: raise ValueError(f"Invalid response size: {url}")
            return body
        except (urllib.error.URLError,TimeoutError,OSError):
            if attempt==2: raise
            time.sleep(2**attempt)

def parse_flat(data,names,source):
    doc=yaml.load(data,Loader=getattr(yaml,"CSafeLoader",yaml.SafeLoader))
    if not isinstance(doc,dict) or not isinstance(doc.get("lists"),list): raise ValueError("Invalid V2Fly schema")
    wanted=set(names); lists={}; unsupported={}
    for group in doc["lists"]:
        if not isinstance(group,dict) or not isinstance(group.get("name"),str): raise ValueError("Invalid group")
        name=group["name"].lower()
        if name not in wanted: continue
        values=group.get("rules")
        if name in lists or not isinstance(values,list) or not values or group.get("length")!=len(values): raise ValueError(f"Invalid list {name}")
        rows=[]; skips=[]
        for raw in values:
            if not isinstance(raw,str) or ":" not in raw: raise ValueError(f"Invalid record: {raw!r}")
            kind,value=raw.split(":",1)
            attr=ATTRS.search(value)
            attrs=tuple(sorted(x[1:] for x in attr.group(1).split(","))) if attr else ()
            if attr: value=value[:attr.start()]
            if kind=="regexp":
                skips.append({"type":"regexp","value":value,"attributes":list(attrs)})
                continue
            if kind not in TYPES: raise ValueError(f"Unsupported syntax {kind}")
            rows.append((Rule(TYPES[kind],value),Origin(source,name,attrs)))
        if not rows: raise ValueError(f"No supported matches: {name}")
        lists[name]=rows; unsupported[name]=skips
    if set(lists)!=wanted: raise ValueError(f"Missing requested lists: {sorted(wanted-set(lists))}")
    return lists,unsupported

class V2FlyAdapter(Adapter):
    def load(self,spec,names):
        repo=spec["repository"]
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+",repo): raise ValueError("Invalid repository")
        version=spec.get("release","latest")
        endpoint="latest" if version=="latest" else "tags/"+urllib.parse.quote(version,safe="")
        release=json.loads(download(f"https://api.github.com/repos/{repo}/releases/{endpoint}",2*1024*1024))
        if release.get("draft") or release.get("prerelease"): raise ValueError("Not a stable release")
        api=f"https://api.github.com/repos/{repo}"
        tag=urllib.parse.quote(release["tag_name"],safe="")
        target=json.loads(download(f"{api}/git/ref/tags/{tag}",2*1024*1024))["object"]
        for _ in range(4):
            if target["type"]!="tag": break
            target=json.loads(download(f"{api}/git/tags/{target['sha']}",2*1024*1024))["object"]
        if target["type"]!="commit" or not re.fullmatch(r"[a-f0-9]{40}",target["sha"]): raise ValueError("Invalid release commit")
        status=json.loads(download(api,2*1024*1024))
        if status.get("archived"): print(f"WARNING: upstream repository archived: {repo}",flush=True)
        assets={a["name"]:a for a in release["assets"]}
        def asset(name,limit):
            a=assets[name]; url=a["browser_download_url"]
            if not url.startswith(f"https://github.com/{repo}/releases/download/"): raise ValueError("Unexpected asset URL")
            body=download(url,limit)
            if len(body)!=a["size"]: raise ValueError(f"Asset size mismatch: {name}")
            return body
        filename=spec["asset"]
        checksum=asset(spec["checksum_asset"],4096).decode("ascii").strip().split()
        if len(checksum)!=2 or checksum[1].lstrip("*")!=filename or not re.fullmatch(r"[a-fA-F0-9]{64}",checksum[0]): raise ValueError("Invalid checksum")
        body=asset(filename,LIMIT); digest=hashlib.sha256(body).hexdigest()
        if digest!=checksum[0].lower(): raise ValueError("SHA-256 mismatch")
        lists,unsupported=parse_flat(body,names,spec["id"])
        meta={"id":spec["id"],"repository":repo,"release":release["tag_name"],"sha256":digest,"asset":filename,"license":spec["license"],"published_at":release.get("published_at"),"commit":target["sha"],"archived":bool(status.get("archived"))}
        return Dataset(lists,meta,unsupported)
