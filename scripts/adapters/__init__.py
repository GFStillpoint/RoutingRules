from adapters.v2fly import V2FlyAdapter
ADAPTERS={"v2fly_release":V2FlyAdapter}

def load_sources(config,policies):
    result={}
    for spec in config["sources"]:
        source=spec["id"]
        if source in result: raise ValueError(f"Duplicate source id: {source}")
        names={s["list"] for selectors in policies["categories"].values() for s in selectors if s["source"]==source}
        if names: result[source]=ADAPTERS[spec["adapter"]]().load(spec,names)
    referenced={s["source"] for selectors in policies["categories"].values() for s in selectors}
    if set(result)!=referenced: raise ValueError("Unknown configured source")
    return result
