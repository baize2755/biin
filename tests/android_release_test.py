import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import android_release as release


class AndroidReleaseTest(unittest.TestCase):
    previous = {"versionCode": 302, "versionName": "0.3.2"}

    def test_bump_once(self):
        self.assertEqual(release.next_version(self.previous, "0.3.2", 302), ("0.3.3", 303))

    def test_respect_explicit_version(self):
        self.assertEqual(release.next_version(self.previous, "0.4.0", 400), ("0.4.0", 400))

    def test_skip_identical_source(self):
        with patch.object(release, "trees", return_value={"a": "b"}), \
             patch.object(release, "last_release", return_value=({"sourceTrees": {"a": "b"}}, {}, None)):
            self.assertIsNone(release.plan())

    def test_do_not_reissue_or_downgrade(self):
        for pair in (("0.3.2", 303), ("0.3.1", 304), ("0.3.4", 302), ("0.3.3", 2100000001),
                     ("0.3.3/../", 303)):
            with self.subTest(version=pair), self.assertRaises(SystemExit):
                release.next_version(self.previous, *pair)

    def test_two_jobs_prepare_identical_files(self):
        with TemporaryDirectory() as directory:
            script = Path(directory) / "build.gradle"
            readme = Path(directory) / "README.md"
            script.write_text("    versionCode 302\n    versionName '0.3.2'\n")
            readme.write_text("# 柏应工作台 · Android 0.3.2（302）\n")
            with patch.object(release, "GRADLE", script), patch.object(release, "README", readme):
                for _ in range(2):
                    release.prepare("0.3.3", 303)
                    self.assertEqual(script.read_text(), "    versionCode 303\n    versionName '0.3.3'\n")
                    self.assertIn("0.3.3（303）", readme.read_text())


if __name__ == "__main__":
    unittest.main()
