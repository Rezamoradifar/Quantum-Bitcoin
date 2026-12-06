import unittest
from difficulty import *
class DifficultyTests(unittest.TestCase):
    def test_normal(self): self.assertEqual(retarget(10000,INTERVAL*SPACING),10000)
    def test_clamp(self):
        self.assertEqual(retarget(10000,0),2500)
        self.assertEqual(retarget(10000,10**20),40000)
        self.assertEqual(retarget(MAX_TARGET,10**20),MAX_TARGET)
    def test_work(self): self.assertGreater(work(100),work(1000))
    def test_pow(self):
        self.assertTrue(valid_pow((100).to_bytes(64,'big'),100))
        self.assertFalse(valid_pow((101).to_bytes(64,'big'),100))
        with self.assertRaises(ValueError): work(0)
