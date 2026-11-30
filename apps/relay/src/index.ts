import { createApp } from "./app.js";

export type { Env } from "./env.js";

// Point d'entrée du Worker : seul l'export par défaut est autorisé ici par le runtime.
export default createApp();
