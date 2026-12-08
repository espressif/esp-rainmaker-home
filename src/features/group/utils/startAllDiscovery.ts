/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ESPCDF } from "@store";
import { startNodeLocalDiscovery } from "@features/group/utils/localDiscovery";
import { startMatterLocalDiscovery } from "@features/matter/utils/matterLocalDiscovery";
import { startBleDiscovery } from "@integrations/bleDiscovery";

/**
 * Starts every discovery for the current home: RainMaker LAN, Matter LAN and BLE.
 * Each one is idempotent and checks its own feature flag.
 * @param store - Store whose current home is discovered.
 */
export function startAllDiscovery(store: ESPCDF): void {
  startNodeLocalDiscovery(store);
  startMatterLocalDiscovery(store);
  startBleDiscovery(store);
}
