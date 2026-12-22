# SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
#
# SPDX-License-Identifier: Apache-2.0
#

"""Provisioning QR support: payload extraction from serial logs and on-screen display."""
from __future__ import annotations

import fcntl
import json
import logging
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import List, Literal, Optional

from hardware.exceptions import SerialLogError
from hardware.serial import decode_serial_bytes

logger = logging.getLogger(__name__)

_QR_URL_DATA_PATTERN = re.compile(
    r"https://rainmaker\.espressif\.com/qrcode\.html\?data=(.+)$",
    re.IGNORECASE,
)
_QR_JSON_PATTERN = re.compile(r"QRCODE:\s*(\{.+?\})", re.IGNORECASE)
_QR_PAYLOAD_PATTERN = re.compile(r"(NP:[^\s'\"]+|RM:[^\s'\"]+)")
_QR_MATTER_PATTERN = re.compile(r"(MT:[0-9A-HJ-NP-Z.\-]+)")


def _is_complete_payload(candidate: str) -> bool:
    """data=(.+)$ also matches a torn serial line; reject clipped '{' payloads."""
    if not candidate.startswith("{"):
        return True
    try:
        json.loads(candidate)
    except ValueError:
        return False
    return True


class QrPayloadExtractor:
    """Standalone QR parser — does not start/stop serial capture."""

    @staticmethod
    def from_lines(lines: List[str]) -> Optional[str]:
        """Return QR payload from log lines when present."""
        for line in lines:
            payload = QrPayloadExtractor.from_line(line)
            if payload:
                return payload
        return None

    @staticmethod
    def from_line(line: str) -> Optional[str]:
        """Parse a single log line for QR payload."""
        clean = decode_serial_bytes(line.encode("utf-8", errors="replace")) if line else ""
        clean = clean.strip()

        json_match = _QR_JSON_PATTERN.search(clean)
        if json_match:
            return json_match.group(1)

        url_match = _QR_URL_DATA_PATTERN.search(clean)
        if url_match:
            candidate = url_match.group(1).strip()
            if _is_complete_payload(candidate):
                return candidate

        payload_match = _QR_PAYLOAD_PATTERN.search(clean)
        if payload_match:
            return payload_match.group(1)

        matter_match = _QR_MATTER_PATTERN.search(clean)
        if matter_match:
            return matter_match.group(1)
        return None

    @staticmethod
    def from_log_file(log_path: Path, timeout: int = 60, poll_lines: Optional[List[str]] = None) -> str:
        """
        Wait for QR payload to appear in a log file or live line buffer.

        @param log_path - Serial log file path
        @param timeout - Seconds to wait
        @param poll_lines - Optional in-memory lines from active capture
        @returns QR payload string
        """
        deadline = time.time() + timeout
        while time.time() < deadline:
            payload = QrPayloadExtractor.from_lines(list(poll_lines or []))
            if not payload and log_path.exists():
                lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
                payload = QrPayloadExtractor.from_lines(lines)
            if payload:
                return payload
            time.sleep(0.5)
        raise SerialLogError(f"QR payload not found in {log_path} within {timeout}s")

    @staticmethod
    def parse(payload: str) -> dict:
        """Decode a provisioning payload (JSON object or compact 'NP:/RM:<name>|<pop>|<transport>') to {name, pop, transport}."""
        if not payload:
            return {}
        try:
            obj = json.loads(payload)
            return obj if isinstance(obj, dict) else {}
        except (ValueError, TypeError):
            pass
        text = str(payload).strip()
        for prefix in ("NP:", "RM:"):
            if text.startswith(prefix):
                parts = text[len(prefix):].split("|")
                transport_map = {"b": "ble", "s": "softap", "w": "wifi"}
                info = {}
                if parts and parts[0]:
                    info["name"] = parts[0]
                if len(parts) > 1 and parts[1]:
                    info["pop"] = parts[1]
                if len(parts) > 2 and parts[2]:
                    info["transport"] = transport_map.get(parts[2].lower(), parts[2])
                return info
        return {}


ScreenSide = Literal["left", "right"]


class ScanWindow:
    """Exclusive ownership of the QR display and the scanner across concurrent runs."""

    _handle = None

    @classmethod
    def _lock_path(cls) -> Path:
        configured = os.environ.get("ESP_LOCK_DB_PATH")
        folder = Path(configured).expanduser().parent if configured else Path(tempfile.gettempdir())
        folder.mkdir(parents=True, exist_ok=True)
        return folder / "qr_scan_window.lock"

    @classmethod
    def acquire(cls, owner: str = "", timeout: int = 900) -> None:
        """Take the window, waiting while another job holds it; a no-op when this process already holds it."""
        if cls._handle is not None:
            return
        path = cls._lock_path()
        handle = open(path, "a+")
        deadline = time.time() + timeout
        waited = False
        while True:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.time() >= deadline:
                    handle.seek(0)
                    holder = handle.read().strip() or "unknown"
                    handle.close()
                    raise TimeoutError(f"Scan window still held after {timeout}s by: {holder}")
                if not waited:
                    handle.seek(0)
                    logger.info("Scan window busy (%s); waiting for the other job to leave its scanner", handle.read().strip() or "unknown")
                    waited = True
                time.sleep(1)
        handle.seek(0)
        handle.truncate()
        handle.write(f"pid={os.getpid()} since={time.strftime('%H:%M:%S')} {owner}".strip())
        handle.flush()
        cls._handle = handle
        logger.info("Scan window acquired (%s)", owner or "no owner given")

    @classmethod
    def release(cls) -> None:
        """Give the window back; a no-op when this process does not hold it."""
        handle = cls._handle
        if handle is None:
            return
        cls._handle = None
        try:
            handle.seek(0)
            handle.truncate()
            fcntl.flock(handle, fcntl.LOCK_UN)
        finally:
            handle.close()
        logger.info("Scan window released")


class QrDisplay:
    """Render a provisioning QR PNG and show it on the host display for camera scanning."""

    # Set when a QR is shown, so close() only acts for scan-QR tests and never
    # touches Preview after a non-scan test (BLE/SoftAP/on-network).
    _active: bool = False
    _png_path: Optional[Path] = None
    _PREVIEW_READY_TIMEOUT = 20
    _MODULE_PT = 9
    _MIN_WINDOW_SIDE = 400
    _WINDOW_TITLE_PT = 40
    _MENU_BAR_PT = 25
    _DOCK_PT = 80

    @classmethod
    def show(cls, payload: str, output_dir: Path, platform: str = "android") -> Path:
        """
        Save QR PNG under output_dir and show it on screen.

        Android tests: left side of the Mac display (phone on the left).
        iOS tests: right side of the Mac display (phone on the right).

        @param payload - QR string (JSON or NP:/RM: payload)
        @param output_dir - Test artifact directory
        @param platform - android | ios
        @returns Absolute path to provision_qr.png
        @raises RuntimeError - on macOS, the QR window is not in front in Preview (the preview is closed first)
        """
        png_path, modules = cls._render_png(payload, output_dir)
        side: ScreenSide = "left" if platform.lower() == "android" else "right"
        ScanWindow.acquire(owner=f"qr on display for {platform}")
        cls._active = True
        cls._png_path = png_path

        cls._wake_display()
        if sys.platform == "darwin":
            try:
                cls._show_preview_macos(png_path, side, modules)
            except RuntimeError:
                cls.close()
                raise
            return png_path

        logger.warning("Open QR manually for scanning: %s", png_path)
        return png_path

    @staticmethod
    def _wake_display() -> None:
        """Dismiss an active screen saver and wake the display."""
        if sys.platform != "darwin":
            return
        subprocess.run(["killall", "ScreenSaverEngine"], capture_output=True, check=False)
        subprocess.run(["caffeinate", "-u", "-t", "1"], capture_output=True, check=False)

    @classmethod
    def close(cls) -> None:
        """Close the QR preview and remove the QR PNG once scanning is done."""
        png = cls._png_path
        shown = cls._active
        cls._png_path = None
        cls._active = False
        if shown:
            ScanWindow.release()
        # Only touch Preview when a QR was actually shown; other suites never open it.
        if shown and png and sys.platform == "darwin":
            cls._close_preview_window(str(png))
        if png:
            try:
                png.unlink()
            except OSError:
                pass

    @staticmethod
    def _close_preview_window(png_abs: str) -> None:
        """Close the Preview window showing png_abs, leaving other Preview windows open."""
        script = '''
        on run argv
            set qrPath to item 1 of argv
            tell application "Preview"
                set qrWindows to {}
                repeat with w in windows
                    try
                        if (path of document of w) is qrPath then set end of qrWindows to contents of w
                    end try
                end repeat
                repeat with qrWindow in qrWindows
                    close (contents of qrWindow) saving no
                end repeat
                if (count of windows) = 0 then quit
            end tell
        end run
        '''
        try:
            result = subprocess.run(["osascript", "-e", script, png_abs], capture_output=True, check=False, timeout=15)
            if result.returncode == 0:
                logger.info("Provisioning QR preview closed")
                return
            logger.warning("AppleScript close failed (rc=%s, Automation permission?); killing Preview", result.returncode)
        except subprocess.TimeoutExpired:
            logger.warning("Closing QR preview timed out (Automation permission not granted?); killing Preview")
        subprocess.run(["pkill", "-x", "Preview"], capture_output=True, check=False, timeout=10)

    @classmethod
    def _render_png(cls, payload: str, output_dir: Path) -> tuple[Path, int]:
        """
        Render payload to provision_qr.png at _MODULE_PT pixels per module.

        @returns The PNG path and the QR's width in modules, quiet zone included
        """
        try:
            import qrcode
            from qrcode.constants import ERROR_CORRECT_L
        except ImportError as error:
            raise RuntimeError("Install qrcode: pip install 'qrcode[pil]'") from error

        output_dir = Path(output_dir).resolve()
        output_dir.mkdir(parents=True, exist_ok=True)
        png_path = output_dir / "provision_qr.png"

        border = 2
        qr = qrcode.QRCode(
            version=None,
            error_correction=ERROR_CORRECT_L,
            box_size=cls._MODULE_PT,
            border=border,
        )
        qr.add_data(payload)
        qr.make(fit=True)
        qr.make_image(fill_color="black", back_color="white").save(png_path)

        if not png_path.is_file() or png_path.stat().st_size < 64:
            raise RuntimeError(f"QR PNG was not created at {png_path}")
        modules = qr.modules_count + 2 * border
        logger.info("QR PNG saved: %s (%s bytes, %s modules)", png_path, png_path.stat().st_size, modules)
        return png_path, modules

    @classmethod
    def _window_bounds(cls, side: ScreenSide, modules: int) -> tuple[int, int, int, int]:
        """
        Size the QR window so each module is about _MODULE_PT points, kept on screen.

        The window grows around the spot a 400 pt window uses on that side.

        @param side - left (Android) or right (iOS)
        @param modules - QR width in modules, quiet zone included
        @returns left, top, right, bottom in screen points
        """
        screen_w = cls._screen_dimension("QR_SCREEN_WIDTH", 1440)
        screen_h = cls._screen_dimension("QR_SCREEN_HEIGHT", 900)
        usable_h = screen_h - cls._MENU_BAR_PT - cls._DOCK_PT - cls._WINDOW_TITLE_PT
        width = max(cls._MIN_WINDOW_SIDE, modules * cls._MODULE_PT)
        if width > min(screen_w, usable_h):
            width = min(screen_w, usable_h)
            logger.warning("QR of %s modules shown at %.1f pt per module, the screen is too small for %s pt",
                           modules, width / modules, cls._MODULE_PT)
        height = width + cls._WINDOW_TITLE_PT
        centre_x, centre_y = (224, 300) if side == "left" else (screen_w - 350, 420)
        left = min(max(0, centre_x - width // 2), screen_w - width)
        top = min(max(cls._MENU_BAR_PT, centre_y - height // 2), screen_h - cls._DOCK_PT - height)
        return left, top, left + width, top + height

    @staticmethod
    def _screen_dimension(env_name: str, default: int) -> int:
        """Read a screen dimension in points from the environment."""
        try:
            return int(os.environ.get(env_name, str(default)))
        except ValueError:
            return default

    @classmethod
    def _show_preview_macos(cls, png_path: Path, side: ScreenSide, modules: int) -> None:
        """
        Open the PNG in Preview, size and place its window for the camera, and wait until it is in front.

        @raises RuntimeError - the QR window is not in front within _PREVIEW_READY_TIMEOUT seconds
        """
        png_abs = str(png_path.resolve())
        left, top, right, bottom = cls._window_bounds(side, modules)
        bounds_setup = f"set winBounds to {{{left}, {top}, {right}, {bottom}}}"

        subprocess.run(["open", "-a", "Preview", png_abs], check=False)

        script = f'''
        on run argv
            set qrPath to item 1 of argv
            {bounds_setup}
            tell application "Preview"
                set qrWindow to missing value
                repeat with w in windows
                    try
                        if (path of document of w) is qrPath then set qrWindow to contents of w
                    end try
                end repeat
                if qrWindow is missing value then return "QR window not open"
                activate
                set index of qrWindow to 1
                set bounds of qrWindow to winBounds
                if not frontmost then return "Preview is not the front app"
                if (path of document of front window) is not qrPath then return "another window is in front"
                return "ready"
            end tell
        end run
        '''
        state = "not checked"
        deadline = time.time() + cls._PREVIEW_READY_TIMEOUT
        while True:
            remaining = deadline - time.time()
            if remaining <= 0:
                break
            try:
                result = subprocess.run(
                    ["osascript", "-e", script, png_abs],
                    capture_output=True,
                    text=True,
                    check=False,
                    timeout=min(10.0, remaining),
                )
                state = (result.stdout or "").strip() or (result.stderr or "").strip()
            except subprocess.TimeoutExpired:
                state = "AppleScript timed out (Automation permission for Preview not granted?)"
            if state == "ready":
                logger.info("QR displayed via Preview on %s side, window %s pt", side, right - left)
                return
            time.sleep(min(0.5, max(0.0, deadline - time.time())))
        raise RuntimeError(
            f"QR window not in front in Preview after {cls._PREVIEW_READY_TIMEOUT}s ({state}); "
            f"the phone camera cannot see it: {png_abs}"
        )
