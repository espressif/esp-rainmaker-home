/*
 * SPDX-FileCopyrightText: 2025 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ESPProvisionAdapterInterface } from "@store";
import { NativeModules } from "react-native";
const { ESPProvModule } = NativeModules;

/**
 * Native provisioning module: the CDF adapter contract plus app-only methods.
 */
export interface ESPProvModuleInterface extends ESPProvisionAdapterInterface {
  /**
   * PoP that authenticated the live provisioning session.
   * @param deviceName - Advertised provisioning name (`PROV_…`)
   * @returns The PoP, or an empty string when the session has none.
   */
  getProofOfPossession(deviceName: string): Promise<string>;
}

export default ESPProvModule as ESPProvModuleInterface;
