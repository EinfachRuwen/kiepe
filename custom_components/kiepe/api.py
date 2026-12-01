"""Kleiner Client für die REST-API von Kiepe (Bearer-Token, siehe /api/openapi.json)."""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

import aiohttp


class KiepeError(Exception):
    """Allgemeiner Fehler bei der Kommunikation mit Kiepe."""


class KiepeAuthError(KiepeError):
    """Token ungültig, abgelaufen oder ohne nötige Rechte."""


class KiepeConnectionError(KiepeError):
    """Kiepe ist nicht erreichbar."""


def normalize_url(url: str) -> str:
    """Adresse ohne abschließenden Schrägstrich, mit https:// falls kein Schema angegeben ist."""
    url = url.strip().rstrip("/")
    if not url.startswith(("http://", "https://")):
        url = f"https://{url}"
    return url


class KiepeApi:
    """Zugriff auf eine Kiepe-Instanz mit einem persönlichen Zugangstoken (kp_…)."""

    def __init__(self, session: aiohttp.ClientSession, url: str, token: str) -> None:
        self._session = session
        self.url = normalize_url(url)
        self._token = token.strip()

    async def _request(self, method: str, path: str, json: Any = None, headers: dict[str, str] | None = None) -> Any:
        hdrs = {"Authorization": f"Bearer {self._token}", "Accept": "application/json"}
        if headers:
            hdrs.update(headers)
        try:
            async with asyncio.timeout(20):
                async with self._session.request(method, f"{self.url}{path}", json=json, headers=hdrs) as resp:
                    data = await resp.json(content_type=None) if resp.content_length != 0 else {}
                    if resp.status in (401, 403):
                        raise KiepeAuthError((data or {}).get("message", f"HTTP {resp.status}"))
                    if resp.status >= 400:
                        raise KiepeError((data or {}).get("message", f"HTTP {resp.status}"))
                    return data or {}
        except (aiohttp.ClientError, TimeoutError) as err:
            raise KiepeConnectionError(str(err) or "Verbindung fehlgeschlagen") from err
        except ValueError as err:  # keine JSON-Antwort, z. B. falsche Adresse
            raise KiepeConnectionError("Antwort ist kein JSON – ist die Adresse richtig?") from err

    async def me(self) -> dict[str, Any]:
        """Konto zum Token (zum Prüfen der Zugangsdaten)."""
        return await self._request("GET", "/api/me")

    async def lists_with_items(self) -> list[dict[str, Any]]:
        """Alle Listen samt Artikeln in einer Anfrage."""
        data = await self._request("GET", "/api/lists?include=items")
        return data.get("lists", [])

    async def add_items(self, list_id: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Artikel hinzufügen. Der Idempotenz-Schlüssel verhindert Doppel, falls HA die Anfrage wiederholt."""
        data = await self._request(
            "POST", f"/api/lists/{list_id}/items", {"items": items}, {"Idempotency-Key": f"ha-{uuid.uuid4().hex}"}
        )
        return data.get("items", [])

    async def update_item(self, list_id: str, item_id: str, changes: dict[str, Any]) -> None:
        await self._request("PATCH", f"/api/lists/{list_id}/items/{item_id}", changes)

    async def delete_items(self, list_id: str, item_ids: list[str]) -> None:
        await self._request("POST", f"/api/lists/{list_id}/bulk", {"action": "delete_ids", "ids": item_ids})

    async def notify(self, list_id: str, kind: str, message: str | None = None) -> dict[str, Any]:
        body: dict[str, Any] = {"type": kind}
        if message:
            body["message"] = message[:200]
        return await self._request("POST", f"/api/lists/{list_id}/notify", body)
