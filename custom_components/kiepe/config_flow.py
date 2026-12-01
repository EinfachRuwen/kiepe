"""Einrichtung über die Oberfläche: Kiepe-Adresse und persönliches Zugangstoken."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import KiepeApi, KiepeAuthError, KiepeError, normalize_url
from .const import CONF_SCAN_INTERVAL, CONF_TOKEN, CONF_URL, DEFAULT_SCAN_INTERVAL, DOMAIN, MAX_SCAN_INTERVAL, MIN_SCAN_INTERVAL


class KiepeConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def _validate(self, url: str, token: str) -> tuple[dict[str, Any] | None, str | None]:
        api = KiepeApi(async_get_clientsession(self.hass), url, token)
        try:
            me = await api.me()
        except KiepeAuthError:
            return None, "invalid_auth"
        except KiepeError:
            return None, "cannot_connect"
        if me.get("via") != "token":
            return None, "invalid_auth"
        if "write" not in (me.get("scopes") or []):
            return me, "read_only"
        return me, None

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            url = normalize_url(user_input[CONF_URL])
            token = user_input[CONF_TOKEN].strip()
            me, error = await self._validate(url, token)
            if error and error != "read_only":
                errors["base"] = error
            elif error == "read_only" and not user_input.get("allow_read_only"):
                errors["base"] = "read_only"
            else:
                user = (me or {}).get("user", {})
                await self.async_set_unique_id(f"{url}::{user.get('id')}")
                self._abort_if_unique_id_configured()
                return self.async_create_entry(title=f"Kiepe ({user.get('name', url)})", data={CONF_URL: url, CONF_TOKEN: token})
        schema = vol.Schema(
            {
                vol.Required(CONF_URL, default=(user_input or {}).get(CONF_URL, "https://")): str,
                vol.Required(CONF_TOKEN): str,
                vol.Optional("allow_read_only", default=False): bool,
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        entry = self._get_reauth_entry()
        errors: dict[str, str] = {}
        if user_input is not None:
            _me, error = await self._validate(entry.data[CONF_URL], user_input[CONF_TOKEN])
            if error and error != "read_only":
                errors["base"] = error
            else:
                return self.async_update_reload_and_abort(entry, data_updates={CONF_TOKEN: user_input[CONF_TOKEN].strip()})
        return self.async_show_form(step_id="reauth_confirm", data_schema=vol.Schema({vol.Required(CONF_TOKEN): str}), errors=errors)

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return KiepeOptionsFlow()


class KiepeOptionsFlow(OptionsFlow):
    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        current = self.config_entry.options.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL)
        schema = vol.Schema(
            {vol.Required(CONF_SCAN_INTERVAL, default=current): vol.All(vol.Coerce(int), vol.Range(min=MIN_SCAN_INTERVAL, max=MAX_SCAN_INTERVAL))}
        )
        return self.async_show_form(step_id="init", data_schema=schema)
