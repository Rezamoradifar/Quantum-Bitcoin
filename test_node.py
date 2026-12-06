import tempfile,pathlib,unittest
import qbx
from node import Node
class Tests(unittest.TestCase):
 def test_lifecycle(self):
  with tempfile.TemporaryDirectory() as d:
   p=pathlib.Path(d); a=qbx.wallet(p/'a'); b=qbx.wallet(p/'b'); n=Node(p/'chain'); n.mine(a); t=qbx.sign(p/'a',b,qbx.UNIT,0); n.submit(t)
   with self.assertRaises(ValueError): n.submit(t)
   n.mine(a); self.assertEqual(qbx.validate(n.blocks)[0][b],qbx.UNIT); self.assertEqual(Node(p/'chain').status(),n.status()); peer=Node(p/'peer'); self.assertTrue(peer.adopt(n.blocks)); self.assertFalse(peer.adopt(n.blocks)); self.assertEqual(peer.status(),n.status())
   bad=[dict(x) for x in n.blocks]; bad.append(dict(bad[-1]));
   with self.assertRaises(ValueError): peer.adopt(bad)
if __name__=='__main__': unittest.main()
