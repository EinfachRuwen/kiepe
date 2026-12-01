"""Sensor pro Liste: Anzahl offener Artikel (fällige, ohne "Demnächst")."""

from __future__ import annotations

from datetime import date
from typing import Any

from homeassistant.components.sensor import SensorEntity, SensorStateClass
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import KiepeConfigEntry
from .const import ATTR_LIST_ID
from .coordinator import KiepeCoordinator
from .entity import KiepeListEntity


async def async_setup_entry(hass: HomeAssistant, entry: KiepeConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    coordinator = entry.runtime_data
    known: set[str] = set()

    @callback
    def _add_new() -> None:
        new = [lid for lid in (coordinator.data or {}) if lid not in known]
        known.update(new)
        if new:
            async_add_entities(KiepeOpenItemsSensor(coordinator, lid) for lid in new)

    _add_new()
    entry.async_on_unload(coordinator.async_add_listener(_add_new))


class KiepeOpenItemsSensor(KiepeListEntity, SensorEntity):
    _attr_translation_key = "open_items"
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_icon = "mdi:basket"

    def __init__(self, coordinator: KiepeCoordinator, list_id: str) -> None:
        super().__init__(coordinator, list_id)
        self._attr_unique_id = f"{self._base_uid}_open_items"

    def _open(self) -> list[dict[str, Any]]:
        today = date.today().isoformat()
        return [
            i for i in (self.kiepe_list or {}).get("items", [])
            if i.get("status") == "open" and (not i.get("dueDate") or i["dueDate"] <= today)
        ]

    @property
    def native_value(self) -> int | None:
        return None if self.kiepe_list is None else len(self._open())

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {
            ATTR_LIST_ID: self.list_id,
            "items": [f"{i['name']} ({i['spec']})" if i.get("spec") else i["name"] for i in self._open()],
        }
