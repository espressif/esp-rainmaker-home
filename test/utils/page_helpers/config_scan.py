# SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
#
# SPDX-License-Identifier: Apache-2.0
#

"""Config-scan page helper: switch the app to a private deployment by scanning a config QR from the Landing screen's Private deployment option."""

import json
import logging
import time

from hardware.qr import QrDisplay, ScanWindow

from .base import BasePage

logger = logging.getLogger(__name__)

# Reading the dense config QR can take up to 50 s.
CONFIG_QR_READ_TIMEOUT_S = 90


class ConfigScan(BasePage):
    def open_config_scan(self):
        """Open Config Scan from the login screen: change deployment, then Private deployment."""
        login = self.get_other_page_helper("login")
        if not login.is_visible("landing_view", timeout=2):
            login.click("deployment_banner_button", timeout=10)
        login.click("own_platform_button", timeout=10)
        if not self.is_visible("button_update_config", timeout=10):
            raise RuntimeError("Config Scan screen did not open from the Private deployment option")
        return self

    def switch_via_qr(self, sdk, config, per_test_debug_dir, platform="android", settle=25):
        """Scan the {sdk, config} QR and trust the deployment; an unread QR fails here and stays on screen."""
        self.open_config_scan()
        ScanWindow.acquire(owner=f"config scanner open on {platform}")
        self.click("button_update_config", timeout=10)
        self.get_other_page_helper("permissions").handle_all_permissions(action="allow", timeout=6)
        payload = json.dumps({"sdk": sdk, "config": config}, separators=(",", ":"))
        QrDisplay.show(payload, per_test_debug_dir.root, platform=platform)
        outcome = self._wait_for_qr_read()
        if outcome is None:
            raise RuntimeError(f"The app did not read the config QR within {CONFIG_QR_READ_TIMEOUT_S}s")
        QrDisplay.close()
        if outcome == "button_confirm_dialog":
            self.click("button_confirm_dialog")
        if not self.is_visible("text_config_scan_success", timeout=settle):
            if self.is_visible("text_config_scan_error", timeout=1):
                raise RuntimeError(f"Config scan failed: {self.get_text('text_config_scan_error')}")
            logger.warning("No success/error view within %ss; app may already be restarting", settle)
        return self

    def _wait_for_qr_read(self):
        """The first view the app shows once it has read the QR, or None when it never reads it."""
        deadline = time.time() + CONFIG_QR_READ_TIMEOUT_S
        while time.time() < deadline:
            for view in ("button_confirm_dialog", "text_config_scan_success", "text_config_scan_error"):
                if self.is_visible(view, timeout=1):
                    return view
        return None

    def active_sdk(self, timeout=10):
        """Read the Active SDK value shown on the Config Scan info screen."""
        self.open_config_scan()
        return self.get_text("text_active_sdk", timeout=timeout)
