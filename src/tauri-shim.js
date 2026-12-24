(function () {
  if (window.electronAPI || !window.__TAURI__) return;
  const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args || {});
  const safe = (promise, fallback) => promise.catch(() => fallback);

  window.electronAPI = {
    setRunInBackground: (enabled) => {
      invoke("set_run_in_background_cmd", { enabled: !!enabled }).catch(() => {});
    },
    setOpenAtLogin: (enabled) => {
      invoke("set_open_at_login", { enabled: !!enabled }).catch(() => {});
    },
    getOpenAtLogin: () => safe(invoke("get_open_at_login"), false),
    applyStartupPrefs: (prefs) => {
      invoke("apply_startup_prefs", { prefs: prefs || {} }).catch(() => {});
    },
    checkForUpdates: () => safe(invoke("check_for_updates"), { ok: false }),
    quitAndInstallUpdate: () => safe(invoke("quit_and_install_update"), false),
    downloadUpdate: () => safe(invoke("download_update"), { ok: false }),
    clearUpdateCache: () => safe(invoke("clear_update_cache"), false),
    getAppVersion: () => safe(invoke("get_app_version"), null),
    onUpdateStatus: (handler) => {
      let unlisten = null;
      window.__TAURI__.event.listen("momento-update-status", (e) => {
        try { handler(e.payload); } catch (err) {}
      }).then((fn) => { unlisten = fn; }).catch(() => {});
      return () => { if (unlisten) unlisten(); };
    },
    createBackup: (payload) => safe(invoke("backup_create", { payload: payload || {} }), { ok: false, error: "Backup failed" }),
    listBackups: (payload) => safe(invoke("backup_list", { payload: payload || {} }), { ok: false, items: [] }),
    restoreBackup: (payload) => safe(invoke("backup_restore", { payload: payload || {} }), { ok: false, error: "Restore failed" }),
    deleteBackup: (payload) => safe(invoke("backup_delete", { payload: payload || {} }), { ok: false, error: "Delete failed" }),
    isDesktop: true
  };
})();
