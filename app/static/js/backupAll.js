import { hubUrl } from "./urls.js";

// ════════════════════════════════════════════════════════════
// Bouton « Sauvegarder tout » : lance la sauvegarde de tous les serveurs (outil interne → Nextcloud)
// puis suit son avancement jusqu'à la fin. Les toasts passent par l'événement « show-toast » de hub.js.
// ════════════════════════════════════════════════════════════

const btn = document.getElementById("backup-all-btn");
const label = document.getElementById("backup-all-label");

if (btn && label) {
  const IDLE_LABEL = label.textContent;
  const IDLE_TITLE = btn.title;
  const POLL_MS = 5000;
  let pollTimer = null;
  let wasRunning = false;

  const toast = (message, type = "info") =>
    document.dispatchEvent(new CustomEvent("show-toast", { detail: { message, type } }));

  async function api(path, options = {}) {
    const res = await fetch(hubUrl(path), { credentials: "same-origin", ...options });
    let data = {};
    try { data = await res.json(); } catch { /* corps non JSON */ }
    return { ok: res.ok, status: res.status, data };
  }

  function render(s) {
    const running = s.state === "running";
    btn.disabled = running;
    btn.classList.toggle("is-running", running);
    // Libellé court (largeur stable, la barre d'outils ne se réorganise pas) ; le serveur en cours est en infobulle.
    if (!running) {
      label.textContent = IDLE_LABEL;
      btn.title = IDLE_TITLE;
    } else if (s.total > 0 && s.current) {
      label.textContent = `Sauvegarde ${s.index}/${s.total}`;
      btn.title = `Sauvegarde en cours : ${s.current}`;
    } else {
      label.textContent = "Sauvegarde en cours…";
      btn.title = "Sauvegarde en cours";
    }
  }

  function announceResult(s) {
    if (s.success) {
      toast(`Sauvegarde terminée : ${s.ok} serveur(s) sauvegardé(s)`, "success");
    } else if (s.failed && s.failed.length) {
      toast(`Sauvegarde terminée avec ${s.failed.length} échec(s) : ${s.failed.join(", ")}`, "error");
    } else {
      toast(s.error || "La sauvegarde a échoué", "error");
    }
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(refresh, POLL_MS);
  }

  async function refresh() {
    let res;
    try {
      res = await api("api/backups/status");
    } catch {
      if (wasRunning) schedulePoll(); // coupure réseau passagère : on réessaie
      return;
    }
    if (!res.ok) {
      if (wasRunning) schedulePoll();
      return;
    }
    const running = res.data.state === "running";
    render(res.data);
    if (wasRunning && !running) announceResult(res.data);
    wasRunning = running;
    if (running) schedulePoll();
  }

  btn.addEventListener("click", async () => {
    if (!confirm("Lancer la sauvegarde de tous les serveurs ?\n\nElle peut durer plusieurs minutes.")) return;

    btn.disabled = true;
    try {
      const { ok, status, data } = await api("api/backups/run-all", { method: "POST" });
      if (ok) {
        toast("Sauvegarde lancée", "success");
        wasRunning = true;
        render({ ...data, state: "running" });
        schedulePoll();
      } else if (status === 409) {
        toast("Une sauvegarde est déjà en cours", "warning");
        wasRunning = true;
        await refresh();
      } else {
        btn.disabled = false;
        toast(data.error || `Erreur HTTP ${status}`, "error");
      }
    } catch {
      btn.disabled = false;
      toast("Impossible de joindre le serveur", "error");
    }
  });

  // Au chargement : si une sauvegarde tourne déjà (lancée par le cron ou par quelqu'un d'autre), on l'affiche.
  refresh();
}
