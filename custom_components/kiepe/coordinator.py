"""Regelmäßiges Abfragen aller Kiepe-Listen."""

from __future__ import annotations

from datetime import timedelta
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import KiepeApi, KiepeAuthError, KiepeError
from .const import CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL, DOMAIN

_LOGGER = logging.getLogger(__name__)


class KiepeCoordinator(DataUpdateCoordinator[dict[str, dict[str, Any]]]):
    """Hält alle Listen (nach ID) samt Artikeln."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, api: KiepeApi) -> None:
        interval = entry.options.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL)
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=DOMAIN,
            update_interval=timedelta(seconds=interval),
        )
        self.api = api

    async def _async_update_data(self) -> dict[str, dict[str, Any]]:
        try:
            lists = await self.api.lists_with_items()
        except KiepeAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except KiepeError as err:
            raise UpdateFailed(str(err)) from err
        return {lst["id"]: lst for lst in lists}
