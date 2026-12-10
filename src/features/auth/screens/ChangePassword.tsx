/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { useRef } from "react";
import {
  View,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useTranslation } from "react-i18next";

import { globalStyles } from "@shared/theme/globalStyleSheet";
import { useDeploymentBranding } from "@features/landing";

import { useChangePassword } from "@features/auth/hooks";

import {
  ScreenWrapper,
  Header,
  Input,
  Button,
  Logo,
  ConfirmationDialog,
} from "@shared/components";
import { testProps } from "@shared/utils/testProps";
import {
  AUTO_COMPLETE_NEW_PASSWORD,
  AUTO_COMPLETE_PASSWORD,
  IMPORTANT_FOR_AUTOFILL_YES,
  TEXT_CONTENT_TYPE_NEW_PASSWORD,
  TEXT_CONTENT_TYPE_PASSWORD,
} from "@shared/utils/constants";

/**
 * Renders the change password screen UI section.
 */
export function ChangePasswordScreen() {
  const { t } = useTranslation();
  const {
    oldPassword,
    newPassword,
    confirmPassword,
    isOldPasswordValid,
    isNewPasswordValid,
    isConfirmPasswordValid,
    isLoading,
    oldPasswordValidator,
    newPasswordValidator,
    confirmPasswordValidator,
    handleOldPasswordChange,
    handleNewPasswordChange,
    handleConfirmPasswordChange,
    handleUpdatePassword,
    isEspressifAccount,
    isAccountWarningOpen,
    confirmAccountWarning,
    cancelAccountWarning,
  } = useChangePassword();

  const newPasswordInputRef = useRef<TextInput>(null);
  const confirmPasswordInputRef = useRef<TextInput>(null);

  // The deployment's mark, left out for an Espressif account.
  const { deploymentLabel, deploymentLogo } = useDeploymentBranding();
  const logoCaption = isEspressifAccount
    ? {}
    : { caption: deploymentLabel, captionSource: deploymentLogo };

  const isFormValid =
    isOldPasswordValid &&
    isNewPasswordValid &&
    isConfirmPasswordValid &&
    !!oldPassword &&
    !!newPassword &&
    !!confirmPassword &&
    !isLoading;

  return (
    <>
      <Header
        label={t("auth.changePassword.title")}
        showBack
        qaId="header_change_password"
      />
      <ScreenWrapper
        style={globalStyles.screenWrapper}
        qaId="screen_wrapper_change_password"
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={globalStyles.authKeyboardView}
          keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
        >
          <ScrollView
            {...testProps("view_change_password")}
            contentContainerStyle={[
              globalStyles.scrollViewContent,
              globalStyles.authScrollViewContentWithPadding,
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <Logo qaId="logo_change_password" {...logoCaption} />
            <View
              {...testProps("view_input_change_password")}
              style={globalStyles.inputContainer}
            >
              <Input
                isPassword
                icon="lock-closed"
                placeholder={t(
                  "auth.changePassword.currentPasswordPlaceholder"
                )}
                onFieldChange={handleOldPasswordChange}
                validator={oldPasswordValidator}
                validateOnChange={true}
                debounceDelay={500}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType={TEXT_CONTENT_TYPE_PASSWORD}
                autoComplete={AUTO_COMPLETE_PASSWORD}
                importantForAutofill={IMPORTANT_FOR_AUTOFILL_YES}
                returnKeyType="next"
                onSubmitEditing={() => {
                  if (isOldPasswordValid) {
                    newPasswordInputRef.current?.focus();
                  }
                }}
                qaId="current_password"
              />
              <Input
                ref={newPasswordInputRef}
                isPassword
                icon="lock-closed"
                placeholder={t("auth.shared.newPasswordPlaceholder")}
                onFieldChange={handleNewPasswordChange}
                validator={newPasswordValidator}
                validateOnChange={true}
                debounceDelay={500}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType={TEXT_CONTENT_TYPE_NEW_PASSWORD}
                autoComplete={AUTO_COMPLETE_NEW_PASSWORD}
                importantForAutofill={IMPORTANT_FOR_AUTOFILL_YES}
                returnKeyType="next"
                onSubmitEditing={() => {
                  if (isNewPasswordValid) {
                    confirmPasswordInputRef.current?.focus();
                  }
                }}
                qaId="new_password"
              />
              <Input
                key={newPassword}
                ref={confirmPasswordInputRef}
                isPassword
                icon="lock-closed"
                placeholder={t("auth.shared.confirmPasswordPlaceholder")}
                initialValue={confirmPassword}
                onFieldChange={handleConfirmPasswordChange}
                validator={confirmPasswordValidator}
                validateOnChange={true}
                debounceDelay={50}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType={TEXT_CONTENT_TYPE_NEW_PASSWORD}
                autoComplete={AUTO_COMPLETE_NEW_PASSWORD}
                importantForAutofill={IMPORTANT_FOR_AUTOFILL_YES}
                returnKeyType="go"
                onSubmitEditing={() => {
                  if (isFormValid) {
                    handleUpdatePassword();
                  }
                }}
                qaId="confirm_password"
              />
              <Button
                label={t("auth.changePassword.updateButton")}
                onPress={handleUpdatePassword}
                disabled={!isFormValid}
                style={globalStyles.signInButton}
                isLoading={isLoading}
                qaId="button_update_change_password"
              />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </ScreenWrapper>
      <ConfirmationDialog
        open={isAccountWarningOpen}
        title={t("auth.changePassword.accountWarning.title")}
        description={t("auth.changePassword.accountWarning.message")}
        confirmText={t("auth.changePassword.accountWarning.confirmButton")}
        cancelText={t("layout.shared.cancel")}
        onConfirm={confirmAccountWarning}
        onCancel={cancelAccountWarning}
        qaId="change_password_account_warning"
      />
    </>
  );
}
