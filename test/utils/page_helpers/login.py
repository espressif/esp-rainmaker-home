# SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
#
# SPDX-License-Identifier: Apache-2.0
#

"""Login Page Helper."""
import logging
import time
from .base import PasswordFormPage

logger = logging.getLogger(__name__)

POST_PLATFORM_PICK_TIMEOUT = 60

class Login(PasswordFormPage):
    KEYBOARD_NEUTRAL_LOCATORS = ("3p_login_text", "logo")

    def __init__(self, driver, page_helper_manager=None):
        super().__init__(driver, page_helper_manager)
        self.platform_kind = "rm"
    
    def check_screen_displayed(self, timeout=2):
        """Check if login screen is displayed: the email and password form, or "Sign in with Espressif" (Neo)."""
        try:
            if self.is_visible("login_button", timeout=timeout, poll=0.2):
                return True
            return self.is_sso_login(timeout=0.5)
        except Exception as e:
            logger.warning(f"Login screen not displayed: {e}")
            return False

    def is_sso_login(self, timeout=2):
        """True when the login screen shows "Sign in with Espressif" instead of the email and password form."""
        return self.is_visible("sso_button", timeout=timeout, poll=0.2)

    def dismiss_landing_if_shown(self, platform_kind=None, timeout=90, landing_expected=True):
        """Pick the deployment's platform on the landing screen (rm -> Classic, rmneo -> Neo); polls the first-launch splash until landing, login or home settles.

        Returns True once the landing state is settled (platform picked, or login/home already
        showing because the persisted selection skipped landing) and False when the app never
        settled within `timeout`. `landing_expected=False` (app data kept from an earlier launch)
        looks for login/home before probing for dialogs and the landing screen.
        """
        if platform_kind:
            self.platform_kind = platform_kind
        perms = self.get_other_page_helper('permissions')
        home = self.get_other_page_helper('home')
        landing_shown = False
        deadline = time.time() + timeout
        while time.time() < deadline:
            if not landing_expected and (home.check_screen_displayed(timeout=1) or self.check_screen_displayed(timeout=1)):
                return True
            if perms.any_system_alert_present(timeout=1):
                perms.handle_all_permissions(action="allow", timeout=3)
            if self.is_visible("landing_view", timeout=1):
                landing_shown = True
                break
            if self.check_screen_displayed(timeout=1) or home.check_screen_displayed(timeout=1):
                return True
        if not landing_shown:
            logger.warning("Neither landing nor login/home settled in %ss; landing stays unhandled", timeout)
            return False
        option = "neo_platform_button" if self.platform_kind == "rmneo" else "classic_platform_button"
        logger.info("Landing screen shown; selecting platform via %s", option)
        self.click(option, timeout=5)
        deadline = time.time() + POST_PLATFORM_PICK_TIMEOUT
        while time.time() < deadline:
            if perms.any_system_alert_present(timeout=1):
                perms.handle_all_permissions(action="allow", timeout=3)
            if self.check_screen_displayed(timeout=2):
                return True
            if self.is_visible("landing_view", timeout=1):
                self.click(option, timeout=5)
        raise AssertionError("Login screen did not appear after selecting the landing platform")

    def tick_sso_terms_if_shown(self):
        """Tick the terms box above "Sign in with Espressif"; it shows until the terms are accepted once for the deployment."""
        if self.is_visible("terms_checkbox", timeout=1) and not self.is_enabled("sso_button"):
            logger.info("Terms box shown on the sign-in screen; ticking it")
            self.click("terms_checkbox", timeout=5)

    def is_login_button_enabled(self):
        """Check if login button is enabled"""
        try:
            return self.is_enabled("login_button")
        except Exception:
            return False
    
    def perform_login(self, email: str, password: str, wait_for_completion=True):
        """Complete login flow with credentials"""
        logger.info(f"Performing login for: {email}")
        
        if not self.check_screen_displayed():
            raise Exception("Not on login screen")

        if self.is_sso_login(timeout=1):
            oauth = self.get_other_page_helper('oauth_login')
            oauth.open_espressif_sign_in()
            oauth.perform_espressif_sign_in(email, password)
            return self

        perms = self.get_other_page_helper('permissions')
        if perms.any_system_alert_present(timeout=1):
            logger.info("Dismissing a system alert before entering credentials")
            perms.handle_all_permissions(action="allow", timeout=3)

        self.send_keys("email_input", email)
        self.send_keys("password_input", password)
        if perms.any_system_alert_present(timeout=1):
            perms.handle_all_permissions(action="allow", timeout=3)
            self.send_keys("email_input", email, clear_first=True)
            self.send_keys("password_input", password, clear_first=True)
        self.hide_keyboard_if_visible()
        if self.is_login_button_enabled():
            self.click("login_button")
        else:
            # iOS keyboard can cover Sign-in (displayed=false); password field returnKeyType=go submits via onSubmitEditing
            logger.warning("Login button not clickable; submitting via password return key")
            self.send_keys("password_input", "\n")
            if self.is_login_button_enabled():
                self.click("login_button")

        return self
    
    def validate_screen_elements(self, include_third_party=True):
        """Validate all expected elements are present on login screen (neo has no third-party login block)."""
        logger.info("Validating login screen elements")

        if self.is_sso_login(timeout=5):
            # First sign-in on the deployment: the terms tick; after a logout: "Use another account".
            second = "terms_checkbox" if self.is_visible("terms_checkbox", timeout=2) else "sso_other_account_link"
            required_elements = ["logo", "sso_button", second, "app_version_text"]
            missing_elements = [e for e in required_elements if not self.is_visible(e, timeout=5)]
            if missing_elements:
                raise Exception(f"Missing login screen elements: {missing_elements}")
            logger.info("All Sign in with Espressif login elements validated successfully")
            return True

        required_elements = [
            "logo",
            "email_input",
            "password_input",
            "login_button",
            "forgot_password_button",
            "signup_button",
            "app_version_text"
        ]
        if include_third_party:
            required_elements += [
                "3p_login_text",
                "google_login_button",
                "apple_login_button"
            ]
        
        missing_elements = []
        for element in required_elements:
            if not self.is_visible(element, timeout=5):
                missing_elements.append(element)
        
        if missing_elements:
            raise Exception(f"Missing login screen elements: {missing_elements}")
        
        logger.info("All login screen elements validated successfully")
        return True

    def ensure_login_screen(self, force_logout=False, fresh_app=True):
        """Reach (or record) the login screen; force_logout logs out now, else defers it for session reuse."""
        perms = self.get_other_page_helper('permissions')
        # Fresh installs raise permission dialogs in waves; drain them before login.
        if fresh_app:
            perms.drain_system_alerts()
        home = self.get_other_page_helper('home')

        def _settle(timeout_s):
            end = time.time() + timeout_s
            while time.time() < end:
                if not fresh_app:
                    if self.platform == "ios" and perms.any_system_alert_present(timeout=1):
                        perms.handle_all_permissions(action="allow", timeout=2)
                    if home.check_screen_displayed(timeout=1):
                        return "home"
                # Clear any permission dialog that pops while the app settles.
                if perms.any_system_alert_present(timeout=1):
                    perms.handle_all_permissions(action="allow", timeout=2)
                if self.check_screen_displayed(timeout=1):
                    return "login"
                if home.check_screen_displayed(timeout=1):
                    return "home"
                time.sleep(0.5)
            return "stuck"

        state = _settle(20)
        if state == "stuck":
            # A failed prior run can leave the app mid-flow; restart it for a clean state.
            logger.warning("Neither login nor home visible after 20s; restarting the app")
            try:
                self.relaunch_app()
            except Exception as error:
                logger.warning("App restart failed: %s", error)
            if perms.any_system_alert_present(timeout=1):
                perms.handle_all_permissions(action="allow", timeout=3)
            state = _settle(25)
        logged_in = state == "home"
        if logged_in and force_logout:
            self.logout_to_login_screen()
            self.logged_in_on_entry = False
        else:
            self.logged_in_on_entry = logged_in
        return self

    def relaunch_app(self):
        """Close the app and open it again, like a person reopening it."""
        bundle = (self.driver.capabilities.get("bundleId")
                  or self.driver.capabilities.get("appPackage")
                  or "com.espressif.nova")
        self.driver.terminate_app(bundle)
        time.sleep(2)
        self.driver.activate_app(bundle)

    def switch_deployment(self, platform_kind):
        """Open the deployment choice from the login screen and pick the platform (rm -> Classic, rmneo -> Neo)."""
        assert self.check_screen_displayed(timeout=10), "Not on the login screen"
        self.click("deployment_banner_button", timeout=5)
        if not self.is_visible("landing_view", timeout=10):
            raise AssertionError("Landing did not open from the change deployment link")
        if not self.dismiss_landing_if_shown(platform_kind):
            raise AssertionError(f"Login screen did not settle after picking the {platform_kind} deployment")
        return self

    def login_as(self, email, password, session_state):
        """Sign in as `email`, keeping the session the app already holds when it is the same account."""
        if getattr(self, "logged_in_on_entry", False) and session_state.get("email") == email:
            logger.info("Session already logged in as %s; reusing it (skipping re-login)", email)
            self.get_other_page_helper('home').go_home()
            return self
        if getattr(self, "logged_in_on_entry", False):
            self.logout_to_login_screen()
            self.logged_in_on_entry = False
        session_state.pop("email", None)
        self.perform_login(email, password)
        session_state["email"] = email
        return self

    def sign_in_and_land_home(self, email, password, session_state):
        """`login_as`, then Home confirmed before the flow goes further when a sign-in was made."""
        reusing = getattr(self, "logged_in_on_entry", False) and session_state.get("email") == email
        self.login_as(email, password, session_state)
        if not reusing and not self.get_other_page_helper('home').wait_home_after_login():
            raise AssertionError("Home did not open after sign-in")
        return self

    def logout_to_login_screen(self):
        """Log out from the home/user screen back to the login screen (for a fresh login)."""
        logger.info("Logging out to reach the login screen")
        home_page = self.get_other_page_helper('home')
        user_page = self.get_other_page_helper('user')
        if home_page.check_screen_displayed(timeout=2, poll=0.2):
            home_page.click("user_button")
            user_page.perform_logout(wait_for_login_screen=True)
        elif user_page.check_screen_displayed(timeout=2):
            user_page.perform_logout(wait_for_login_screen=True)
        assert self.check_screen_displayed(timeout=7), "Login screen is not displayed"
        return self