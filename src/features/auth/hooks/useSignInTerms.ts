/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from "react";

import { runtimeConfigManager } from "@config/runtime.config";

/**
 * First sign-in on a deployment that asks for the terms: shows the terms tick
 * and only the main sign-in button, which asks for the account. The acceptance
 * is saved after a sign-in, so later visits (after a logout) show both buttons
 * and no tick.
 * @param isRequired - Whether this sign-in screen asks for the terms
 */
export function useSignInTerms(isRequired: boolean) {
  const [wasAccepted] = useState(() => runtimeConfigManager.areTermsAccepted);
  const [isTicked, setIsTicked] = useState(false);

  const isFirstSignIn = isRequired && !wasAccepted;

  /** Saves the acceptance after a first sign-in. */
  const saveTermsAccepted = async () => {
    if (!isFirstSignIn) return;
    try {
      await runtimeConfigManager.acceptTerms();
    } catch (error: unknown) {
      console.warn("[Login] Could not save the terms acceptance:", error);
    }
  };

  return {
    showTermsTick: isFirstSignIn,
    showAnotherAccount: !isFirstSignIn,
    isTicked,
    canSignIn: !isFirstSignIn || isTicked,
    toggleTick: () => setIsTicked((ticked) => !ticked),
    saveTermsAccepted,
  };
}
