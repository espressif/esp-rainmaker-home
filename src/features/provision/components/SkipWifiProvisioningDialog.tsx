/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { useTranslation } from "react-i18next";
import { ConfirmationDialog } from "@shared/components";
import type { SkipWifiDialogProps } from "@features/provision/hooks/useSkipWifiProvisioningOffer";

/**
 * Prompt shown after session establishment when firmware supports BLE-only onboarding.
 */
export const SkipWifiProvisioningDialog = ({
  open,
  onSkipWifi,
  onContinueWifi,
}: SkipWifiDialogProps) => {
  const { t } = useTranslation();

  return (
    <ConfirmationDialog
      open={open}
      title={t("device.provision.skipWifi.title")}
      description={t("device.provision.skipWifi.message")}
      confirmText={t("device.provision.skipWifi.yes")}
      cancelText={t("device.provision.skipWifi.no")}
      onConfirm={onSkipWifi}
      onCancel={onContinueWifi}
      qaId="dialog_skip_wifi_provisioning"
    />
  );
};
