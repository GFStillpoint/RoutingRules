import ipaddress
import re

class Index:
    def __init__(self,rules):
        self.rules=set(rules)
        self.suffix={r.value for r in self.rules if r.type=="domain_suffix"}
        self.full={r.value for r in self.rules if r.type=="domain"}
        self.keyword={r.value for r in self.rules if r.type=="domain_keyword"}
        self.regex=[re.compile(r.value) for r in sorted(self.rules) if r.type=="domain_regex"]
        self.networks=[(ipaddress.ip_network(r.value),r.no_resolve) for r in self.rules if r.type=="ip_cidr"]
    def suffix_match(self,value):
        labels=value.lower().split(".")
        return any(".".join(labels[i:]) in self.suffix for i in range(len(labels)))
    def covers(self,r):
        if r in self.rules: return True
        if r.type in {"domain","domain_suffix"}: return self.suffix_match(r.value)
        if r.type=="ip_cidr":
            net=ipaddress.ip_network(r.value)
            return any(net.version==n.version and opt==r.no_resolve and net.subnet_of(n) for n,opt in self.networks)
        return False
    def host(self,value):
        value=value.lower().rstrip(".")
        return value in self.full or self.suffix_match(value) or any(k in value for k in self.keyword) or any(p.search(value) for p in self.regex)
    def overlaps(self,r):
        if r in self.rules: return True
        if r.type=="domain": return self.host(r.value)
        if r.type=="domain_suffix":
            return self.host(r.value) or any(v.endswith("."+r.value) for v in self.full|self.suffix)
        if r.type=="ip_cidr":
            net=ipaddress.ip_network(r.value)
            return any(net.version==n.version and net.overlaps(n) for n,_ in self.networks)
        return False

def deduplicate(records,tiers,assignments):
    removed=[]; higher=set()
    for tier in tiers:
        current=set()
        for cat in tier:
            for r in sorted(records[cat]&higher):
                if assignments.get(r)==cat: raise ValueError(f"Contradicted assignment: {r}")
                records[cat].remove(r); removed.append({"rule":r.as_dict(),"removed_from":cat})
            current.update(records[cat])
        higher.update(current)
    return removed

def compact(records,protected):
    """Same-category containment only; preserve explicit and peer matches."""
    from collections import Counter
    counts=Counter(r for rs in records.values() for r in rs)
    removed=[]
    for cat,rs in records.items():
        suffix={r.value for r in rs if r.type=="domain_suffix"}
        for r in sorted(rs):
            if r in protected or counts[r]>1 or r.type not in {"domain","domain_suffix"}: continue
            labels=r.value.split(".")
            first=0 if r.type=="domain" else 1
            parents=[".".join(labels[i:]) for i in range(first,len(labels)) if ".".join(labels[i:]) in suffix]
            if parents:
                rs.remove(r)
                removed.append({"category":cat,"rule":r.as_dict(),"covered_by":parents[-1]})
    return removed
