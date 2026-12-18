// Configuración del chat. Cambiar aquí si el repositorio o los nombres cambian.
window.CHAT_CONFIG = {
  owner: "malcaniz",
  repo: "bridge",
  etiquetaCanal: "canal",
  // login de GitHub → nombre que se muestra
  nombres: {
    malcaniz: "Miguel",
    redstovely: "Rafa",
    "claude[bot]": "Claude",
    "github-actions[bot]": "Claude",
  },
  // logins que se pintan como Claude (procesos y respuestas automáticas)
  claude: ["claude[bot]", "github-actions[bot]"],
  // Refresco adaptativo (segundos). Con la pestaña oculta no se pide nada.
  refresco: {
    activo: 6,          // mientras hay conversación activa
    tranquilo: 30,      // sin actividad desde hace más de `minutosActivo`
    dormido: 120,       // sin actividad desde hace más de `minutosTranquilo`
    minutosActivo: 2,
    minutosTranquilo: 10,
  },
};
