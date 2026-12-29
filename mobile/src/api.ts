import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

export const WEB = process.env.EXPO_PUBLIC_WEB_URL ?? "https://within-nu.vercel.app";

export class RequestError extends Error {
  /** 0 means the server was never reached, or never answered. */
  constructor(message: string, public status: number, public code = "") {
    super(message);
  }
}
export const messageOf = (e: unknown) => (e instanceof RequestError ? e.message : "Something went wrong. Try again.");

// The sign-in token sits in the phone's keystore. (A browser has none; that path is for tests.)
const KEY = "session";
const browser = Platform.OS === "web";
let token: string | null = null;
export async function loadToken() {
  token = browser ? localStorage.getItem(KEY) : await SecureStore.getItemAsync(KEY).catch(() => null);
  return token;
}
export async function saveToken(t: string | null) {
  token = t;
  if (browser) t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY);
  else await (t ? SecureStore.setItemAsync(KEY, t) : SecureStore.deleteItemAsync(KEY));
}

let onSignedOut = () => {};
export const whenSignedOut = (fn: () => void) => { onSignedOut = fn; };
export const endSession = () => onSignedOut();

export async function api<T = any>(path: string, method = "GET", body?: unknown, budget = ""): Promise<T> {
  const used = token;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 20_000);
  let status: number, text: string;
  try {
    const url = `${WEB}/api/v1${path}${budget ? `${path.includes("?") ? "&" : "?"}budget=${budget}` : ""}`;
    const res = await fetch(url, {
      method,
      signal: stop.signal,
      credentials: "omit",
      headers: { ...(used ? { authorization: `Bearer ${used}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    status = res.status;
    text = await res.text();
  } catch {
    throw new RequestError("You’re offline, or the connection is too slow. Try again in a moment.", 0);
  } finally {
    clearTimeout(timer);
  }
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* A proxy's error page. */ }
  if (status >= 200 && status < 300) return data;
  if (status === 401 && used && used === token) onSignedOut();
  throw new RequestError(data?.error?.message ?? "Something went wrong. Try again.", status, data?.error?.code);
}

// Small JSON files on the phone, for showing the last known state offline.
export async function readFile<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
export const writeFile = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value));
export const clearFiles = () => AsyncStorage.clear();
