"""Konstanten der Kiepe-Integration."""

from __future__ import annotations

DOMAIN = "kiepe"
CONF_URL = "url"
CONF_TOKEN = "token"
CONF_SCAN_INTERVAL = "scan_interval"
DEFAULT_SCAN_INTERVAL = 30
MIN_SCAN_INTERVAL = 10
MAX_SCAN_INTERVAL = 3600

SERVICE_NOTIFY = "notify"
NOTIFY_TYPES = ["going", "done", "add_request", "changed", "message"]
ATTR_LIST_ID = "kiepe_list_id"
