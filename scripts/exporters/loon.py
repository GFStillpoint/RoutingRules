import ipaddress

def line(r):
    kinds={"domain":"DOMAIN","domain_suffix":"DOMAIN-SUFFIX","domain_keyword":"DOMAIN-KEYWORD","user_agent":"USER-AGENT"}
    kind=("IP-CIDR6" if ipaddress.ip_network(r.value).version==6 else "IP-CIDR") if r.type=="ip_cidr" else kinds[r.type]
    return f"{kind},{r.value}"+(",no-resolve" if r.no_resolve else "")

def export(records,root):
    return {root/"loon"/f"{c}.list":"\n".join([f"# NAME: {c}","# AUTO-GENERATED: edit config/, not subscriptions/","# V2Fly (MIT); see LICENSES/ and reports/upstream.json",f"# RULES: {len(rs)}","",*[line(r) for r in sorted(rs)],""]) for c,rs in records.items()}
