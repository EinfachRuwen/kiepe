"""Kiepe – geteilte Einkaufslisten als Home-Assistant-To-do-Listen."""

from __future__ import annotations

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_ENTITY_ID, Platform
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.exceptions import ConfigEntryAuthFailed, ConfigEntryNotReady, HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType

from .api import KiepeApi, KiepeAuthError, KiepeError
from .const import ATTR_LIST_ID, CONF_TOKEN, CONF_URL, DOMAIN, NOTIFY_TYPES, SERVICE_NOTIFY
from .coordinator import KiepeCoordinator

PLATFORMS: list[Platform] = [Platform.TODO, Platform.SENSOR]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

type KiepeConfigEntry = ConfigEntry[KiepeCoordinator]

NOTIFY_SCHEMA = vol.Schema(
    {
        vol.Optional(ATTR_ENTITY_ID): cv.entity_ids,
        vol.Optional("list"): cv.string,
        vol.Required("type"): vol.In(NOTIFY_TYPES),
        vol.Optional("message"): vol.All(cv.string, vol.Length(max=200)),
    }
)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Dienst kiepe.notify registrieren ("Ich gehe einkaufen", "Einkauf erledigt", …)."""

    async def _notify(call: ServiceCall) -> dict:
        targets: list[tuple[KiepeCoordinator, str]] = []
        coordinators: list[KiepeCoordinator] = [
            e.runtime_data for e in hass.config_entries.async_entries(DOMAIN) if getattr(e, "runtime_data", None)
        ]
        for entity_id in call.data.get(ATTR_ENTITY_ID, []):
            state = hass.states.get(entity_id)
            list_id = state.attributes.get(ATTR_LIST_ID) if state else None
            coord = next((c for c in coordinators if c.data and list_id in c.data), None)
            if not coord:
                raise ServiceValidationError(f"{entity_id} ist keine Kiepe-Liste")
            targets.append((coord, list_id))
        if ref := call.data.get("list"):
            for coord in coordinators:
                for lid, lst in (coord.data or {}).items():
                    if lid == ref or lst.get("name", "").casefold() == ref.casefold():
                        targets.append((coord, lid))
        if not targets:
            raise ServiceValidationError("Bitte entity_id (To-do-Liste von Kiepe) oder list (Name/ID) angeben")
        results = {}
        for coord, list_id in targets:
            try:
                results[list_id] = await coord.api.notify(list_id, call.data["type"], call.data.get("message"))
            except KiepeError as err:
                raise HomeAssistantError(f"Kiepe: {err}") from err
        return {"lists": results}

    hass.services.async_register(DOMAIN, SERVICE_NOTIFY, _notify, schema=NOTIFY_SCHEMA, supports_response=SupportsResponse.OPTIONAL)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: KiepeConfigEntry) -> bool:
    api = KiepeApi(async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_TOKEN])
    try:
        await api.me()
    except KiepeAuthError as err:
        raise ConfigEntryAuthFailed(str(err)) from err
    except KiepeError as err:
        raise ConfigEntryNotReady(str(err)) from err
    coordinator = KiepeCoordinator(hass, entry, api)
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_reload_on_options))
    return True


async def _reload_on_options(hass: HomeAssistant, entry: KiepeConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: KiepeConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
