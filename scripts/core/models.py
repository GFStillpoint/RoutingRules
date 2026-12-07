"""Client-neutral match records and provenance."""
from dataclasses import dataclass
import ipaddress
import re

TYPES={"domain","domain_suffix","domain_keyword","ip_cidr","user_agent","domain_regex"}
CLASSICAL={"DOMAIN":"domain","DOMAIN-SUFFIX":"domain_suffix","DOMAIN-KEYWORD":"domain_keyword","IP-CIDR":"ip_cidr","IP-CIDR6":"ip_cidr","USER-AGENT":"user_agent"}

@dataclass(frozen=True,order=True)
class Rule:
    type: str
    value: str
    no_resolve: bool=False
    def __post_init__(self):
        if self.type not in TYPES or not isinstance(self.value,str) or not self.value or any(x in self.value for x in "\r\n") or (self.type!="domain_regex" and "," in self.value):
            raise ValueError(f"Invalid rule: {self}")
        if type(self.no_resolve) is not bool or (self.no_resolve and self.type!="ip_cidr"):
            raise ValueError(f"Invalid option: {self}")
        if self.type=="ip_cidr":
            value=str(ipaddress.ip_network(self.value,strict=False))
        elif self.type=="domain_regex":
            re.compile(self.value)
            value=self.value
        elif self.type!="user_agent":
            value=self.value.lower()
            if not re.fullmatch(r"[a-z0-9_.-]+",value) or (self.type!="domain_keyword" and (value.startswith(".") or value.endswith(".") or ".." in value)):
                raise ValueError(f"Invalid domain or keyword: {value}")
        else:
            value=self.value
        object.__setattr__(self,"value",value)
    @classmethod
    def from_dict(cls,d):
        return cls(d["type"],d["value"],d.get("no_resolve",False))
    @classmethod
    def from_classical(cls,line):
        p=line.strip().split(",")
        if len(p) not in (2,3) or p[0] not in CLASSICAL or (len(p)==3 and p[2]!="no-resolve"):
            raise ValueError(f"Invalid classical rule: {line}")
        r=cls(CLASSICAL[p[0]],p[1],len(p)==3)
        if r.type=="ip_cidr" and ipaddress.ip_network(r.value).version!=(6 if p[0]=="IP-CIDR6" else 4):
            raise ValueError(f"IP family mismatch: {line}")
        return r
    def as_dict(self):
        return {"type":self.type,"value":self.value,**({"no_resolve":True} if self.no_resolve else {})}

@dataclass(frozen=True,order=True)
class Origin:
    source: str
    group: str
    attributes: tuple=()

def load_classical(text):
    return {Rule.from_classical(l) for l in text.splitlines() if l.strip() and not l.lstrip().startswith("#")}
