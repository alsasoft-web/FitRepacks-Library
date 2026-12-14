import { openUrl } from "@tauri-apps/plugin-opener";

export async function openInBrowser(url?: string): Promise<void> {
  const target = url?.trim();
  if (!target) {return;}
  try {
    await openUrl(target);
  } catch {
    if (typeof window !== "undefined") {
      window.open(target, "_blank", "noopener,noreferrer");
    }
  }
}

export async function openInSteamStore(steamId?: string): Promise<void> {
  const id = steamId?.trim();
  if (!id) {return;}
  const webUrl = `https://store.steampowered.com/app/${id}`;
  try {
    await openUrl(`steam://store/${id}`);
  } catch {
    await openInBrowser(webUrl);
  }
}
