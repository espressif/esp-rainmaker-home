# SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
#
# SPDX-License-Identifier: Apache-2.0
#

"""Config-scan page helper: switch the app to a private deployment by scanning a config QR from the Landing screen's Private deployment option."""

import json
import logging

from hardware.qr import QrDisplay

from .base import BasePage

logger = logging.getLogger(__name__)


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
        """Show the {sdk, config} QR, then open config scan for the camera, trust the deployment, and wait for it to apply."""
        payload = json.dumps({"sdk": sdk, "config": config}, separators=(",", ":"))
        QrDisplay.show(payload, per_test_debug_dir.root, platform=platform)
        try:
            self.open_config_scan()
            self.click("button_update_config", timeout=10)
            self.get_other_page_helper("permissions").handle_all_permissions(action="allow", timeout=6)
            if self.is_visible("button_confirm_dialog", timeout=settle):
                self.click("button_confirm_dialog")
            if not self.is_visible("text_config_scan_success", timeout=settle):
                if self.is_visible("text_config_scan_error", timeout=1):
                    raise RuntimeError(f"Config scan failed: {self.get_text('text_config_scan_error')}")
                logger.warning("No success/error view within %ss; app may already be restarting", settle)
        finally:
            QrDisplay.close()
        return self

    def active_sdk(self, timeout=10):
        """Read the Active SDK value shown on the Config Scan info screen."""
        self.open_config_scan()
        return self.get_text("text_active_sdk", timeout=timeout)
