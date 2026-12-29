import sys
from xml.etree import ElementTree as ET

ANDROID = "{http://schemas.android.com/apk/res/android}"
PERMISSIONS = {
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.INTERNET",
    "android.permission.WAKE_LOCK",
    "com.pocketdisco.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
}


def check_release(manifest):
    if manifest.tag != "manifest" or manifest.get("package") != "com.pocketdisco":
        raise ValueError("Expected release package com.pocketdisco")
    permissions = {
        node.get(ANDROID + "name", "")
        for node in manifest
        if node.tag.startswith("uses-permission")
    }
    if extra := permissions - PERMISSIONS:
        raise ValueError(f"Review new permissions: {', '.join(sorted(extra))}")
    if "android.permission.INTERNET" not in permissions:
        raise ValueError("Room access requires INTERNET")

    app = manifest.find("application")
    if app is None:
        raise ValueError("Missing application")
    for flag in ("allowBackup", "usesCleartextTraffic", "debuggable", "testOnly"):
        default = "false" if flag in ("debuggable", "testOnly") else None
        if app.get(ANDROID + flag, default) != "false":
            raise ValueError(f"Release requires {flag}=false")
    if ANDROID + "networkSecurityConfig" in app.attrib:
        raise ValueError("Review custom networkSecurityConfig")
    service = app.find("service")
    if service is not None:
        raise ValueError(f"Review new service: {service.get(ANDROID + 'name')}")


if __name__ == "__main__":
    try:
        check_release(ET.parse(sys.stdin.buffer).getroot())
    except (ET.ParseError, ValueError) as error:
        sys.exit(f"Release manifest: {error}")
    print("Release permissions, services and application flags passed")
