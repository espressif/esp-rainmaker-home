/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

@interface RCT_EXTERN_MODULE(ESPBleDiscoveryModule, RCTEventEmitter)

RCT_EXTERN_METHOD(startMonitor:(NSDictionary *)settings)
RCT_EXTERN_METHOD(stopMonitor)

@end
