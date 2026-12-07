"""Structural conflicts; reporting never modifies matches."""
from itertools import combinations
import ipaddress
import re

def inspect(records,tiers,removed):
    peers=[]; overlaps=[]
    for tier in tiers:
        for a,b in combinations(tier,2):
            peers.extend({"categories":[a,b],"rule":r.as_dict()} for r in sorted(records[a]&records[b]))
    def index(items):
        d={}
        for r in items:
            if r.type in ("domain","domain_suffix"): d.setdefault(r.value,[]).append(r)
        return d
    for a,b in combinations(records,2):
        left,right=records[a],records[b]; ld,rd=index(left),index(right); seen=set()
        def add(kind,x,y):
            if x!=y: seen.add((kind,x,y))
        for x,other,reverse in ((ld,rd,False),(rd,ld,True)):
            for host,rules in x.items():
                labels=host.split(".")
                for i in range(len(labels)):
                    for y in other.get(".".join(labels[i:]),[]):
                        if y.type=="domain_suffix":
                            for r in rules: add("domain_suffix",y,r) if reverse else add("domain_suffix",r,y)
        for x,other,reverse in ((ld,right,False),(rd,left,True)):
            keys=[r for r in other if r.type=="domain_keyword"]
            for host,rules in x.items():
                for k in keys:
                    if k.value in host:
                        for r in rules: add("domain_keyword",k,r) if reverse else add("domain_keyword",r,k)
        for x in (r for r in left if r.type=="domain_keyword"):
            for y in (r for r in right if r.type=="domain_keyword"):
                if x.value in y.value or y.value in x.value: add("keyword",x,y)
        for x,other,reverse in ((ld,right,False),(rd,left,True)):
            patterns=[(r,re.compile(r.value)) for r in other if r.type=="domain_regex"]
            for host,rules in x.items():
                for regex,compiled in patterns:
                    if compiled.search(host):
                        for r in rules: add("regex_witness",regex,r) if reverse else add("regex_witness",r,regex)
        li=[(r,ipaddress.ip_network(r.value)) for r in left if r.type=="ip_cidr"]
        ri=[(r,ipaddress.ip_network(r.value)) for r in right if r.type=="ip_cidr"]
        for x,n in li:
            for y,m in ri:
                if n.version==m.version and n.overlaps(m): add("ip_network",x,y)
        overlaps.extend({"type":k,"categories":[a,b],"rules":[x.as_dict(),y.as_dict()]} for k,x,y in sorted(seen))
    return {"schema":2,"limitations":"Regex overlaps use concrete domain witnesses; arbitrary regex-language intersection and keyword intersections are not exhaustively proved.","removed_duplicates":removed,"retained_exact_duplicates":peers,"range_overlaps":overlaps,"rule_counts":{c:len(rs) for c,rs in records.items()}}
