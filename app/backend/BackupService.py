"""
Client de l'outil de sauvegarde interne (VLAN INTERNAL-APPS).

C'est le serveur Flask qui appelle l'outil, jamais le navigateur : le jeton et l'adresse interne
restent côté serveur. Seuls les champs attendus sont renvoyés au navigateur.
"""
import logging

import requests

from app.config import Config

log = logging.getLogger(__name__)

# Champs transmis au navigateur (le reste de la réponse de l'outil est ignoré).
_PUBLIC_FIELDS = ("state", "trigger", "started_at", "finished_at", "success",
                  "total", "index", "current", "ok", "failed", "error")


class BackupServiceError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


class BackupService:
    @staticmethod
    def enabled() -> bool:
        return bool(Config.BACKUP_API_URL and Config.BACKUP_API_TOKEN)

    @staticmethod
    def _call(method: str, path: str) -> tuple[dict, int]:
        if not BackupService.enabled():
            raise BackupServiceError("Sauvegarde globale non configurée", 503)

        try:
            r = requests.request(
                method,
                f"{Config.BACKUP_API_URL}{path}",
                headers={"Authorization": f"Bearer {Config.BACKUP_API_TOKEN}", "Accept": "application/json"},
                timeout=Config.BACKUP_API_TIMEOUT,
                verify=Config.BACKUP_API_VERIFY_TLS,
            )
        except requests.Timeout:
            raise BackupServiceError("Le service de sauvegarde ne répond pas (timeout)", 504)
        except requests.RequestException as e:
            log.error("Service de sauvegarde injoignable : %s", e)
            raise BackupServiceError("Service de sauvegarde injoignable", 502)

        if r.status_code in (401, 403):
            # Problème de configuration (jeton) : on le journalise, sans détail côté navigateur.
            log.error("Service de sauvegarde : jeton refusé (HTTP %s), vérifier BACKUP_API_TOKEN", r.status_code)
            raise BackupServiceError("Service de sauvegarde mal configuré (authentification refusée)", 502)

        # 202 (démarrée) et 409 (déjà en cours) sont des réponses normales, avec le même format d'état.
        if r.status_code not in (200, 202, 409):
            log.error("Service de sauvegarde : HTTP %s inattendu", r.status_code)
            raise BackupServiceError("Réponse inattendue du service de sauvegarde", 502)

        try:
            data = r.json()
        except ValueError:
            raise BackupServiceError("Réponse invalide du service de sauvegarde", 502)

        return {k: data[k] for k in _PUBLIC_FIELDS if k in data}, r.status_code

    @staticmethod
    def start_all() -> tuple[dict, int]:
        """Lance la sauvegarde de tous les serveurs. Retourne (état, 202) ou (état, 409) si déjà en cours."""
        return BackupService._call("POST", "/api/backup")

    @staticmethod
    def status() -> dict:
        payload, _ = BackupService._call("GET", "/api/backup/status")
        return payload
