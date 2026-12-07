from dataclasses import dataclass

@dataclass
class Dataset:
    lists: dict
    metadata: dict
    unsupported: dict

class Adapter:
    def load(self,spec,names):
        raise NotImplementedError
