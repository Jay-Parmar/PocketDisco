import unittest
from xml.etree import ElementTree as ET

from check_manifest import check_release


class ReleaseManifestTests(unittest.TestCase):
    def setUp(self):
        self.manifest = ET.fromstring("""
            <manifest xmlns:android="http://schemas.android.com/apk/res/android"
                      package="com.pocketdisco">
                <uses-permission android:name="android.permission.INTERNET" />
                <application android:allowBackup="false" android:usesCleartextTraffic="false">
                    <activity android:name="com.pocketdisco.MainActivity" />
                </application>
            </manifest>
        """)
        self.app = self.manifest.find("application")
        self.android = "{http://schemas.android.com/apk/res/android}"

    def test_room_app(self):
        check_release(self.manifest)

    def test_wrong_variant(self):
        self.manifest.set("package", "com.pocketdisco.internal")
        with self.assertRaisesRegex(ValueError, "package"):
            check_release(self.manifest)

    def test_new_permissions_need_review(self):
        for tag in ("uses-permission", "uses-permission-sdk-23", "uses-permission-sdk-m"):
            with self.subTest(tag=tag):
                node = ET.SubElement(self.manifest, tag)
                node.set(self.android + "name", "android.permission.RECORD_AUDIO")
                with self.assertRaisesRegex(ValueError, "RECORD_AUDIO"):
                    check_release(self.manifest)
                self.manifest.remove(node)

    def test_requires_internet(self):
        self.manifest.remove(self.manifest.find("uses-permission"))
        with self.assertRaisesRegex(ValueError, "INTERNET"):
            check_release(self.manifest)

    def test_no_development_flags(self):
        for flag in ("allowBackup", "usesCleartextTraffic", "debuggable", "testOnly"):
            with self.subTest(flag=flag):
                self.app.set(self.android + flag, "true")
                with self.assertRaisesRegex(ValueError, flag):
                    check_release(self.manifest)
                self.app.set(self.android + flag, "false")

    def test_missing_backup_policy(self):
        del self.app.attrib[self.android + "allowBackup"]
        with self.assertRaisesRegex(ValueError, "allowBackup"):
            check_release(self.manifest)

    def test_network_policy_needs_review(self):
        self.app.set(self.android + "networkSecurityConfig", "@xml/network")
        with self.assertRaisesRegex(ValueError, "networkSecurityConfig"):
            check_release(self.manifest)

    def test_unreviewed_service(self):
        service = ET.SubElement(self.app, "service")
        service.set(self.android + "name", "com.pocketdisco.capturecore.RelayService")
        with self.assertRaisesRegex(ValueError, "service"):
            check_release(self.manifest)
