/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComponentProps, useMemo, useRef } from "react";
import {
  ActivityIndicator,
  View,
  Text,
  Image,
  TouchableOpacity,
  ImageSourcePropType,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { globalStyles } from "@shared/theme/globalStyleSheet";
import { tokens } from "@shared/theme/tokens";

import { useLogin, useSignInTerms } from "@features/auth/hooks";
import { getAuthAllowedUsernameTypes } from "@features/auth/utils/authHelper";
import { getEnabledOAuthProviders, isEspSsoSignIn } from "@config/features.config";
import { isCnRegion } from "@config/region.config";
import { DEPLOYMENT_KIND, useDeploymentBranding } from "@features/landing";

import {
  ScreenWrapper,
  Input,
  Button,
  Logo,
  ConfirmationDialog,
} from "@shared/components";
import {
  AppVersionText,
  ConsentCheckbox,
  OAuthLoadingOverlay,
} from "@features/auth/components";
import { testProps } from "@shared/utils/testProps";
import {
  AUTO_COMPLETE_PASSWORD,
  AUTO_COMPLETE_USERNAME,
  IMPORTANT_FOR_AUTOFILL_YES,
  OAUTH_PROVIDER_APPLE,
  OAUTH_PROVIDER_GOOGLE,
  OAUTH_PROVIDER_ESP_SSO,
  OAUTH_PROVIDER_WECHAT,
  TEXT_CONTENT_TYPE_PASSWORD,
  TEXT_CONTENT_TYPE_USERNAME,
} from "@shared/utils/constants";

import google from "@assets/images/google.png";
import signinwithapple from "@assets/images/apple.png";
import wechat from "@assets/images/wechat.png";

const OAUTH_PROVIDER_IMAGES: Record<string, ImageSourcePropType> = {
  [OAUTH_PROVIDER_GOOGLE]: google,
  [OAUTH_PROVIDER_APPLE]: signinwithapple,
  [OAUTH_PROVIDER_WECHAT]: wechat,
};

// Per-provider metadata for the CN OAuth-only tiles: brand name (not
// translated), brand color for the icon circle, and the Ionicons brand glyph.
const OAUTH_TILE_META: Record<
  string,
  { label: string; color: string; icon: ComponentProps<typeof Ionicons>["name"] }
> = {
  [OAUTH_PROVIDER_GOOGLE]: { label: "Google", color: "#DB4437", icon: "logo-google" },
  [OAUTH_PROVIDER_APPLE]: { label: "Apple", color: "#000000", icon: "logo-apple" },
  [OAUTH_PROVIDER_WECHAT]: { label: "WeChat", color: "#07C160", icon: "logo-wechat" },
};

/**
 * Renders the login screen UI section.
 */
export function LoginScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const ENABLED_OAUTH_PROVIDERS = getEnabledOAuthProviders();

  const {
    email,
    password,
    usernameParam,
    authFieldsKey,
    isEmailValid,
    isPasswordValid,
    isLoading,
    isOAuthLoading,
    pendingOAuthProvider,
    showConfigResetDialog,
    isConfigResetting,
    setShowConfigResetDialog,
    emailValidator,
    passwordValidator,
    handleEmailChange,
    handlePasswordChange,
    login,
    forgotPwd,
    oauthLogin,
    handleCancelOAuth,
    handleConfigReset,
    confirmConfigReset,
    getCurrentFriendlyMessage,
  } = useLogin();

  const passwordInputRef = useRef<TextInput>(null);

  // CN-region builds omit the email / password credential login. Only the
  // remaining login options (e.g. OAuth / sign-up) are shown.
  const hideCredentialLogin = isCnRegion();

  // Deployment logo and label for the Logo caption. The label shows when there
  // is no logo image, and is the image's accessibility label when there is one.
  // A null kind (no backend picked yet, or selector disabled) hides the
  // change-deployment link.
  const { currentDeploymentKind, deploymentLabel, deploymentLogo } =
    useDeploymentBranding();

  // With the ESP SSO provider, its two buttons replace the credential form,
  // forgot-password, the other providers and sign-up.
  const showEspressifSignIn = isEspSsoSignIn();

  // Espressif's terms tick, on the RainMaker Neo deployment only.
  const {
    showTermsTick,
    showAnotherAccount,
    isTicked: isTermsTicked,
    canSignIn,
    toggleTick: toggleTermsTick,
    saveTermsAccepted,
  } = useSignInTerms(
    showEspressifSignIn && currentDeploymentKind === DEPLOYMENT_KIND.RMNEO,
  );

  /**
   * Opens the Espressif sign-in page; saves the terms acceptance once signed in.
   * `askForAccount` sends prompt=login, so the page asks for the account even
   * when the browser remembers one (first sign-in and "Use another account").
   */
  const signInWithEspressif = async (askForAccount: boolean) => {
    const signedIn = await oauthLogin(
      OAUTH_PROVIDER_ESP_SSO,
      askForAccount ? { forceReauth: true } : undefined,
    );
    if (signedIn) {
      await saveTermsAccepted();
    }
  };

  const usernameFieldProps = useMemo(() => {
    const allowsPhone = getAuthAllowedUsernameTypes().includes("phone");
    return {
      placeholder: allowsPhone
        ? t("auth.shared.emailOrPhonePlaceholder")
        : t("auth.shared.emailPlaceholder"),
      inputMode: (allowsPhone ? "text" : "email") as "text" | "email",
      keyboardType: allowsPhone ? ("default" as const) : ("email-address" as const),
    };
  }, [t]);

  return (
    <ScreenWrapper style={globalStyles.screenWrapper} excludeTop={false}>
      {isOAuthLoading ? (
        <OAuthLoadingOverlay
          onClose={handleCancelOAuth}
          message={t("auth.login.settingUpAccount")}
          progressMessage={getCurrentFriendlyMessage()}
        />
      ) : (
        <>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={globalStyles.authKeyboardView}
            keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
          >
            <ScrollView
              {...testProps("view_login")}
              contentContainerStyle={[
                globalStyles.scrollViewContent,
                globalStyles.authScrollViewContentWithPadding,
              ]}
              keyboardShouldPersistTaps="handled"
            >
              <Logo
                qaId="logo_login"
                caption={deploymentLabel}
                captionSource={deploymentLogo}
                onConfigTrigger={() =>
                  router.push("/(config)/ConfigScan" as never)
                }
                onConfigReset={handleConfigReset}
              />

          {/* Change-deployment link; the caption above names the deployment. */}
          {currentDeploymentKind && (
            <TouchableOpacity
              {...testProps("button_deployment_banner")}
              onPress={() => router.push("/(landing)/Landing" as never)}
              style={globalStyles.deploymentLink}
              activeOpacity={0.7}
            >
              <Text
                {...testProps("text_deployment_banner_change")}
                style={[
                  globalStyles.deploymentLinkText,
                  globalStyles.deploymentLinkAction,
                ]}
              >
                {t("auth.login.deploymentBanner.change")}
              </Text>
            </TouchableOpacity>
          )}

          {/* ESP RainMaker Neo accepts existing ESP RainMaker accounts; say so
              before the user assumes they need to sign up again. Sits last so
              it reads as help for the fields below rather than competing with
              the brand lockup. Hidden under SSO — there is nothing to type. */}
          {currentDeploymentKind === DEPLOYMENT_KIND.RMNEO && !showEspressifSignIn && (
            <Text
              {...testProps("text_neo_credentials_hint")}
              style={globalStyles.deploymentHint}
            >
              {t("auth.login.neoCredentialsHint")}
            </Text>
          )}

          <View
            style={globalStyles.inputContainer}
            {...testProps("view_input_login")}
          >
            {showEspressifSignIn && (
              <>
                {showTermsTick && (
                  <ConsentCheckbox
                    checked={isTermsTicked}
                    onToggle={toggleTermsTick}
                    consentText={t("auth.login.ssoTermsText")}
                    termsLabel={t("layout.shared.termsOfUse")}
                    andLabel={t("auth.signup.consentAnd")}
                    privacyLabel={t("layout.shared.privacyPolicy")}
                  />
                )}
                <Button
                  label={t("auth.login.ssoButton")}
                  disabled={pendingOAuthProvider !== null || !canSignIn}
                  isLoading={pendingOAuthProvider === OAUTH_PROVIDER_ESP_SSO}
                  onPress={() => signInWithEspressif(showTermsTick)}
                  style={globalStyles.signInButton}
                  qaId="button_login_sso"
                />
                {showAnotherAccount && (
                  <TouchableOpacity
                    onPress={() => signInWithEspressif(true)}
                    disabled={pendingOAuthProvider !== null}
                    style={globalStyles.ssoOtherAccountButton}
                    {...testProps("link_login_sso_use_different_account")}
                  >
                    <Text style={globalStyles.ssoOtherAccountText}>
                      {t("auth.login.ssoUseDifferentAccount")}
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            )}

            {!showEspressifSignIn && !hideCredentialLogin && (
              <>
                <Input
                  key={`login-email-${authFieldsKey}-${usernameParam || "n"}`}
                  icon="mail-open"
                  placeholder={usernameFieldProps.placeholder}
                  initialValue={email}
                  onFieldChange={handleEmailChange}
                  validator={emailValidator}
                  validateOnBlur={true}
                  inputMode={usernameFieldProps.inputMode}
                  keyboardType={usernameFieldProps.keyboardType}
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType={TEXT_CONTENT_TYPE_USERNAME}
                  autoComplete={AUTO_COMPLETE_USERNAME}
                  importantForAutofill={IMPORTANT_FOR_AUTOFILL_YES}
                  returnKeyType="next"
                  onSubmitEditing={() => {
                    if (isEmailValid) {
                      passwordInputRef.current?.focus();
                    }
                  }}
                  qaId="email"
                />

                <Input
                  ref={passwordInputRef}
                  key={`login-pw-${authFieldsKey}`}
                  icon="lock-closed"
                  placeholder={t("auth.shared.passwordPlaceholder")}
                  isPassword={true}
                  initialValue={password}
                  onFieldChange={handlePasswordChange}
                  validator={passwordValidator}
                  validateOnBlur={true}
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType={TEXT_CONTENT_TYPE_PASSWORD}
                  autoComplete={AUTO_COMPLETE_PASSWORD}
                  importantForAutofill={IMPORTANT_FOR_AUTOFILL_YES}
                  returnKeyType="go"
                  onSubmitEditing={() => {
                    if (isEmailValid && isPasswordValid && !isLoading) {
                      void login();
                    }
                  }}
                  qaId="password"
                />

                <Button
                  label={t("auth.login.signInButton")}
                  disabled={!isEmailValid || !isPasswordValid || isLoading}
                  onPress={login}
                  style={globalStyles.signInButton}
                  isLoading={isLoading}
                  qaId="button_login"
                />
              </>
            )}

            {!showEspressifSignIn && !hideCredentialLogin && (
              <TouchableOpacity
                {...testProps("button_forgot_password")}
                onPress={forgotPwd}
              >
                <Text
                  {...testProps("text_forgot_password")}
                  style={globalStyles.forgotPasswordText}
                >
                  {t("auth.login.forgotPassword")}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {!showEspressifSignIn && ENABLED_OAUTH_PROVIDERS.length > 0 &&
            (hideCredentialLogin ? (
              // CN / OAuth-only: providers are the primary login, shown as
              // full-width tiles (icon + label + chevron) under a heading.
              <View
                style={globalStyles.oauthTilesSection}
                {...testProps("view_3plogin")}
              >
                <Text style={globalStyles.oauthTilesHeading}>
                  {t("auth.login.signInToContinue")}
                </Text>
                <Text style={globalStyles.oauthTilesSubheading}>
                  {t("auth.login.chooseSignInMethod")}
                </Text>
                {ENABLED_OAUTH_PROVIDERS.map((provider) => {
                  const key = provider.toLocaleLowerCase();
                  const meta = OAUTH_TILE_META[key];
                  const isPending = pendingOAuthProvider === provider;
                  return (
                    <TouchableOpacity
                      key={provider}
                      onPress={() => oauthLogin(provider)}
                      disabled={pendingOAuthProvider !== null}
                      style={[
                        globalStyles.oauthButtonFull,
                        { backgroundColor: meta?.color ?? tokens.colors.primary },
                        pendingOAuthProvider !== null && !isPending
                          ? globalStyles.oauthButtonDimmed
                          : null,
                      ]}
                      {...testProps(`button_3p_${provider}`)}
                    >
                      {isPending ? (
                        <ActivityIndicator
                          size="small"
                          color={tokens.colors.white}
                          {...testProps(`loader_3p_${provider}`)}
                        />
                      ) : (
                        <Ionicons
                          name={meta?.icon ?? "person-circle"}
                          size={20}
                          color={tokens.colors.white}
                          {...testProps(`image_3p_${provider}`)}
                        />
                      )}
                      <Text style={globalStyles.oauthButtonFullText}>
                        {t("auth.login.continueWith", {
                          provider: meta?.label ?? provider,
                        })}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              // Global: credential login is primary; OAuth is a secondary row of icons.
              <>
                <Text
                  {...testProps("text_3plogin")}
                  style={globalStyles.thirdLoginText}
                >
                  {t("auth.login.thirdPartyLogin")}
                </Text>
                <View
                  {...testProps("view_3plogin")}
                  style={globalStyles.oauthContainer}
                >
                  {ENABLED_OAUTH_PROVIDERS.map((provider) => {
                    const isPending = pendingOAuthProvider === provider;
                    return (
                      <TouchableOpacity
                        key={provider}
                        onPress={() => oauthLogin(provider)}
                        // Any attempt in flight disables the whole row: the
                        // provider's own sheet is up, so a second tap would
                        // race it.
                        disabled={pendingOAuthProvider !== null}
                        style={[
                          globalStyles.oauthButton,
                          pendingOAuthProvider !== null && !isPending
                            ? globalStyles.oauthButtonDimmed
                            : null,
                        ]}
                        {...testProps(`button_3p_${provider}`)}
                      >
                        {isPending ? (
                          <ActivityIndicator
                            size="small"
                            color={tokens.colors.primary}
                            {...testProps(`loader_3p_${provider}`)}
                          />
                        ) : (
                          <Image
                            {...testProps(`image_3p_${provider}`)}
                            source={
                              OAUTH_PROVIDER_IMAGES[provider.toLocaleLowerCase()]
                            }
                            style={globalStyles.oauthImage}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ))}

              {!showEspressifSignIn && !hideCredentialLogin && (
                <TouchableOpacity
                  {...testProps("button_signup")}
                  onPress={() => router.push("/(auth)/Signup")}
                >
                  <Text
                    {...testProps("text_signup")}
                    style={globalStyles.linkText}
                  >
                    {t("auth.login.navigateToSignUp")}
                  </Text>
                </TouchableOpacity>
              )}
            </ScrollView>
          </KeyboardAvoidingView>

          <AppVersionText testId="text_app_version_login" />
        </>
      )}

      <ConfirmationDialog
        open={showConfigResetDialog}
        title={t("config.reset.title")}
        description={t("config.reset.message")}
        confirmText={t("config.reset.confirmButton")}
        cancelText={t("layout.shared.cancel")}
        onConfirm={confirmConfigReset}
        onCancel={() => setShowConfigResetDialog(false)}
        confirmColor={tokens.colors.red}
        isLoading={isConfigResetting}
        qaId="config_reset"
      />
    </ScreenWrapper>
  );
}
