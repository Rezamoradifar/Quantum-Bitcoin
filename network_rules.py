"""Research-only header validation; not integrated with ledger."""
import hashlib, json
from difficulty import MAX_TARGET, INTERVAL, SPACING, retarget, work, valid_pow
NETWORK = "QBX-candidate-v04"
GENESIS = hashlib.sha3_512(b"QBX-candidate-v04:zero-premine:research-only").hexdigest()
FIELDS = {"network","height","previous","timestamp","target","nonce","body_hash"}
def digest(header):
    return hashlib.sha3_512(json.dumps(header,sort_keys=True,separators=(",",":")).encode()).digest()
def hexhash(value):
    return isinstance(value,str) and len(value)==128 and all(c in "0123456789abcdef" for c in value)
def validate_headers(headers, now):
    total = 0
    for i,h in enumerate(headers):
        if not isinstance(h,dict) or set(h)!=FIELDS or h["network"]!=NETWORK:
            raise ValueError("network or schema")
        if any(type(h[k]) is not int for k in ("height","timestamp","target","nonce")):
            raise ValueError("integer fields")
        if h["height"]!=i+1 or not 0<=h["nonce"]<2**64 or not 0<=h["timestamp"]<=now+7200 or not hexhash(h["body_hash"]):
            raise ValueError("header bounds")
        previous = digest(headers[i-1]).hex() if i else GENESIS
        target = headers[i-1]["target"] if i else MAX_TARGET
        if i and i%INTERVAL==0:
            target=retarget(target,headers[i-1]["timestamp"]-headers[i-INTERVAL]["timestamp"]+SPACING)
        if i:
            times=sorted(x["timestamp"] for x in headers[max(0,i-11):i])
            if h["timestamp"]<=times[len(times)//2]:
                raise ValueError("median timestamp")
        if h["previous"]!=previous or h["target"]!=target or not valid_pow(digest(h),target):
            raise ValueError("link, target or proof")
        total+=work(target)
    return total
