import ipaddress

def line(r):
    kinds={"domain":"DOMAIN","domain_suffix":"DOMAIN-SUFFIX","domain_keyword":"DOMAIN-KEYWORD","user_agent":"USER-AGENT"}
    kind=("IP-CIDR6" if ipaddress.ip_network(r.value).version==6 else "IP-CIDR") if r.type=="ip_cidr" else kinds[r.type]
    return f"{kind},{r.value}"+(",no-resolve" if r.no_resolve else "")

def supports(r):
    return r.type!="domain_regex"

def export(records,root):
    records={c:{r for r in rs if supports(r)} for c,rs in records.items()}
    return {root/"loon"/f"{c}.list":"\n".join([f"# NAME: {c}","# AUTO-GENERATED: edit config/, not subscriptions/","# See reports/upstream.json and LICENSES/ for source provenance",f"# RULES: {len(rs)}","",*[line(r) for r in sorted(rs)],""]) for c,rs in records.items()}
