# SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
#
# SPDX-License-Identifier: Apache-2.0
#

"""Third-Party (OAuth) Login Page Helper — drives the external auth surface (Chrome tab / iOS auth sheet)."""
import logging
import time

from .base import BasePage

logger = logging.getLogger(__name__)

PROVIDER_BUTTONS = {
    "google": "google_login_button",
    "apple": "apple_login_button",
}

AUTH_BLOCKERS = (
    "This browser or app may not be secure",
    "Couldn't sign you in",
    "Verify it's you",
    "unusual activity",
)

TWO_FACTOR_MARKERS = (
    "2-Step Verification",
    "Two-factor authentication",
)

CHROME_FIRST_RUN_DISMISSALS = (
    "Stay signed out",
    "Use without an account",
    "No thanks",
    "Accept & continue",
)

# The Chrome sign-in/sync promo covers the provider form; decline it rather than signing Chrome in.
CHROME_SIGNIN_PROMO_MARKERS = ("Sign in to Chrome", "Turn on sync", "Use Chrome without an account")
CHROME_SIGNIN_PROMO_DECLINES = ("Skip", "No thanks", "Cancel")

GOOGLE_PLAY_SERVICES = "com.google.android.gms"
GOOGLE_ACCOUNT_NAME = f"{GOOGLE_PLAY_SERVICES}:id/account_name"
GOOGLE_CONSENT_AGREE = f"{GOOGLE_PLAY_SERVICES}:id/agree_and_share_button"

# Espressif sign-in page (RainMaker Neo): link, button and heading texts.
ESPRESSIF_SIGN_IN = "Sign in"
ESPRESSIF_CREATE_ACCOUNT_LINK = "Create an account"
ESPRESSIF_CREATE_ACCOUNT_SUBMIT = "Create account"
ESPRESSIF_VERIFY_HEADING = "Verify your account"
ESPRESSIF_CODE_SUBMIT = "Continue"
ESPRESSIF_VERIFIED_TEXT = "Your account is verified"

# iOS Password AutoFill sheet that covers a web form when the phone has a saved password.
IOS_AUTOFILL_FILL_BUTTON = "FillPasswordButton"
IOS_AUTOFILL_CLOSE_BUTTON = "xmark"
IOS_KEYBOARD_DONE = "Done"

AUTH_PAGE_MARKERS = (
    "Choose an account",
    "Sign in with",
    "Apple Account",
) + TWO_FACTOR_MARKERS


class OauthLogin(BasePage):
    def __init__(self, driver, page_helper_manager=None):
        super().__init__(driver, page_helper_manager)

    def tap_provider(self, provider):
        """Tap the Google/Apple button on the login screen; on iOS also accept the system 'Wants to Use ... to Sign In' consent alert."""
        button = PROVIDER_BUTTONS.get(provider.lower())
        if not button:
            raise ValueError(f"Unknown oauth provider: {provider}")
        login = self.get_other_page_helper('login')
        perms = self.get_other_page_helper('permissions')
        if perms.any_system_alert_present(timeout=2):
            perms.handle_all_permissions(action="allow", timeout=5)
        self._ios_dismiss_local_network_dialog()
        assert login.check_screen_displayed(timeout=5), "Not on login screen"
        logger.info("Tapping third-party login button for %s", provider)
        login.click(button)
        if self.platform == "ios":
            self._ios_consent("Continue", timeout=10)
        return self

    def wait_for_auth_page(self, provider, timeout=45):
        """Wait until the external auth surface is showing the provider's login content."""
        start = time.time()
        deadline = start + timeout
        reloaded = False
        while time.time() < deadline:
            if self._dismiss_chrome_first_run():
                continue
            if self._dismiss_google_passkey():
                continue
            if self.platform == "ios":
                self._ios_dismiss_local_network_dialog()
                self._ios_consent("Continue", timeout=1)
                if provider.lower() == "apple" and self._ios_native_apple_sheet_present():
                    logger.info("Native Sign in with Apple sheet is displayed")
                    return True
                if not reloaded and time.time() - start > 20 and "IsPageLoaded=false" in self.driver.page_source \
                        and self.is_visible("accessibility_id", "ReloadButton", timeout=1):
                    logger.info("%s auth page stuck loading; tapping Reload", provider)
                    self.click("accessibility_id", "ReloadButton", timeout=3)
                    reloaded = True
                    time.sleep(3)
                    continue
            self._assert_no_redirect_chooser()
            if self.platform == "android" and not self._in_auth_surface():
                time.sleep(0.5)
                continue
            if self._find_text_field() is not None or self._find_password_field() is not None \
                    or self._text_visible(AUTH_PAGE_MARKERS, timeout=1):
                logger.info("%s auth page is displayed", provider)
                return True
            time.sleep(0.5)
        return False

    def cancel_auth(self):
        """Abort the external auth surface and land back on the app's login screen."""
        logger.info("Cancelling third-party login")
        if self.platform == "android":
            if self.is_visible("chrome_close_button", timeout=3):
                self.click("chrome_close_button")
            else:
                self.driver.back()
        else:
            if self._ios_native_apple_sheet_present():
                self._ios_native_apple_sheet_tap("close") or self._ios_native_apple_sheet_tap("Close")
            elif not self._ios_consent("Cancel", timeout=3) and self.is_visible("ios_consent_cancel", timeout=3):
                self.click("ios_consent_cancel")
        login = self.get_other_page_helper('login')
        end = time.time() + 15
        while time.time() < end:
            if login.check_screen_displayed(timeout=2):
                return self
            if self.platform == "android" and self._in_auth_surface():
                self.driver.back()
            elif self.platform == "ios":
                if not self._ios_consent("Cancel", timeout=1) and self.is_visible("ios_consent_cancel", timeout=1):
                    self.click("ios_consent_cancel")
            time.sleep(0.5)
        raise RuntimeError("Did not return to login screen after cancelling oauth")

    def perform_auth(self, provider, email, password, totp_secret=None, device_account=None, timeout=120):
        """Complete the provider's login and wait until the app regains the foreground; `device_account` is the phone's own Google account picked in the native Android sign-in sheet."""
        logger.info("Performing %s authentication for %s", provider, device_account or email)
        if provider.lower() == "apple":
            return self._perform_apple_auth(email, password, timeout)
        return self._perform_google_auth(email, password, totp_secret, timeout, device_account=device_account)

    def _perform_google_auth(self, email, password, totp_secret, timeout, device_account=None):
        """Google login: the native Play-services account picker (Android) or the web chooser / email / password (dismissing any re-appearing Credential-Manager passkey sheet), then consent, TOTP 2FA or the risk-based device prompt, until the app regains the foreground."""
        deadline = time.time() + timeout
        email_done = password_done = totp_done = totp_started = False
        while time.time() < deadline:
            self._assert_no_redirect_chooser()
            if not self._in_auth_surface():
                if self._dismiss_google_passkey() or self._approve_google_device_prompt():
                    continue
                logger.info("Auth surface closed; oauth redirect handed back to the app")
                return self
            if not email_done and self._pick_google_device_account(device_account or email):
                email_done = password_done = True
                continue
            if self._agree_google_native_consent():
                continue
            # Chrome first-run and the Credential-Manager passkey sheet only precede the completed password; skip once past.
            if not password_done and self._dismiss_chrome_first_run():
                continue
            if not password_done and self._dismiss_google_passkey():
                continue
            blocker = self._detect_blocker()
            if blocker:
                raise RuntimeError(f"google blocked automated login: '{blocker}'")
            if password_done and not totp_done and self._text_visible(TWO_FACTOR_MARKERS, timeout=1):
                if not totp_secret:
                    raise RuntimeError(
                        "google requires 2FA and no totp_secret is configured; "
                        "enroll an authenticator app on the account and set "
                        "GOOGLE_OAUTH_TOTP_SECRET in ~/.esp_test_secrets.env")
                if not totp_started:
                    # device-push default needs the multi-step Try-another-way -> authenticator -> code detour; give it budget.
                    deadline = max(deadline, time.time() + 90)
                    totp_started = True
                totp_done = self._handle_totp_challenge(totp_secret)
                continue
            if not password_done:
                if not email_done and self._text_visible(("Choose an account",), timeout=1) \
                        and self._text_visible((email,), timeout=1):
                    logger.info("Account chooser shown; selecting %s", email)
                    self._tap_text(email)
                    time.sleep(2)
                    continue
                password_field = self._find_password_field()
                if password_field is not None:
                    logger.info("Entering google password")
                    self._type_and_submit(password_field, password, ("Next", "Continue", "Sign in", "Sign In"))
                    password_done = True
                    time.sleep(3)
                    continue
                if not email_done and password_field is None:
                    field = self._find_text_field()
                    if field is not None:
                        logger.info("Entering google email")
                        self._type_and_submit(field, email, ("Next", "Continue"))
                        email_done = True
                        time.sleep(3)
                        continue
            if self.platform == "ios" and self._tap_any(("Scroll down",), quiet=True):
                logger.info("Google consent page: scrolled toward its Continue button")
                time.sleep(1)
                continue
            self._tap_any(("Continue", "I agree", "Allow", "Next"), quiet=True)
            time.sleep(1)
        return self._finish_auth("google", timeout)

    def _in_google_native_sheet(self):
        """Android native Google sign-in: the Play-services sheet owns the screen."""
        if self.platform != "android":
            return False
        try:
            return self.driver.current_package == GOOGLE_PLAY_SERVICES
        except Exception:
            return False

    def _agree_google_native_consent(self):
        """Android native Google sign-in: accept the first-time 'Allow Google to sign you in' consent via Agree and share."""
        if not self._in_google_native_sheet() or not self.is_visible("id", GOOGLE_CONSENT_AGREE, timeout=1):
            return False
        logger.info("Google sign-in consent shown; tapping Agree and share")
        self.click("id", GOOGLE_CONSENT_AGREE, timeout=3)
        time.sleep(2)
        return True

    def _pick_google_device_account(self, account):
        """Android native Google sign-in: tap `account` in the Play-services account picker; True once tapped, False when the picker is not showing."""
        if not self._in_google_native_sheet():
            return False
        rows = self.find_all("id", GOOGLE_ACCOUNT_NAME)
        if not rows:
            return False
        listed = []
        for row in rows:
            try:
                name = (row.text or "").strip()
            except Exception:
                continue
            listed.append(name)
            if name.lower() == (account or "").lower():
                logger.info("Native Google account picker shown; selecting %s", name)
                row.click()
                time.sleep(2)
                return True
        raise RuntimeError(
            f"Google account picker does not list {account!r} (phone accounts: {listed}); set "
            "GOOGLE_OAUTH_DEVICE_ACCOUNT_ANDROID in ~/.esp_test_secrets.env to an account signed in on the phone")

    def _perform_apple_auth(self, email, password, timeout):
        """Apple web login. iOS: the native Sign in with Apple sheet. Android: the apple.com web form — email / password / SMS 2FA / 'Trust this browser?' / share-email consent — until the app regains the foreground."""
        deadline = time.time() + timeout
        email_done = password_done = totp_done = credentials_settled = False
        while time.time() < deadline:
            self._assert_no_redirect_chooser()
            if self.platform == "ios":
                if self._ios_apple_native_in_progress():
                    if self._ios_native_apple_sign_in(password):
                        # Apple password submitted; stop touching the sheet (~1 min to redirect; taps cancel it).
                        logger.info("Apple password submitted; leaving the sheet to complete undisturbed")
                        return self
                    continue
            if not self._in_auth_surface():
                logger.info("Auth surface closed; oauth redirect handed back to the app")
                return self
            if not credentials_settled and self._dismiss_chrome_first_run():
                continue
            blocker = self._detect_blocker()
            if blocker:
                raise RuntimeError(f"apple blocked automated login: '{blocker}'")
            if not totp_done and self._text_visible(TWO_FACTOR_MARKERS, timeout=1):
                totp_done = self._handle_apple_device_code()
                # SMS delivery + resend can burn most of the budget; guarantee time for Trust/consent/redirect.
                deadline = max(deadline, time.time() + 90)
                continue
            # Trust-browser and share-email consent follow the credential stage, whether we typed
            if credentials_settled and self._apple_handle_trust_browser():
                continue
            if credentials_settled and self._apple_handle_share_email_consent():
                # Consent is the last interactive step; hand off to wait_for_login_completion for the redirect.
                logger.info("Apple consent completed; leaving the redirect to complete undisturbed")
                return self
            if not password_done:
                password_field = self._find_password_field()
                if password_field is not None:
                    logger.info("Entering apple password")
                    self._type_and_submit(password_field, password, ("Next", "Continue", "Sign in", "Sign In"))
                    password_done = credentials_settled = True
                    time.sleep(3)
                    continue
                if password_field is None:
                    field = self._find_text_field()
                    if field is not None:
                        if not email_done:
                            logger.info("Entering apple email")
                            self._type_and_submit(field, email, ("Next", "Continue"))
                            email_done = True
                        elif self.platform == "android":
                            self.driver.press_keycode(66)
                        time.sleep(3)
                        continue
                    if not credentials_settled:
                        logger.info("Apple asked for no credentials; session is remembered")
                        credentials_settled = True
            self._tap_any(("Continue", "Trust", "I agree", "Allow", "Next"), quiet=True)
            time.sleep(1)
        return self._finish_auth("apple", timeout)

    def _finish_auth(self, provider, timeout):
        """Shared deadline epilogue: a redirect landing right at the deadline is success; still-in-surface is a timeout."""
        self._assert_no_redirect_chooser()
        if self.platform == "ios" and provider == "apple" and self._ios_apple_native_in_progress():
            raise RuntimeError(f"Sign in with Apple is still on screen after {timeout}s")
        if not self._in_auth_surface():
            logger.info("OAuth redirect landed right at the deadline; continuing")
            return self
        raise RuntimeError(f"{provider} web authentication did not hand back to the app within {timeout}s")

    def wait_for_login_completion(self, timeout=120):
        """After the redirect, wait out the post-login pipeline until home is displayed."""
        home = self.get_other_page_helper('home')
        perms = self.get_other_page_helper('permissions')
        deadline = time.time() + timeout
        while time.time() < deadline:
            if perms.any_system_alert_present(timeout=1):
                perms.handle_all_permissions(action="allow", timeout=3)
            if self.platform == "ios":
                self._ios_dismiss_local_network_dialog()
            self._approve_google_device_prompt()
            home.acknowledge_migration_dialog()
            if home.check_screen_displayed(timeout=3, quiet=True):
                logger.info("OAuth login completed; home screen displayed")
                return True
            time.sleep(1)
        return False

    IOS_SHEET_HOSTS = ("com.apple.AuthKitUIService", "com.apple.springboard")

    def _ios_scope(self, bundle):
        self.driver.update_settings({"defaultActiveApplication": bundle})

    def _ios_native_apple_sheet(self):
        """(host_bundle, source) of the native Sign in with Apple sheet (hosted by AuthKitUIService)."""
        try:
            for bundle in self.IOS_SHEET_HOSTS:
                self._ios_scope(bundle)
                source = self.driver.page_source
                if "Sign in with Apple" in source:
                    return bundle, source
            return None, ""
        finally:
            self._ios_scope("auto")

    def _ios_native_apple_sheet_present(self):
        return self._ios_native_apple_sheet()[0] is not None

    def _ios_sheet_hosts(self):
        hosts = list(self.IOS_SHEET_HOSTS)
        try:
            active = (self.driver.execute_script("mobile: activeAppInfo") or {}).get("bundleId")
            if active and active not in hosts and not active.startswith("com.espressif"):
                hosts.insert(0, active)
        except Exception:
            pass
        return tuple(hosts)

    def _ios_apple_native_in_progress(self):
        """The native Sign in with Apple flow (account sheet or password page) is on screen."""
        try:
            for bundle in self._ios_sheet_hosts():
                self._ios_scope(bundle)
                source = self.driver.page_source
                if "Sign in with Apple" in source or "Enter the password for Apple" in source or "Apple Account" in source:
                    return True
            return False
        finally:
            self._ios_scope("auto")

    def _ios_native_apple_sheet_tap(self, label, timeout=3):
        bundle, _ = self._ios_native_apple_sheet()
        if not bundle:
            return False
        try:
            self._ios_scope(bundle)
            self.click("accessibility_id", label, timeout=timeout)
            return True
        except Exception:
            return False
        finally:
            self._ios_scope("auto")

    SIWA_CONTINUE_LABELS = ("Sign In", "Continue with Password")

    def _ios_native_apple_sign_in(self, password):
        """Drive the native Sign in with Apple flow, which lives in the SpringBoard/AuthKitUIService scope (never the app's): tap the sheet's continue button, then type the Apple Account password into the system password page and submit; True once submitted."""
        for host in self._ios_sheet_hosts():
            try:
                self._ios_scope(host)
                fields = self.driver.find_elements("class name", "XCUIElementTypeSecureTextField")
                if fields:
                    return self._ios_submit_apple_password(fields[0], password, host)
                button = self._ios_siwa_continue_button()
                if button is not None:
                    logger.info("Native Sign in with Apple sheet: tapping %r (host %s)", button.get_attribute("label"), host)
                    button.click()
                    time.sleep(3)
                    return False
            except Exception as error:
                logger.info("Native Sign in with Apple step on host %s did not complete: %s", host, error)
            finally:
                self._ios_scope("auto")
        return False

    def _ios_siwa_continue_button(self):
        """The enabled continue control of the Sign in with Apple sheet (SIWA_CONTINUE_BUTTON, or its first-time 'Continue with Password')."""
        for el in self.driver.find_elements("accessibility id", "SIWA_CONTINUE_BUTTON"):
            if el.get_attribute("enabled") == "true":
                return el
        labels = ", ".join(f'"{label}"' for label in self.SIWA_CONTINUE_LABELS)
        for el in self.driver.find_elements("-ios predicate string", f'type == "XCUIElementTypeButton" AND label IN {{{labels}}}'):
            if el.get_attribute("enabled") == "true":
                return el
        return None

    def _ios_submit_apple_password(self, field, password, host):
        """Type the Apple Account password into the system password page, verify every character landed, then submit with Return (a key event survives the iOS 27 first-touch loss); Sign In is tapped only if the page is still up and enabled."""
        logger.info("Entering Apple Account password in the system password page (host %s)", host)
        for attempt in range(3):
            field.click()
            time.sleep(0.6)
            field.clear()
            field.send_keys(password)
            time.sleep(0.5)
            typed = field.get_attribute("value") or ""
            if len(typed) == len(password):
                break
            logger.warning("Apple password field holds %s/%s chars after attempt %s; retyping", len(typed), len(password), attempt + 1)
        else:
            logger.warning("Apple password did not register in the field; will retry on next loop")
            return False
        field.send_keys("\n")
        logger.info("Submitted the Apple password via the keyboard Return key")
        if self._ios_apple_password_page_gone(timeout=20):
            return True
        logger.info("Apple password page still up after Return; settling the keyboard and tapping Sign In")
        prompt = self.driver.find_elements("-ios predicate string", 'label BEGINSWITH "Enter the password"')
        if prompt:
            prompt[0].click()
            time.sleep(1)
        enabled = [b for b in self.driver.find_elements(
            "-ios predicate string", 'type == "XCUIElementTypeButton" AND label == "Sign In"')
            if b.get_attribute("enabled") == "true"]
        if enabled:
            enabled[0].click()
            logger.info("Tapped Sign In on the Apple password page")
        return True

    def _ios_apple_password_page_gone(self, timeout=20):
        """True once the system Apple password page (its secure field) leaves the current scope."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            if not self.driver.find_elements("class name", "XCUIElementTypeSecureTextField"):
                return True
            time.sleep(1)
        return False

    def _ios_dismiss_local_network_dialog(self):
        """Dismiss the iOS local-network permission panel via WDA's alert API (SpringBoard 'Allow' tap fallback)."""
        if self.platform != "ios":
            return False
        try:
            buttons = self.driver.execute_script("mobile: alert", {"action": "getButtons"}) or []
            if any("allow" in str(b).lower() for b in buttons):
                self.driver.execute_script("mobile: alert", {"action": "accept", "buttonLabel": "Allow"})
                logger.info("Allowed the local-network permission dialog (alert API)")
                time.sleep(1)
                return True
        except Exception:
            pass
        try:
            self._ios_scope("com.apple.springboard")
            source = self.driver.page_source
            if "local networks" in source and 'name="Allow"' in source:
                logger.info("Allowing the local-network permission dialog (springboard tap)")
                self.click("accessibility_id", "Allow", timeout=3)
                time.sleep(1)
                return True
            return False
        except Exception:
            return False
        finally:
            self._ios_scope("auto")

    def _ios_consent(self, button_label, timeout=10):
        """Act on the SpringBoard system consent alert via WDA's alert API."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                buttons = self.driver.execute_script("mobile: alert", {"action": "getButtons"}) or []
            except Exception:
                buttons = []
            if any(button_label.lower() in str(b).lower() for b in buttons):
                self.driver.execute_script("mobile: alert", {"action": "accept", "buttonLabel": button_label})
                logger.info("Consent alert: tapped %s", button_label)
                time.sleep(1)
                return True
            time.sleep(0.5)
        return False

    def _in_auth_surface(self):
        """Whether the external auth UI still owns the screen (browser tab / auth sheet)."""
        if self.platform == "android":
            try:
                package = self.driver.current_package or ""
            except Exception:
                return False
            return "chrome" in package or "browser" in package or package == GOOGLE_PLAY_SERVICES
        if self._find_text_field() is not None or self._find_password_field() is not None:
            return True
        return self._text_visible(AUTH_PAGE_MARKERS + ("Cancel",), timeout=1) and not \
            self.get_other_page_helper('login').check_screen_displayed(timeout=1)

    def _find_text_field(self):
        if self.platform == "android":
            if self._find_password_field() is not None:
                return None
            return self.find_visible("web_edit_text", timeout=1)
        return self.find_visible("ios_web_text_field", timeout=1)

    def _find_password_field(self):
        """The focused-page password input (UiSelector has no password() matcher on Android)."""
        if self.platform == "ios":
            return self.find_visible("ios_web_secure_field", timeout=1)
        for el in self.find_all("android_uiautomator", 'new UiSelector().className("android.widget.EditText")'):
            try:
                if el.get_attribute("password") == "true":
                    return el
            except Exception:
                continue
        return None

    def _text_visible(self, texts, timeout=1):
        for text in texts:
            if self.platform == "android":
                by, value = "android_uiautomator", f'new UiSelector().textContains("{text}")'
            else:
                by, value = "ios_predicate", f'label CONTAINS "{text}" OR name CONTAINS "{text}"'
            if self.is_visible(by, value, timeout=timeout):
                return True
        return False

    def _tap_text(self, text, timeout=3):
        if self.platform == "android":
            self.click("android_uiautomator", f'new UiSelector().textContains("{text}")', timeout=timeout)
        else:
            self.click("ios_predicate", f'label CONTAINS "{text}" OR name CONTAINS "{text}"', timeout=timeout)

    def _tap_web_link_center(self, by, value, timeout=3):
        """Activate an in-app-Safari web link via a discrete center tap."""
        el = self.find_visible(by, value, timeout=timeout)
        if el is None:
            return False
        r = el.rect
        self.driver.execute_script("mobile: tap", {"x": r["x"] + r["width"] / 2, "y": r["y"] + r["height"] / 2})
        return True

    def _tap_any(self, texts, quiet=False):
        for text in texts:
            if self.platform == "android":
                selectors = (("android_uiautomator", f'new UiSelector().className("android.widget.Button").text("{text}")'),
                             ("android_uiautomator", f'new UiSelector().text("{text}")'))
            else:
                selectors = (("ios_predicate", f'type == "XCUIElementTypeButton" AND (name == "{text}" OR label == "{text}")'),
                             ("ios_predicate", f'label == "{text}"'))
            for by, value in selectors:
                if self.is_visible(by, value, timeout=1):
                    try:
                        self.click(by, value, timeout=3)
                        return True
                    except Exception:
                        continue  # button raced away (page auto-advanced) — best-effort, never raise
        if not quiet:
            logger.warning("None of the buttons %s found on auth page", texts)
        return False

    def _type_and_submit(self, field, text, next_buttons):
        """Type into a web form field and submit (avoid hide_keyboard in Chrome: back navigates)."""
        field.click()
        time.sleep(0.8)
        # Focusing the Google email field pops the passkey sheet; clear it before typing.
        if self._dismiss_google_passkey():
            field = self._find_text_field() or field
        try:
            field.send_keys(text)
        except Exception:
            logger.info("send_keys raced the passkey sheet; dismissing and retrying")
            if self._dismiss_google_passkey():
                field = self._find_text_field() or field
            field.send_keys(text)
        self._submit_web_field(field, next_buttons)

    def _submit_web_field(self, field, next_buttons):
        """Submit the form from its focused field with the keyboard's return key; tap the button if the form is still there."""
        if self.platform == "android":
            self.driver.press_keycode(66)
            time.sleep(1.5)
            if self._is_keyboard_shown():
                self._tap_any(next_buttons, quiet=True)
        else:
            field.send_keys("\n")
            time.sleep(2)
            try:
                still_here = field.is_displayed()
            except Exception:
                still_here = False
            if still_here:
                self.hide_keyboard_if_visible()
                self._tap_any(next_buttons, quiet=True)

    def _apple_handle_trust_browser(self):
        """Apple's post-2FA 'Trust this browser?' interstitial: tap Trust so the sign-in redirect proceeds."""
        if not self._text_visible(("Trust this browser",), timeout=1):
            return False
        logger.info("Apple: 'Trust this browser?' shown; tapping Trust")
        if self._tap_any(("Trust", "Not Now")):
            time.sleep(2)
            return True
        return False

    def _apple_handle_share_email_consent(self):
        """First-time 'Sign in with Apple' consent: choose 'Share my email', then Continue."""
        if not self._text_visible(("Share my email", "Hide My Email"), timeout=1):
            return False
        logger.info("Apple: choosing 'Share my email' on the Sign in with Apple consent")
        self._tap_text("Share my email")
        time.sleep(1)
        for _ in range(3):
            self._tap_any(("Continue",))
            time.sleep(2)
            if not self._text_visible(("Share my email", "Hide My Email"), timeout=1):
                return True
        logger.warning("Apple consent screen did not clear after selecting 'Share my email'")
        return False

    def _apple_request_sms_code(self):
        """Route Apple's 2FA code to SMS via 'Cannot access your devices?' -> Text (best-effort)."""
        if not self._text_visible(("Cannot access your devices", "Didn't get"), timeout=3):
            logger.info("Apple: no 'Cannot access your devices' link found; leaving code routing as-is")
            return
        self._tap_text("Cannot access your devices")
        time.sleep(2)
        for label in ("Text me", "Text a code", "Send a text", "Text message", "Text", "Use phone number"):
            if self._text_visible((label,), timeout=1):
                logger.info("Apple: requesting the code via SMS ('%s')", label)
                self._tap_text(label)
                time.sleep(2)
                return
        logger.warning("Apple 'Cannot access your devices' shown but no Text option matched "
                       "(page may list the trusted number directly) — needs live verification")

    def _handle_apple_device_code(self):
        """Read the trusted-device 2FA code (iOS: from the phone; Android: routed to SMS) and enter it."""
        if self.platform != "ios":
            self._apple_request_sms_code()
            from utils.android_sms_reader import fetch_apple_2fa_code_from_sms
            from utils.phone_network import _resolve_adb
            udid = self.driver.capabilities.get("udid")
            # Resolve adb from config like the rest of the framework; the reader's bare "adb"
            # default silently reads nothing wherever the SDK is not on PATH.
            adb = _resolve_adb()
            code = fetch_apple_2fa_code_from_sms(udid=udid, adb_path=adb, timeout=60)
            if not code and self._tap_any(("Resend code", "Resend Code", "Resend")):
                logger.info("Apple 2FA SMS not received in first window; tapped 'Resend code' and re-waiting once")
                code = fetch_apple_2fa_code_from_sms(udid=udid, adb_path=adb, timeout=60)
            if not code:
                raise RuntimeError(
                    "No Apple 2FA code arrived by SMS within two windows, and none is in the "
                    "device inbox. Check the inbox before suspecting the SIM or this reader.")
            return self._android_enter_apple_2fa_code(code)
        from utils.apple_2fa_reader import read_code_with_driver
        code = read_code_with_driver(self.driver)
        field = self._find_text_field()
        if field is None:
            field = self.find_visible("ios_web_text_field", timeout=10)
        if field is None:
            raise RuntimeError("Apple 2FA code inputs not found in the auth surface")
        field.click()
        time.sleep(0.5)
        field.send_keys(code)
        time.sleep(2)
        return True

    def _android_enter_apple_2fa_code(self, code):
        """Enter the Apple SMS 2FA code on Android, robust to the SMS-autofill chip / heads-up notification stealing the focusing tap; skips typing when the OS already filled the field (single- or split-box layout)."""
        field = self._find_text_field() or self.find_visible("web_edit_text", timeout=10)
        if field is None:
            raise RuntimeError("Apple 2FA code inputs not found in the auth surface")
        focused = False
        for _ in range(4):
            self._android_dismiss_heads_up()
            if self._android_code_field_digits() == code:
                logger.info("Apple 2FA code already populated by OS SMS autofill; not re-typing")
                time.sleep(1)
                return True
            field = self._find_text_field() or field
            try:
                field.click()
            except Exception:
                time.sleep(1)
                continue
            time.sleep(0.6)
            if self._android_code_field_digits() == code:
                logger.info("Apple 2FA code autofilled on field focus; not re-typing")
                time.sleep(1)
                return True
            if (field.get_attribute("focused") or "").lower() != "false":
                focused = True
                break
            logger.info("Apple 2FA field not focused (notification/autofill overlay ate the tap); re-focusing")
            time.sleep(1.5)
        if not focused:
            logger.warning("Apple 2FA field focus unconfirmed after retries; typing best-effort")
        for digit in code:
            self.driver.press_keycode(7 + int(digit))
            time.sleep(0.3)
        time.sleep(2)
        return True

    def _android_code_field_digits(self):
        """Concatenated digits across the code input(s) — covers single-field and split-box OTP layouts."""
        import re
        digits = ""
        try:
            elements = self.driver.find_elements("class name", "android.widget.EditText")
        except Exception:
            return ""
        for element in elements:
            try:
                digits += re.sub(r"\D", "", element.get_attribute("text") or "")
            except Exception:
                continue
        return digits

    def _android_dismiss_heads_up(self):
        """Best-effort: swipe away a heads-up notification (e.g. the just-arrived 2FA SMS) covering the code field."""
        try:
            heads_up = self.driver.find_elements("id", "com.android.systemui:id/status_bar_latest_event_content")
        except Exception:
            return
        if not heads_up:
            return
        try:
            rect = heads_up[0].rect
            x = rect["x"] + rect["width"] // 2
            self._drag(x, rect["y"] + rect["height"] // 2, x, max(1, rect["y"] - rect["height"]))
            logger.info("Dismissed a heads-up notification covering the 2FA code field")
            time.sleep(0.5)
        except Exception:
            pass

    def _handle_totp_challenge(self, totp_secret):
        """Steer the 2FA screen to the authenticator-code method and submit a fresh TOTP code."""
        import pyotp
        field = self._find_text_field()
        if field is not None:
            code = pyotp.TOTP(totp_secret).now()
            logger.info("Submitting authenticator TOTP code")
            self._type_and_submit(field, code, ("Next", "Verify", "Continue"))
            time.sleep(3)
            return True
        for option in ("Google Authenticator", "verification code"):
            if self._text_visible((option,), timeout=1):
                logger.info("Selecting 2FA method containing '%s'", option)
                if self.platform == "android":
                    self._tap_text(option)
                else:
                    self._tap_web_link_center("ios_predicate", f'label CONTAINS "{option}" OR name CONTAINS "{option}"')
                time.sleep(2)
                return False
        # 'Try another way' is below the fold in the provider web page (not natively scrollable); swipe is the only option.
        size = self.driver.get_window_size()
        self._drag(size["width"] // 2, int(size["height"] * 0.75),
                   size["width"] // 2, int(size["height"] * 0.30))
        time.sleep(1)
        if self._text_visible(("Try another way",), timeout=1):
            logger.info("Opening 2FA method list via 'Try another way'")
            self._tap_text("Try another way")
            time.sleep(2)
        return False

    def _dismiss_chrome_first_run(self):
        """Clear Chrome's first-run interstitials (fresh Chrome profile) blocking the auth page."""
        if self.platform != "android":
            return False
        if self._text_visible(CHROME_SIGNIN_PROMO_MARKERS, timeout=1):
            for text in CHROME_SIGNIN_PROMO_DECLINES:
                selector = f'new UiSelector().text("{text}")'
                if self.is_visible("android_uiautomator", selector, timeout=1):
                    logger.info("Declining Chrome sign-in/sync promo via '%s'", text)
                    self.click("android_uiautomator", selector, timeout=3)
                    time.sleep(1.5)
                    return True
        for text in CHROME_FIRST_RUN_DISMISSALS:
            selector = f'new UiSelector().text("{text}")'
            if self.is_visible("android_uiautomator", selector, timeout=1):
                logger.info("Dismissing Chrome first-run via '%s'", text)
                self.click("android_uiautomator", selector, timeout=3)
                time.sleep(1.5)
                return True
        return False

    PASSKEY_SHEET_MARKERS = ("Use your saved passkey", "Google Password Manager", "Set up screen lock", "to use passkeys", "Create a passkey")

    def _dismiss_google_passkey(self):
        """Dismiss any Android Credential-Manager passkey sheet (saved-passkey, set-up-screen-lock, create-passkey) via BACK; detects by package or text so new variants are covered, and BACK leaves the underlying field focused."""
        if self.platform != "android":
            return False
        try:
            in_cred_mgr = "credentialmanager" in (self.driver.current_package or "")
        except Exception:
            in_cred_mgr = False
        if not in_cred_mgr and not self._text_visible(self.PASSKEY_SHEET_MARKERS, timeout=1):
            return False
        logger.info("Credential-Manager passkey sheet shown; dismissing via BACK")
        self.driver.back()
        time.sleep(1)
        return True

    def _approve_google_device_prompt(self):
        """Approve Google's risk-based 'Are you trying to sign in?' 2SV prompt (Play Services shows it after password on an unusual sign-in, outside the Chrome surface) by tapping 'Yes, it's me'."""
        if self.platform != "android":
            return False
        if not self._text_visible(("Are you trying to sign in", "Keep your account safe"), timeout=1):
            return False
        logger.info("Google device-confirmation prompt shown; approving via 'Yes, it's me'")
        if self._tap_any(("Yes, it's me", "Yes")):
            time.sleep(2)
            return True
        return False

    def _assert_no_redirect_chooser(self):
        """Regression guard: fail loudly if the OAuth redirect 'Open with' chooser reappears."""
        if self.platform != "android":
            return
        if self.is_visible("android_uiautomator", 'new UiSelector().text("Open with")', timeout=1):
            raise RuntimeError(
                "OAuth redirect 'Open with' chooser reappeared — MainActivity deep-link filter "
                "regression (should be host-scoped so only OAuthRedirectActivity matches)")

    def _detect_blocker(self):
        # Blockers are persistent full-screen interstitials; a single poll (timeout=0) catches them without a 1s wait per marker.
        for marker in AUTH_BLOCKERS:
            if self._text_visible((marker,), timeout=0):
                return marker
        return None

    # ── Sign in with Espressif (RainMaker Neo) ────────────────────────────────
    # The hosted page has one form per screen: sign in (email, password), create
    # an account (email, password, confirm password), then a six-digit code.

    def open_espressif_sign_in(self, another_account=True, timeout=45):
        """Open the Espressif sign-in page from the Neo login screen; "Use another account" sends prompt=login, so the page always asks for the account.

        A first sign-in on the deployment shows the terms tick and only "Sign in with Espressif", which also sends prompt=login.
        """
        login = self.get_other_page_helper('login')
        perms = self.get_other_page_helper('permissions')
        if perms.any_system_alert_present(timeout=2):
            perms.handle_all_permissions(action="allow", timeout=5)
        self._ios_dismiss_local_network_dialog()
        assert login.is_sso_login(timeout=5), "Not on the Sign in with Espressif login screen"
        login.tick_sso_terms_if_shown()
        if another_account and not login.is_visible("sso_other_account_link", timeout=2):
            logger.info("First sign-in on this deployment: only Sign in with Espressif is shown")
            another_account = False
        login.click("sso_other_account_link" if another_account else "sso_button")
        if self.platform == "ios":
            self._ios_consent("Continue", timeout=10)
        deadline = time.time() + timeout
        while time.time() < deadline:
            if self._dismiss_chrome_first_run():
                continue
            if self.platform == "ios":
                self._ios_consent("Continue", timeout=1)
                self._dismiss_ios_password_autofill()
            self._assert_no_redirect_chooser()
            if self._espressif_secure_fields():
                logger.info("Espressif sign-in page is displayed")
                return self
            time.sleep(0.5)
        raise RuntimeError(f"Espressif sign-in page did not open within {timeout}s")

    def perform_espressif_sign_in(self, email, password, timeout=90):
        """Type the account into the sign-in form, submit it, and wait until the page hands back to the app."""
        logger.info("Signing in on the Espressif page as %s", email)
        self._dismiss_ios_password_autofill()
        if self.platform == "ios":
            self._ios_fill_espressif_form(email, password, 1, (ESPRESSIF_SIGN_IN,))
        else:
            self._fill_web_field(self._espressif_text_fields()[0], email)
            self._type_and_submit(self._espressif_password_field(), password, (ESPRESSIF_SIGN_IN,))
        return self._wait_auth_surface_closed("Espressif sign-in", timeout)

    def perform_espressif_sign_up(self, email, password, timeout=180):
        """Create an account on the Espressif page, enter the emailed code, then sign in with it."""
        from utils.mailosaur_helper import get_verification_code

        logger.info("Creating an account on the Espressif page for %s", email)
        self._dismiss_ios_password_autofill()
        self._hide_web_keyboard()
        if not self._tap_any((ESPRESSIF_CREATE_ACCOUNT_LINK,)):
            raise RuntimeError("No 'Create an account' link on the Espressif sign-in page")
        self._wait_for(lambda: len(self._espressif_secure_fields()) >= 2, 15,
                                "Espressif sign-up form did not open")
        if self.platform == "ios":
            self._ios_fill_espressif_form(email, password, 2, (ESPRESSIF_CREATE_ACCOUNT_SUBMIT,))
        else:
            self._fill_web_field(self._espressif_text_fields()[0], email)
            password_field, confirm_field = self._espressif_secure_fields()[:2]
            self._fill_web_field(password_field, password)
            self._type_and_submit(confirm_field, password, (ESPRESSIF_CREATE_ACCOUNT_SUBMIT,))

        self._wait_for(lambda: self._text_visible((ESPRESSIF_VERIFY_HEADING,), timeout=1), 30,
                       "Espressif page did not ask for the verification code")
        code = get_verification_code(email)
        logger.info("Entering the emailed verification code")
        self._type_and_submit(self._espressif_text_fields()[0], code, (ESPRESSIF_CODE_SUBMIT,))

        self._wait_for(lambda: self._text_visible((ESPRESSIF_VERIFIED_TEXT,), timeout=1), 30,
                       "Espressif page did not confirm the new account")
        self._tap_any((ESPRESSIF_SIGN_IN,))
        self._wait_for(lambda: bool(self._espressif_secure_fields()), 15,
                       "Espressif sign-in form did not come back after sign-up")
        return self.perform_espressif_sign_in(email, password, timeout=timeout)

    def _ios_fill_espressif_form(self, email, password, secure_inputs, submit_buttons):
        """Fill the email and password inputs of the Espressif page, moving focus with Tab, and submit."""
        field = self._espressif_text_fields()[0]
        self._fill_web_field(field, email)
        for index in range(secure_inputs):
            field = self._tab_to_secure_field(field, index)
            field.send_keys(password)
        typed_email = self._espressif_text_fields()[0].get_attribute("value") or ""
        typed_secure = [len(el.get_attribute("value") or "") for el in self._espressif_secure_fields()[:secure_inputs]]
        if typed_email != email or typed_secure != [len(password)] * secure_inputs:
            raise RuntimeError(
                f"Espressif page holds an email of {len(typed_email)} characters (typed {len(email)}) and password inputs of "
                f"{typed_secure} characters (typed {len(password)})")
        self._submit_web_field(field, submit_buttons)

    def _tab_to_secure_field(self, field, index, timeout=5):
        """Press Tab in `field` and return the page's password input number `index` once it holds the keyboard focus."""
        field.send_keys("\t")
        deadline = time.time() + timeout
        while time.time() < deadline:
            fields = self._espressif_secure_fields()
            if len(fields) > index and self.driver.switch_to.active_element.rect == fields[index].rect:
                return fields[index]
            time.sleep(0.3)
        raise RuntimeError(f"Tab did not move the keyboard focus to password input {index + 1} on the Espressif page")

    def _espressif_text_fields(self):
        """Visible plain text inputs on the page (email, code), top to bottom."""
        if self.platform == "ios":
            return self.find_all("ios_web_text_field")
        fields = []
        for el in self.find_all("web_edit_text"):
            try:
                if el.get_attribute("password") != "true":
                    fields.append(el)
            except Exception:
                continue
        return fields

    def _espressif_password_field(self, timeout=10):
        """First password input on the page. On Android the keyboard and the autofill bar
        above it can take the field out of the page tree, so the keyboard is closed first."""
        if self.platform == "android":
            self._hide_web_keyboard()
        deadline = time.time() + timeout
        while time.time() < deadline:
            fields = self._espressif_secure_fields()
            if fields:
                return fields[0]
            time.sleep(0.5)
        raise RuntimeError(f"No password field on the Espressif sign-in page within {timeout}s")

    def _espressif_secure_fields(self):
        """Visible password inputs on the page, top to bottom."""
        if self.platform == "ios":
            return self.find_all("ios_web_secure_field")
        fields = []
        for el in self.find_all("web_edit_text"):
            try:
                if el.get_attribute("password") == "true":
                    fields.append(el)
            except Exception:
                continue
        return fields

    def _dismiss_ios_password_autofill(self):
        """Close iOS's Password AutoFill sheet ("Fill Password"), which covers the page when the phone has a saved password for the site."""
        if self.platform != "ios" or not self.is_visible("accessibility_id", IOS_AUTOFILL_FILL_BUTTON, timeout=1):
            return False
        logger.info("Closing the iOS Password AutoFill sheet")
        self.click("accessibility_id", IOS_AUTOFILL_CLOSE_BUTTON, timeout=3)
        time.sleep(1)
        return True

    def _fill_web_field(self, field, text):
        """Replace a web input's value; the page can prefill the email between screens."""
        field.click()
        time.sleep(0.5)
        try:
            field.clear()
        except Exception:
            pass
        field.send_keys(text)

    def _hide_web_keyboard(self):
        """Hide the keyboard the page raises on load, so links under the form can be tapped."""
        if not self._is_keyboard_shown():
            return
        if self.platform == "ios":
            self._tap_any((IOS_KEYBOARD_DONE,), quiet=True)
        else:
            try:
                self.driver.hide_keyboard()
            except Exception:
                pass
        time.sleep(0.5)

    def _wait_for(self, condition, timeout, message):
        """Poll `condition` until it is true; raise `message` after `timeout` seconds."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            if condition():
                return True
            time.sleep(0.5)
        raise RuntimeError(message)

    def _wait_auth_surface_closed(self, label, timeout):
        """Wait until the browser tab or sheet has closed and the app owns the screen again."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            self._assert_no_redirect_chooser()
            if not self._in_auth_surface():
                logger.info("%s handed back to the app", label)
                return self
            time.sleep(1)
        raise RuntimeError(f"{label} did not hand back to the app within {timeout}s")
