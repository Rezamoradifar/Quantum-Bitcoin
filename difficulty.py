"""Standalone research helpers; not integrated into node consensus."""
MAX_TARGET=(1<<500)-1
INTERVAL=2016
SPACING=600
def check_target(target):
    if type(target) is not int or not 1<=target<=MAX_TARGET:
        raise ValueError("invalid target")
def retarget(previous,elapsed):
    check_target(previous)
    if type(elapsed) is not int: raise ValueError("invalid elapsed")
    expected=INTERVAL*SPACING
    elapsed=max(expected//4,min(expected*4,elapsed))
    return max(1,min(MAX_TARGET,previous*elapsed//expected))
def work(target):
    check_target(target)
    return (1<<512)//(target+1)
def valid_pow(digest,target):
    check_target(target)
    return isinstance(digest,bytes) and len(digest)==64 and int.from_bytes(digest,'big')<=target
