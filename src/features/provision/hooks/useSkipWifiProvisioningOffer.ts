/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useState } from "react";
import { useRouter } from "expo-router";
import { getFeatures } from "@config/features.config";
import type { ESPCDFProvisioningDevice } from "@store";
import { navigateToBleProvision } from "@features/provision/utils/provisionNavigation";

interface SkipWifiPendingAction {
  pop?: string;
  onContinueWifi: () => void;
}

export interface SkipWifiDialogProps {
  open: boolean;
  onSkipWifi: () => void;
  onContinueWifi: () => void;
}

/**
 * Offers skip-Wi-Fi onboarding when firmware supports BLE control + chal-resp.
 * Returns dialog props for {@link SkipWifiProvisioningDialog}.
 */
export function useSkipWifiProvisioningOffer() {
  const router = useRouter();
  const [pending, setPending] = useState<SkipWifiPendingAction | null>(null);

  const offerIfSupported = useCallback(
    async (
      device: ESPCDFProvisioningDevice,
      pop: string | undefined,
      onContinueWifi: () => void
    ) => {
      if (!getFeatures().bleOnlyProvisioning) {
        onContinueWifi();
        return;
      }

      try {
        const supported = await device.checkBleControlSupport();
        if (!supported) {
          onContinueWifi();
          return;
        }
      } catch {
        onContinueWifi();
        return;
      }

      setPending({ pop, onContinueWifi });
    },
    []
  );

  const handleSkipWifi = useCallback(() => {
    const pop = pending?.pop;
    setPending(null);
    navigateToBleProvision(router, pop);
  }, [pending, router]);

  const handleContinueWifi = useCallback(() => {
    const action = pending?.onContinueWifi;
    setPending(null);
    action?.();
  }, [pending]);

  const skipWifiDialogProps: SkipWifiDialogProps = {
    open: pending !== null,
    onSkipWifi: handleSkipWifi,
    onContinueWifi: handleContinueWifi,
  };

  return { offerIfSupported, skipWifiDialogProps };
}
