# SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
#
# SPDX-License-Identifier: Apache-2.0
#

"""Test email addresses and verification codes, read from the Mailpit test mail server."""

import logging
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import requests

logger = logging.getLogger(__name__)

DELETE_ACCOUNT_SUBJECT = "Delete Request"
CODE_PATTERN = r"\w+\s+(\d+)"
FALLBACK_CODE_PATTERNS = (r"(\d{6})", r"code:\s*(\d+)", r"verification.*?(\d{4,8})", r"(\d{4,8})")
POLL_INTERVAL_SECONDS = 2


def _setting(name: str) -> str:
    value = os.getenv(name)
    if not value:
        raise Exception(f"{name} is not set. Add it to ~/.esp_test_secrets.env or the CI variables")
    return value


def _get(path: str, params: Optional[dict] = None) -> dict:
    url = _setting("MAILPIT_URL").rstrip("/") + path
    auth = (_setting("MAILPIT_USER"), _setting("MAILPIT_PASS"))
    response = requests.get(url, params=params, auth=auth, timeout=15)
    response.raise_for_status()
    return response.json()


def _received_at(summary: dict) -> datetime:
    # Pads the fraction to 6 digits: Mailpit trims trailing zeros, and Python 3.10 reads only 3 or 6.
    created = re.sub(r"\.(\d+)", lambda match: "." + match.group(1).ljust(6, "0")[:6], summary["Created"])
    return datetime.fromisoformat(created.replace("Z", "+00:00"))


def _wait_for_message(email_id: str, subject_contains: Optional[str],
                      received_after: datetime, wait_seconds: int) -> Optional[dict]:
    query = f'addressed:"{email_id}"'
    if subject_contains:
        query += f' subject:"{subject_contains}"'
    deadline = time.time() + wait_seconds
    while True:
        try:
            messages = _get("/api/v1/search", {"query": query, "limit": 20}).get("messages") or []
            newer = [m for m in messages if _received_at(m) > received_after]
            if newer:
                return _get(f"/api/v1/message/{newer[0]['ID']}")
        except requests.RequestException as error:
            status = getattr(error.response, "status_code", None)
            no_time_left = time.time() + POLL_INTERVAL_SECONDS >= deadline
            if no_time_left or (status is not None and status < 500):
                raise
            logger.warning(f"Mailpit request failed, trying again: {error}")
        if time.time() >= deadline:
            return None
        time.sleep(POLL_INTERVAL_SECONDS)


def _extract_code(body: str, pattern: str) -> str:
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", body)).strip()
    matches = re.findall(pattern, text)
    for fallback in FALLBACK_CODE_PATTERNS:
        if matches:
            break
        matches = re.findall(fallback, text, re.IGNORECASE)
    if not matches:
        raise Exception("Verification code not found in email")
    return matches[0]


def generate_email() -> str:
    email = f"{uuid.uuid4()}@{_setting('MAILPIT_DOMAIN')}"
    logger.info(f"Generated test email: {email}")
    return email


def get_verification_code(email_id: str, timeout_minutes: int = 2,
                          subject_contains: Optional[str] = None,
                          received_after: Optional[datetime] = None,
                          wait_seconds: int = 60,
                          pattern: str = CODE_PATTERN) -> str:
    """Code from the newest email to `email_id`, received after `received_after` (default: the last `timeout_minutes`)."""
    domain = _setting("MAILPIT_DOMAIN")
    if not email_id.endswith(domain):
        raise Exception(f"Email must be from domain {domain}")
    since = received_after or datetime.now(timezone.utc) - timedelta(minutes=timeout_minutes)
    logger.info(f"Searching for verification email sent to: {email_id}"
                + (f" (subject contains: {subject_contains})" if subject_contains else ""))
    try:
        message = _wait_for_message(email_id, subject_contains, since, wait_seconds)
        if not message:
            raise Exception(f"No email received within {wait_seconds}s")
        code = _extract_code(message.get("HTML") or message.get("Text") or "", pattern)
    except Exception as error:
        raise Exception(f"Failed to get verification code: {error}") from error
    logger.info(f"Successfully extracted verification code: {code}")
    return code


def get_delete_account_verification_code(email_id: str, max_wait_seconds: int = 60) -> str:
    return get_verification_code(email_id, subject_contains=DELETE_ACCOUNT_SUBJECT,
                                 received_after=datetime.now(timezone.utc) - timedelta(seconds=max_wait_seconds),
                                 wait_seconds=max_wait_seconds)
