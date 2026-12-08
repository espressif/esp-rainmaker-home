/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Re-exports the BLE discovery lifecycle (shared by every SDK adaptor; the
 * active adaptor registers its SDK) so feature code does not import adaptors.
 */
export {
  startBleDiscovery,
  stopBleDiscovery,
  onBleDiscoveryHomeRefresh,
} from "@sdk-adaptors/shared/bleDiscovery";
