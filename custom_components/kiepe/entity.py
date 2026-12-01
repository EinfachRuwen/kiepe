"""Gemeinsame Basis für Kiepe-Entitäten (eine Liste = ein Gerät)."""

from __future__ import annotations

from typing import Any

from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import KiepeCoordinator


class KiepeListEntity(CoordinatorEntity[KiepeCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, coordinator: KiepeCoordinator, list_id: str) -> None:
        super().__init__(coordinator)
        self.list_id = list_id
        base = coordinator.config_entry.unique_id or coordinator.config_entry.entry_id
        self._base_uid = f"{base}_{list_id}"
        lst = self.kiepe_list or {}
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, self._base_uid)},
            name=lst.get("name", "Kiepe"),
            manufacturer="Kiepe",
            model={"pantry": "Vorrat", "template": "Vorlage"}.get(lst.get("kind", ""), "Einkaufsliste"),
            entry_type=DeviceEntryType.SERVICE,
            configuration_url=f"{coordinator.api.url}/lists/{list_id}",
        )

    @property
    def kiepe_list(self) -> dict[str, Any] | None:
        return (self.coordinator.data or {}).get(self.list_id)

    @property
    def available(self) -> bool:
        return super().available and self.kiepe_list is not None
