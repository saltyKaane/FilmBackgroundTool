#!/usr/bin/env python3
"""Film Background Tool: mat a photo onto a solid background color and export it.

Run:  python3 app.py   (opens http://127.0.0.1:8765 in your browser)
"""

import io
import json
import math
import re
import shutil
import subprocess
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = None

ROOT = Path(__file__).resolve().parent

STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
}

MAX_DIM = 20000
MIN_BUFFER = 5.0
MAX_BUFFER = 40.0
MAX_BATCH_FILES = 500


def choose_output_folder():
    """Use an OS dialog so mounted folders are not blocked by the browser."""
    if sys.platform.startswith("linux") and shutil.which("zenity"):
        start = Path.home() / "Pictures"
        command = ["zenity", "--file-selection", "--directory", "--title=Choose output folder"]
        if start.is_dir():
            command.append(f"--filename={start}/")
        result = subprocess.run(command, capture_output=True, text=True)
        if result.returncode == 1:
            return None
        if result.returncode != 0:
            raise RuntimeError(result.stderr.strip() or "folder dialog failed")
        folder = result.stdout.strip()
    else:
        try:
            import tkinter as tk
            from tkinter import filedialog
        except ImportError as exc:
            raise RuntimeError("No native folder dialog is available. Install zenity on Linux.") from exc
        root = tk.Tk()
        root.withdraw()
        try:
            folder = filedialog.askdirectory(title="Choose output folder", mustexist=True)
        finally:
            root.destroy()
    if not folder:
        return None
    target = Path(folder).expanduser()
    if not target.is_dir():
        raise ValueError("selected output folder does not exist")
    return str(target)


def js_round(value: float) -> int:
    return math.floor(value + 0.5)


def parse_multipart(body: bytes, content_type: str):
    match = re.search(r'boundary="?([^";]+)"?', content_type or "")
    if not match:
        raise ValueError("missing multipart boundary")
    boundary = ("--" + match.group(1)).encode()
    fields = {}
    files = {}
    for section in body.split(boundary):
        if not section or section.startswith(b"--"):
            continue
        section = section.lstrip(b"\r\n")
        header_blob, sep, content = section.partition(b"\r\n\r\n")
        if not sep:
            continue
        if content.endswith(b"\r\n"):
            content = content[:-2]
        disposition = ""
        for line in header_blob.split(b"\r\n"):
            key, _, value = line.partition(b":")
            if key.decode(errors="ignore").strip().lower() == "content-disposition":
                disposition = value.decode(errors="ignore")
        name_match = re.search(r'name="([^"]*)"', disposition)
        if not name_match:
            continue
        name = name_match.group(1)
        file_match = re.search(r'filename="([^"]*)"', disposition)
        if file_match is not None:
            files.setdefault(name, []).append({"filename": file_match.group(1), "data": content})
        else:
            fields[name] = content.decode()
    return fields, files


def hex_to_rgb(value: str):
    value = value.strip()
    if not re.fullmatch(r"#?[0-9a-fA-F]{6}", value):
        raise ValueError(f"invalid color: {value!r}")
    value = value.lstrip("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def load_source(data: bytes) -> Image.Image:
    src = Image.open(io.BytesIO(data))
    src = ImageOps.exif_transpose(src)
    if src.mode in ("RGBA", "LA") or (src.mode == "P" and "transparency" in src.info):
        src = src.convert("RGBA")
    elif src.mode != "RGB":
        src = src.convert("RGB")
    return src


def output_dimensions(src: Image.Image, fields: dict[str, str]):
    aspect = fields.get("aspect", "photo")
    if aspect == "custom":
        width = int(fields.get("custom_width", ""))
        height = int(fields.get("custom_height", ""))
        return min(width, MAX_DIM), min(height, MAX_DIM)

    size = fields.get("size", "native")
    if size == "native":
        long_edge = max(src.width, src.height)
    elif size == "custom":
        long_edge = int(fields.get("size_px", ""))
    else:
        long_edge = int(size)
    long_edge = min(long_edge, MAX_DIM)

    if aspect == "photo":
        if src.width >= src.height:
            return long_edge, max(1, js_round(long_edge * src.height / src.width))
        return max(1, js_round(long_edge * src.width / src.height)), long_edge
    if aspect == "1:1":
        return long_edge, long_edge
    if aspect == "6:7":
        ratio = 6 / 7
    elif aspect == "16:9":
        ratio = 9 / 16
    else:
        raise ValueError("invalid background aspect ratio")
    portrait = fields.get("orientation") == "portrait" or (
        fields.get("orientation", "auto") == "auto" and src.height > src.width
    )
    short = max(1, js_round(long_edge * ratio))
    return (short, long_edge) if portrait else (long_edge, short)


def build_image(data: bytes, color_hex: str, width: int, height: int, buffer_pct: float, fmt: str):
    rgb = hex_to_rgb(color_hex)
    src = load_source(data)
    cap_w = max(1, width - 2 * math.ceil(buffer_pct / 100.0 * width))
    cap_h = max(1, height - 2 * math.ceil(buffer_pct / 100.0 * height))
    scale = min(cap_w / src.width, cap_h / src.height)
    new_w = max(1, int(src.width * scale))
    new_h = max(1, int(src.height * scale))
    resized = src.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (width, height), rgb)
    offset = ((width - new_w) // 2, (height - new_h) // 2)
    if resized.mode == "RGBA":
        canvas.paste(resized, offset, resized)
    else:
        canvas.paste(resized, offset)
    out = io.BytesIO()
    if fmt == "jpeg":
        canvas.save(out, format="JPEG", quality=95, subsampling=0)
        mime, ext = "image/jpeg", ".jpg"
    else:
        canvas.save(out, format="PNG")
        mime, ext = "image/png", ".png"
    return out.getvalue(), mime, ext


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        entry = STATIC.get(self.path.split("?", 1)[0])
        if entry is None:
            self.send_error(404)
            return
        name, mime = entry
        target = ROOT / name
        if not target.is_file():
            self.send_error(404)
            return
        body = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path not in ("/api/export", "/api/batch-export", "/api/select-output-folder"):
            self.send_error(404)
            return
        try:
            if self.path == "/api/select-output-folder":
                result = {"directory": choose_output_folder()}
            elif self.path == "/api/batch-export":
                result = self.handle_batch_export()
            else:
                result = self.handle_export()
        except Exception as exc:
            payload = json.dumps({"error": str(exc)}).encode()
            self.send_response(400)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        if self.path in ("/api/batch-export", "/api/select-output-folder"):
            payload = json.dumps(result).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        data, mime, filename = result
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(data)

    def handle_export(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)
        fields, files = parse_multipart(body, self.headers.get("Content-Type", ""))
        image_entries = files.get("image", [])
        image = image_entries[0] if image_entries else None
        if image is None or not image["data"]:
            raise ValueError("no image file provided")
        try:
            width = int(fields.get("width", ""))
            height = int(fields.get("height", ""))
        except ValueError:
            raise ValueError("width and height must be integers")
        if not (1 <= width <= MAX_DIM and 1 <= height <= MAX_DIM):
            raise ValueError(f"width and height must be between 1 and {MAX_DIM}")
        try:
            buffer_pct = float(fields.get("buffer", ""))
        except ValueError:
            raise ValueError("buffer must be a number")
        buffer_pct = min(max(buffer_pct, MIN_BUFFER), MAX_BUFFER)
        fmt = fields.get("format", "png")
        if fmt not in ("png", "jpeg"):
            raise ValueError("format must be png or jpeg")
        color_hex = fields.get("color", "#ffffff")
        data, mime, ext = build_image(image["data"], color_hex, width, height, buffer_pct, fmt)
        stem = re.sub(r"[^A-Za-z0-9_.-]+", "_", Path(image["filename"]).stem) or "photo"
        return data, mime, f"{stem}_bg_{width}x{height}{ext}"

    def handle_batch_export(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)
        fields, files = parse_multipart(body, self.headers.get("Content-Type", ""))
        images = files.get("images", [])
        if not images:
            raise ValueError("no images provided")
        if len(images) > MAX_BATCH_FILES:
            raise ValueError(f"batch is limited to {MAX_BATCH_FILES} images")

        output_path = fields.get("output_path", "").strip()
        if not output_path:
            raise ValueError("output folder path is required")
        output_dir = Path(output_path).expanduser().resolve()
        output_dir.mkdir(parents=True, exist_ok=True)

        color_hex = fields.get("color", "#ffffff")
        fmt = fields.get("format", "png")
        if fmt not in ("png", "jpeg"):
            raise ValueError("format must be png or jpeg")
        try:
            buffer_pct = float(fields.get("buffer", ""))
        except ValueError:
            raise ValueError("buffer must be a number")
        buffer_pct = min(max(buffer_pct, MIN_BUFFER), MAX_BUFFER)

        exported = []
        errors = []
        used_names = set()
        for image in images:
            try:
                src = load_source(image["data"])
                width, height = output_dimensions(src, fields)
                if not (1 <= width <= MAX_DIM and 1 <= height <= MAX_DIM):
                    raise ValueError(f"background dimensions must be between 1 and {MAX_DIM}")
                data, _, ext = build_image(image["data"], color_hex, width, height, buffer_pct, fmt)
                stem = re.sub(r"[^A-Za-z0-9_.-]+", "_", Path(image["filename"]).stem) or "photo"
                filename = f"{stem}_bg_{width}x{height}{ext}"
                if filename in used_names:
                    base = Path(filename).stem
                    suffix = 2
                    while f"{base}_{suffix}{ext}" in used_names:
                        suffix += 1
                    filename = f"{base}_{suffix}{ext}"
                used_names.add(filename)
                (output_dir / filename).write_bytes(data)
                exported.append(filename)
            except Exception as exc:
                errors.append({"file": image["filename"], "error": str(exc)})
        if not exported and errors:
            raise ValueError(f"could not export any images: {errors[0]['error']}")
        return {
            "exported": len(exported),
            "failed": len(errors),
            "files": exported,
            "errors": errors,
            "directory": str(output_dir),
        }

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def json_quote(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def main():
    server = None
    port = None
    for candidate in range(8765, 8775):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", candidate), Handler)
            port = candidate
            break
        except OSError:
            continue
    if server is None:
        sys.exit("Could not find a free port between 8765 and 8774.")
    url = f"http://127.0.0.1:{port}"
    print(f"Film Background Tool running at {url}  (press Ctrl+C to stop)")
    threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
        server.server_close()


if __name__ == "__main__":
    main()
