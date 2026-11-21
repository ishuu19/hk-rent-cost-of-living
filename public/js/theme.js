// Runs before first paint so there is no light/dark flash.
try { const t = localStorage.getItem('theme'); if (t) document.documentElement.dataset.theme = t; } catch { /* storage blocked: follow the system */ }
