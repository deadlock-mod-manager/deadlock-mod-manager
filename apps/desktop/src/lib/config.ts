export const PRODUCTION_SERVER_URL = "https://api.deadlockmods.app";

export const SERVER_URL = import.meta.env.VITE_API_URL ?? PRODUCTION_SERVER_URL;

export const WEB_URL =
  import.meta.env.VITE_WEB_URL ?? "https://deadlockmods.app";

export const AUTH_URL =
  import.meta.env.VITE_AUTH_URL ?? "https://auth.deadlockmods.app";
