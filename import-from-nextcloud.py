#!/usr/bin/env python3
"""Copy a Nextcloud Notes folder to the Files of a Stalwart mail server.

Copies every file byte for byte (notes, images, other attachments), then sets
the dates the notes had, and turns Nextcloud's favorites into the plugin's.
Nextcloud is only read. A file that is already at the target is left alone, so
the script can be run again. Shows what it would do unless --do is given.

  import-from-nextcloud.py --from https://cloud.example.com --from-user alex \\
      --to https://mail.example.com --to-user alex@example.com [--do]

Asks for the two passwords (app passwords); or set NEXTCLOUD_PASSWORD and
STALWART_PASSWORD. Needs only Python 3.9 or newer.
"""

import argparse
import base64
import getpass
import json
import mimetypes
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

LIST = (b'<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop>'
        b"<d:resourcetype/><d:getlastmodified/><d:getcontentlength/><oc:favorite/></d:prop></d:propfind>")
META = ".notes.json"
USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:filenode"]


class Server:
    def __init__(self, origin, user, password, root):
        self.origin, self.root = origin.rstrip("/"), root
        self.auth = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()

    def request(self, method, url, body=None, headers=None, ok=()):
        req = urllib.request.Request(url, data=body, method=method, headers={"Authorization": self.auth, **(headers or {})})
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                return res.status, res.read()
        except urllib.error.HTTPError as err:
            if err.code in ok:
                return err.code, b""
            sys.exit(f"{method} {url}: HTTP {err.code} {err.reason}")
        except urllib.error.URLError as err:
            sys.exit(f"{method} {url}: {err.reason}")

    def url(self, path):
        return self.origin + self.root + urllib.parse.quote(path)

    def list(self, path):
        """The entries right inside a folder: (name, is folder, date, size, favorite); None without the folder."""
        status, body = self.request("PROPFIND", self.url(path + "/"), LIST, {"Depth": "1", "Content-Type": "application/xml"}, ok=(404,))
        if status == 404:
            return None
        here = urllib.parse.unquote(urllib.parse.urlparse(self.url(path)).path).rstrip("/")
        out = []
        for res in ET.fromstring(body).iter("{DAV:}response"):
            full = urllib.parse.unquote(urllib.parse.urlparse(res.findtext("{DAV:}href")).path).rstrip("/")
            if full == here:
                continue
            date = res.findtext(".//{DAV:}getlastmodified")
            out.append((full.rsplit("/", 1)[-1], res.find(".//{DAV:}collection") is not None,
                        parsedate_to_datetime(date) if date else None, int(res.findtext(".//{DAV:}getcontentlength") or 0),
                        res.findtext(".//{http://owncloud.org/ns}favorite") == "1"))
        return sorted(out)

    def walk(self, path, prefix=""):
        for name, folder, date, size, favorite in self.list(path) or []:
            inner = f"{prefix}{name}"
            yield inner, folder, date, size, favorite
            if folder:
                yield from self.walk(f"{path}/{name}", f"{inner}/")

    def jmap(self, account, method, args):
        body = json.dumps({"using": USING, "methodCalls": [[method, {"accountId": account, **args}, "0"]]}).encode()
        _, answer = self.request("POST", self.origin + "/jmap/", body, {"Content-Type": "application/json"})
        name, result, _ = json.loads(answer)["methodResponses"][0]
        if name == "error":
            sys.exit(f"{method}: {result}")
        return result


def set_dates(target, folder, dates):
    """WebDAV stamps every upload with the current time; JMAP can put the old one back."""
    session = json.loads(target.request("GET", target.origin + "/jmap/session")[1])
    account = session["primaryAccounts"].get(USING[1]) or next(iter(session["accounts"]))
    nodes = {}
    position = 0
    while True:
        ids = target.jmap(account, "FileNode/query", {"position": position, "limit": 200})["ids"]
        if not ids:
            break
        for node in target.jmap(account, "FileNode/get", {"ids": ids, "properties": ["id", "name", "parentId"]})["list"]:
            nodes[node["id"]] = node
        position += len(ids)

    def path_of(node):
        parts = []
        while node:
            parts.insert(0, node["name"])
            node = nodes.get(node.get("parentId"))
        return "/".join(parts)

    update = {}
    for node_id, node in nodes.items():
        path = path_of(node)
        inner = path[len(folder) + 1:] if path.startswith(folder + "/") else None
        if inner in dates:
            update[node_id] = {"modified": dates[inner].strftime("%Y-%m-%dT%H:%M:%SZ")}
    done = 0
    items = list(update.items())
    for i in range(0, len(items), 100):
        result = target.jmap(account, "FileNode/set", {"update": dict(items[i:i + 100])})
        done += len(result.get("updated") or {})
        for node_id, err in (result.get("notUpdated") or {}).items():
            print(f"  date not set: {path_of(nodes[node_id])}: {err}")
    return done


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--from", dest="source", required=True, help="address of Nextcloud")
    p.add_argument("--from-user", required=True, help="Nextcloud user id (also in the WebDAV address)")
    p.add_argument("--from-folder", default="Notes")
    p.add_argument("--to", required=True, help="address of the Stalwart server")
    p.add_argument("--to-user", required=True)
    p.add_argument("--to-folder", default="Notes")
    p.add_argument("--do", action="store_true", help="copy; without it nothing is written")
    a = p.parse_args()
    folder_in, folder_out = a.from_folder.strip("/"), a.to_folder.strip("/")
    source = Server(a.source, a.from_user, os.environ.get("NEXTCLOUD_PASSWORD") or getpass.getpass("Nextcloud app password: "),
                    f"/remote.php/dav/files/{urllib.parse.quote(a.from_user)}/")
    target = Server(a.to, a.to_user, os.environ.get("STALWART_PASSWORD") or getpass.getpass("Stalwart password: "),
                    f"/dav/file/{urllib.parse.quote(a.to_user, safe='')}/")

    if source.list(folder_in) is None:
        sys.exit(f"Nextcloud has no folder {folder_in}")
    entries = list(source.walk(folder_in))
    there = {path for path, *_ in target.walk(folder_out)}
    files = [e for e in entries if not e[1]]
    new = [e for e in files if e[0] not in there]
    favorites = [path for path, folder, _, _, favorite in entries if favorite and not folder]
    print(f"{len(files)} files in Nextcloud ({sum(e[3] for e in files) / 1e6:.1f} MB), {len(new)} to copy, "
          f"{len(files) - len(new)} already there, {len(favorites)} favorites")
    if not a.do:
        for path, *_ in new:
            print("  would copy", path)
        print("Nothing written. Add --do to copy.")
        return

    parts = folder_out.split("/")
    for i in range(len(parts)):
        if target.list("/".join(parts[:i + 1])) is None:
            target.request("MKCOL", target.url("/".join(parts[:i + 1])))
    for path, folder, *_ in entries:
        if folder and path not in there:
            target.request("MKCOL", target.url(f"{folder_out}/{path}"))
    dates = {}
    try:
        for path, _, date, _, _ in new:
            _, data = source.request("GET", source.url(f"{folder_in}/{path}"))
            status, _ = target.request("PUT", target.url(f"{folder_out}/{path}"), data, {
                "If-None-Match": "*",
                "Content-Type": "text/markdown" if path.endswith(".md") else mimetypes.guess_type(path)[0] or "application/octet-stream",
            }, ok=(412,))
            if status == 412:
                print("  already there:", path)
                continue
            if target.request("GET", target.url(f"{folder_out}/{path}"))[1] != data:
                sys.exit(f"{path} reads back differently; stopped")
            if date:
                dates[path] = date
            print("  copied", path)
    finally:
        # Also after a failure: the next run leaves these files alone.
        print(f"{len(dates)} copied and read back, {set_dates(target, folder_out, dates)} dates set")

    if favorites:
        if META in there:
            print(f"{META} is already there; favorites left as they are")
        else:
            body = json.dumps({"favorites": sorted(favorites)}, indent=2, ensure_ascii=False).encode() + b"\n"
            target.request("PUT", target.url(f"{folder_out}/{META}"), body, {"Content-Type": "application/json", "If-None-Match": "*"})
            print(f"{len(favorites)} favorites kept")


if __name__ == "__main__":
    main()
