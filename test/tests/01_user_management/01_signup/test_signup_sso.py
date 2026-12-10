# SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
#
# SPDX-License-Identifier: Apache-2.0
#

"""BDD sign-up tests for the Espressif sign-in page (RainMaker Neo)."""
import logging

import pytest
from pytest_bdd import scenarios, when, parsers

from utils.mailosaur_helper import generate_email

logger = logging.getLogger(__name__)
pytestmark = [pytest.mark.regression, pytest.mark.user_management, pytest.mark.rmneo_only]

scenarios('signup_sso.feature')


@pytest.fixture(autouse=True)
def forget_session_user(login_session_state):
    """The scenario signs in as a new account, so later suites must not reuse this session."""
    yield
    login_session_state.pop("email", None)


@when(parsers.parse('user creates a new account on the Espressif page with password "{password}"'))
def create_account_on_espressif_page(helper, password):
    email = generate_email()
    logger.info("Creating account %s on the Espressif page", email)
    helper.oauth_login.perform_espressif_sign_up(email, password)
