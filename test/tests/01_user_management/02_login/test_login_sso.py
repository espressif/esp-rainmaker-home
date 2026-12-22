# SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
#
# SPDX-License-Identifier: Apache-2.0
#

"""BDD sign-in tests for the Espressif sign-in page (RainMaker Neo)."""
import logging

import pytest
from pytest_bdd import scenarios, given, when, then, parsers

from utils.registered_user_resolver import load_deployment_config

logger = logging.getLogger(__name__)
pytestmark = [pytest.mark.regression, pytest.mark.user_management, pytest.mark.rmneo_only]

scenarios('login_sso.feature')

NEO_SDK = "rainmaker-neo-base-sdk"
OAUTH_FIELDS = {
    "authorize_url": "authorizeUrl",
    "token_url": "tokenUrl",
    "revoke_url": "revokeUrl",
    "client_id": "clientId",
}


@pytest.fixture
def scan_state():
    """Whether a scenario left a scanned config active."""
    return {"active": False}


@pytest.fixture(autouse=True)
def restore_neo_login(helper, scan_state):
    """Puts the app back on the built-in Neo login screen when a scenario left it on another deployment."""
    yield
    try:
        login = helper.login
        if scan_state["active"] and not login.check_screen_displayed(timeout=2):
            login.relaunch_app()
            login.dismiss_landing_if_shown("rmneo")
        if login.check_screen_displayed(timeout=2) and (scan_state["active"] or not login.is_sso_login(timeout=2)):
            login.switch_deployment("rmneo")
    except Exception as error:
        logger.warning("Could not restore the Neo login screen: %s", error)


@pytest.fixture
def neo_qr_config(request):
    """The {sdk, config} a Neo config QR carries, built from the deployment's settings."""
    deployment = request.config.getoption("--deployment")
    block = load_deployment_config(deployment).get(deployment, {}) or {}
    oauth = block.get("oauth_config") or {}
    oauth_config = {key: oauth.get(name) for name, key in OAUTH_FIELDS.items()}
    if not all(oauth_config.values()):
        return None
    if oauth.get("resource"):
        oauth_config["resource"] = oauth["resource"]
    return {
        "sdk": NEO_SDK,
        "config": {
            "baseUrl": block["uri"],
            "userApiBase": block["user_api_uri"],
            "awsRegion": block["aws_region"],
            "iotEndpoint": block["iot_endpoint"],
            "oauthConfig": oauth_config,
        },
    }


@given("the phone is Android")
def phone_is_android(helper):
    if helper.login.platform != "android":
        pytest.skip("Apple sign-in on iOS uses the system sheet, not the browser")


@given("the deployment has Espressif sign-in settings")
def deployment_has_sign_in_settings(neo_qr_config):
    if neo_qr_config is None:
        pytest.skip("oauth_config is not set for this deployment in deployment.yaml")


@when("user closes the Espressif sign-in page")
def close_espressif_page(helper):
    helper.oauth_login.cancel_auth()


@when(parsers.parse('user switches to the "{kind}" deployment'))
def switch_deployment(helper, kind):
    helper.login.switch_deployment(kind)


@when("user scans a Neo config QR with the Espressif sign-in settings")
def scan_neo_config_qr(helper, neo_qr_config, per_test_debug_dir, scan_state):
    scan_state["active"] = True
    helper.config_scan.switch_via_qr(neo_qr_config["sdk"], neo_qr_config["config"],
                                     per_test_debug_dir, platform=helper.login.platform)


@when("user switches back to the built-in Neo deployment")
def switch_back_to_neo(helper, scan_state):
    helper.login.switch_deployment("rmneo")
    scan_state["active"] = False


@when("user ticks the terms box")
def tick_terms_box(helper):
    helper.login.click("terms_checkbox", timeout=5)


@then("the terms tick should be shown")
def terms_tick_shown(helper):
    assert helper.login.is_visible("terms_checkbox", timeout=10), "The terms tick is not shown"


@then("the terms tick should not be shown")
def terms_tick_not_shown(helper):
    assert helper.login.check_screen_displayed(timeout=10), "Not on the login screen"
    assert not helper.login.is_visible("terms_checkbox", timeout=3), "The terms tick is shown"


@then("Sign in with Espressif should be disabled")
def sign_in_disabled(helper):
    assert helper.login.is_visible("sso_button", timeout=5), "Sign in with Espressif is not shown"
    assert not helper.login.is_enabled("sso_button", timeout=2), "Sign in with Espressif is enabled before the terms are ticked"


@then("Sign in with Espressif should be enabled")
def sign_in_enabled(helper):
    assert helper.login.is_enabled("sso_button", timeout=5), "Sign in with Espressif is disabled"


@then("Use another account should be shown")
def another_account_shown(helper):
    assert helper.login.is_enabled("sso_other_account_link", timeout=5), "Use another account is not shown"


@then("Use another account should not be shown")
def another_account_not_shown(helper):
    assert not helper.login.is_visible("sso_other_account_link", timeout=3), "Use another account is shown on a first sign-in"


@then("no error toast should be shown")
def no_error_toast(helper):
    title, message = helper.login.get_toast_title_and_message(timeout=3, require_message=False)
    assert title is None, f"Unexpected toast: {title} {message or ''}"


@then("change password should be shown in account security")
def change_password_shown(helper):
    helper.user.open_account_security()
    assert helper.account_security.check_screen_displayed(timeout=10), "Account security is not displayed"
    assert helper.account_security.is_visible("change_password_button", timeout=5), \
        "Change password is not shown for an Espressif sign-in"


@then("the Sign in with Espressif button should be shown")
def sign_in_with_espressif_shown(helper):
    assert helper.login.is_sso_login(timeout=60), "Sign in with Espressif is not shown after the config scan"
