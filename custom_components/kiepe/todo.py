"""Jede Kiepe-Liste als To-do-Liste: anlegen, abhaken, umbenennen, löschen."""

from __future__ import annotations

from datetime import date
from typing import Any

from homeassistant.components.todo import TodoItem, TodoItemStatus, TodoListEntity, TodoListEntityFeature
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import KiepeConfigEntry
from .api import KiepeError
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
            async_add_entities(KiepeTodoList(coordinator, lid) for lid in new)

    _add_new()
    entry.async_on_unload(coordinator.async_add_listener(_add_new))


def _due(value: str | None) -> date | None:
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        return None


class KiepeTodoList(KiepeListEntity, TodoListEntity):
    _attr_name = None  # Name des Geräts = Name der Liste
    _attr_supported_features = (
        TodoListEntityFeature.CREATE_TODO_ITEM
        | TodoListEntityFeature.UPDATE_TODO_ITEM
        | TodoListEntityFeature.DELETE_TODO_ITEM
        | TodoListEntityFeature.SET_DESCRIPTION_ON_ITEM
        | TodoListEntityFeature.SET_DUE_DATE_ON_ITEM
    )

    def __init__(self, coordinator: KiepeCoordinator, list_id: str) -> None:
        super().__init__(coordinator, list_id)
        self._attr_unique_id = f"{self._base_uid}_todo"

    @property
    def todo_items(self) -> list[TodoItem] | None:
        lst = self.kiepe_list
        if lst is None:
            return None
        items = []
        for it in lst.get("items", []):
            items.append(
                TodoItem(
                    uid=it["id"],
                    summary=it["name"],
                    description=it.get("spec") or None,
                    status=TodoItemStatus.COMPLETED if it.get("status") == "done" else TodoItemStatus.NEEDS_ACTION,
                    due=_due(it.get("dueDate")),
                )
            )
        return items

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        lst = self.kiepe_list or {}
        return {ATTR_LIST_ID: self.list_id, "kind": lst.get("kind"), "role": lst.get("role")}

    async def _call(self, coro) -> None:
        try:
            await coro
        except KiepeError as err:
            raise HomeAssistantError(f"Kiepe: {err}") from err
        await self.coordinator.async_request_refresh()

    async def async_create_todo_item(self, item: TodoItem) -> None:
        body: dict[str, Any] = {"name": (item.summary or "").strip()[:120], "spec": (item.description or "")[:200]}
        if isinstance(item.due, date):
            body["dueDate"] = item.due.isoformat()
        await self._call(self.coordinator.api.add_items(self.list_id, [body]))

    async def async_update_todo_item(self, item: TodoItem) -> None:
        if not item.uid:
            raise HomeAssistantError("Artikel ohne ID")
        changes: dict[str, Any] = {}
        if item.summary is not None:
            changes["name"] = item.summary.strip()[:120]
        changes["spec"] = (item.description or "")[:200]
        if item.status is not None:
            changes["status"] = "done" if item.status == TodoItemStatus.COMPLETED else "open"
        changes["dueDate"] = item.due.isoformat() if isinstance(item.due, date) else None
        await self._call(self.coordinator.api.update_item(self.list_id, item.uid, changes))

    async def async_delete_todo_items(self, uids: list[str]) -> None:
        await self._call(self.coordinator.api.delete_items(self.list_id, list(uids)))
