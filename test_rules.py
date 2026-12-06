import unittest,qbx
class Monetary(unittest.TestCase):
 def test_initial(self): self.assertEqual(qbx.reward(1),50*qbx.UNIT)
 def test_halving(self):
  self.assertEqual(qbx.reward(210000),50*qbx.UNIT);self.assertEqual(qbx.reward(210001),25*qbx.UNIT)
 def test_cap(self): self.assertLessEqual(sum(qbx.reward(1+i*qbx.INTERVAL)*qbx.INTERVAL for i in range(64)),qbx.CAP)
