import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from collections import defaultdict
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from core.models import Rule,Origin
from adapters.v2fly import parse_flat,V2FlyAdapter
from adapters.base import Dataset
from core.classification import classify,apply_overrides
from core.coverage import Index,deduplicate,compact
from core.conflicts import inspect
from exporters.singbox import convert
from exporters.loon import line
from pipeline.audit import compare
from core.validation import validate
from build import build

FIXTURE=b'''lists:
  - name: "global"
    length: 3
    rules:
      - "domain:example.com"
      - "full:api.example.net:@cn"
      - "regexp:^sample[0-9]+"
  - name: "special"
    length: 2
    rules:
      - "domain:example.com"
      - "full:only.example.net"
'''
class TestRules(unittest.TestCase):
    def fixture(self):
        groups,skips=parse_flat(FIXTURE,{"global","special"},"v")
        return {"v":Dataset(groups,{"release":"fixture"},skips)}
    def policy(self):
        return {"client_formats":["loon","singbox"],"tiers":[["S"],["G"]],"categories":{"S":[{"source":"v","list":"special"}],"G":[{"source":"v","list":"global"}]}}
    def test_adapter(self):
        ds=self.fixture()["v"]
        self.assertEqual(len(ds.lists["global"]),3)
        self.assertEqual(ds.lists["global"][1][1].attributes,("cn",))
        self.assertEqual(ds.unsupported["global"],[])
        self.assertEqual(ds.lists["global"][2][0].type,"domain_regex")
        with self.assertRaises(ValueError): parse_flat(FIXTURE,{"absent"},"v")
        with self.assertRaises(ValueError): parse_flat(FIXTURE.replace(b"length: 3",b"length: 4"),{"global"},"v")
        with self.assertRaises(ValueError): parse_flat(FIXTURE.replace(b"domain:example.com",b"bad:example.com"),{"global"},"v")
    def test_checksum_failure(self):
        spec={"id":"v","repository":"owner/repo","release":"latest","asset":"test.yml","checksum_asset":"test.sha","license":"MIT"}
        prefix="https://github.com/owner/repo/releases/download/test/"
        checksum=b"0"*64+b"  test.yml\n"
        release=json.dumps({"tag_name":"test","assets":[{"name":"test.yml","browser_download_url":prefix+"test.yml","size":len(FIXTURE)},{"name":"test.sha","browser_download_url":prefix+"test.sha","size":len(checksum)}]}).encode()
        with patch("adapters.v2fly.download",side_effect=[release,json.dumps({"object":{"type":"commit","sha":"a"*40}}).encode(),b'{"archived":false}',checksum,FIXTURE]):
            with self.assertRaisesRegex(ValueError,"SHA-256"): V2FlyAdapter().load(spec,{"global"})
    def test_end_to_end(self):
        records,origins=classify(self.fixture(),self.policy())
        manual=Rule("domain","manual.test")
        a=apply_overrides(records,origins,{"groups":[{"action":"assign","category":"G","reason":"test","rules":[manual.as_dict()]}]})
        removed=deduplicate(records,self.policy()["tiers"],a)
        self.assertEqual(len(removed),1)
        self.assertTrue(Index(records["S"]).host("cdn.example.com"))
        self.assertTrue(Index(records["G"]).host("manual.test"))
        self.assertEqual(line(manual),"DOMAIN,manual.test")
        self.assertIn({"domain":["api.example.net","manual.test"]},convert(records["G"])["rules"])
        self.assertEqual(inspect(records,self.policy()["tiers"],removed)["rule_counts"]["S"],2)
    def test_attributes(self):
        policy=self.policy()
        policy["categories"]["G"][0]["require_attributes"]=["cn"]
        records,_=classify(self.fixture(),policy)
        self.assertEqual(records["G"],{Rule("domain","api.example.net")})
    def test_exclusive(self):
        policy=self.policy()
        policy["tiers"]=[["S","G"]]
        policy["categories"]["S"][0]["exclusive_within_tier"]=True
        records,_=classify(self.fixture(),policy)
        self.assertNotIn(Rule("domain_suffix","example.com"),records["G"])
    def test_coverage(self):
        r=Rule("domain_suffix","example.com"); idx=Index({r})
        self.assertTrue(idx.covers(Rule("domain_suffix","api.example.com")))
        self.assertFalse(idx.covers(Rule("domain_suffix","notexample.com")))
        self.assertFalse(Index({Rule("domain","example.com")}).covers(r))
        self.assertTrue(Index({Rule("ip_cidr","10.0.0.0/8",True)}).covers(Rule("ip_cidr","10.1.0.0/16",True)))
        self.assertFalse(Index({Rule("ip_cidr","10.0.0.0/8",True)}).covers(Rule("ip_cidr","10.1.0.0/16")))
    def test_conflicting_override(self):
        r={"type":"domain","value":"test.example"}
        with self.assertRaises(ValueError):
            apply_overrides({"A":set(),"B":set()},defaultdict(set),{"groups":[{"action":"assign","category":"A","reason":"a","rules":[r]},{"action":"assign","category":"B","reason":"b","rules":[r]}]})
    def test_override_priority_and_exclude(self):
        r=Rule("domain_suffix","example.com")
        records={"A":{r},"B":{r}}
        a=apply_overrides(records,defaultdict(set),{"groups":[{"action":"assign","category":"B","reason":"test","rules":[r.as_dict()]}]})
        deduplicate(records,[["A"],["B"]],a)
        self.assertEqual(records,{"A":set(),"B":{r}})
        apply_overrides(records,defaultdict(set),{"groups":[{"action":"exclude","category":"B","reason":"test","rules":[r.as_dict()]}]})
        self.assertEqual(records["B"],set())
    def test_safe_compaction(self):
        parent=Rule("domain_suffix","example.com")
        child=Rule("domain_suffix","x.example.com")
        exact=Rule("domain","api.example.com")
        protected=Rule("domain","p.example.com")
        shared=Rule("domain","same.example.com")
        records={"A":{parent,child,exact,protected,shared},"B":{shared}}
        dropped=compact(records,{protected})
        self.assertEqual(len(dropped),2)
        self.assertEqual(records["A"],{parent,protected,shared})
        self.assertTrue(Index(records["A"]).host("api.example.com"))
    def test_audit(self):
        old={"A":{Rule("domain","x.example.com")},"B":set()}
        new={"A":set(),"B":{Rule("domain_suffix","example.com")}}
        r=compare(old,new)
        self.assertEqual(r["A"]["same_category_coverage_loss"],1)
        self.assertEqual(r["A"]["moved"][0]["covered_by"],["B"])
    def test_validation_gate(self):
        records={"S":{Rule("domain_suffix","example.com")},"G":{Rule("domain_suffix","other.com")}}
        cfg={"minimum_counts":{"S":1,"G":1},"probes":[{"category":"S","host":"a.example.com"}],"required_rules":[],"migration":{"approved":False}}
        self.assertTrue(validate(records,cfg,{"tiers":[["S"],["G"]]},candidate=True)["passed"])
        from pipeline.release import verify_initial_release
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,"no approved release"):
                verify_initial_release(Path(tmp),{"validation":cfg})
    def test_ip_and_user_agent(self):
        ip=Rule.from_classical("IP-CIDR6,2a03:2880::/32,no-resolve")
        self.assertEqual(line(ip),"IP-CIDR6,2a03:2880::/32,no-resolve")
        self.assertEqual(convert({ip,Rule("user_agent","sample*")})["rules"],[{"ip_cidr":["2a03:2880::/32"]}])
    def test_failed_compile_preserves_previous(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); (root/"config").mkdir()
            cfg={"sources":{},"policies":self.policy(),"overrides":{"groups":[]},"validation":{"minimum_counts":{"S":1,"G":1},"probes":[],"required_rules":[],"migration":{"approved":True},"max_count_drop":1,"max_count_growth":10,"max_coverage_loss":1}}
            for n,v in cfg.items(): (root/"config"/f"{n}.json").write_text(json.dumps(v))
            sub=root/"subscriptions"/"loon";sub.mkdir(parents=True)
            for c in ("S","G"): (sub/f"{c}.list").write_text("DOMAIN-SUFFIX,old.example\n")
            with patch("exporters.singbox.compile_all",side_effect=RuntimeError("compiler failed")):
                with self.assertRaisesRegex(RuntimeError,"compiler failed"): build(root,candidate=True,datasets=self.fixture())
            self.assertEqual((sub/"S.list").read_text(),"DOMAIN-SUFFIX,old.example\n")
            self.assertFalse((root/"reports").exists())
    def test_regex_projection(self):
        from exporters import loon,singbox
        r=Rule("domain_regex",r"^cdn[0-9]+\\.example\\.com$".replace("\\\\","\\"))
        self.assertTrue(Index({r}).host("cdn12.example.com"))
        self.assertFalse(loon.supports(r))
        self.assertTrue(singbox.supports(r))
        self.assertIn({"domain_regex":[r.value]},convert({r})["rules"])
    def test_assignment_shadowing(self):
        r=Rule("domain","api.example.com")
        cfg={"minimum_counts":{"S":1,"G":1},"probes":[],"required_rules":[]}
        result=validate({"S":{Rule("domain_suffix","example.com")},"G":{r}},cfg,{"tiers":[["S"],["G"]]},candidate=True,assignments={r:"G"})
        self.assertFalse(result["passed"])
        self.assertTrue(result["assignment_conflicts"])
    def test_historical_route_changes(self):
        from pipeline.audit import route_changes
        r=Rule("domain","api.example.com")
        result=route_changes({"S":set(),"G":{r}},{"S":{Rule("domain_suffix","example.com")},"G":{r}},[["S"],["G"]])
        self.assertEqual(result[0]["changes"],{"G->S":1})
    def test_release_manifest_tamper(self):
        from pipeline.release import build_manifest,verify_initial_release
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); (root/"subscriptions").mkdir(); (root/"reports").mkdir()
            for n in ("loon/S.list","sing-box/S.json","sing-box/S.srs"):
                p=root/"subscriptions"/n; p.parent.mkdir(exist_ok=True); p.write_text(n)
            cfg={"policies":{"categories":{"S":[]}},"validation":{"migration":{"baseline":"fixture","approved_manifest":None}}}
            m=build_manifest(root,cfg,{})
            cfg["validation"]["migration"]["approved_manifest"]=m["release_id"]
            (root/"reports"/"release.json").write_text(json.dumps(m))
            self.assertEqual(verify_initial_release(root,cfg)["release_id"],m["release_id"])
            (root/"subscriptions"/"loon/S.list").write_text("changed")
            with self.assertRaisesRegex(ValueError,"artifact mismatch"): verify_initial_release(root,cfg)
if __name__=="__main__": unittest.main()
