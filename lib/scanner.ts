import type { ScannedExecutable } from "./types";

// Common subfolder names where executable binaries hide inside game directories
const BINARY_SUBFOLDERS = new Set([
  "bin",
  "binaries",
  "win64",
  "win32",
  "x64",
  "x64_plus",
  "x64_legacy",
  "x86",
  "win",
  "system",
  "build",
  "release",
  "shipping",
  "engine",
  "game",
  "contents",
  "app",
  "windows",
]);

// Ignored directories (backups, tools, redistributables)
const IGNORED_DIRECTORIES = new Set([
  "backup",
  "backups",
  "ds4windows",
  "_redist",
  "redist",
  "_commonredist",
  "commonredist",
  "redistributables",
  "prereq",
  "prerequisites",
  "directx",
  "vcredist",
  "dotnet",
  "__installer",
  "support",
  "docs",
  "documentation",
  "thirdparty",
  "crashreport",
  "crashreporter",
  "easyanticheat",
  "battleye",
  "anticheat",
  "soundtrack",
  "ost",
  "artbook",
  "manual",
  "manuals",
  "sdk",
  "modtools",
  "$recycle.bin",
]);

// Non-game utility executables to ignore
const UTILITY_EXES = new Set([
  "unins000.exe",
  "uninstall.exe",
  "dxsetup.exe",
  "dxwebsetup.exe",
  "vc_redist.x64.exe",
  "vc_redist.x86.exe",
  "crashreporter.exe",
  "crashreportclient.exe",
  "easyanticheat.exe",
  "easyanticheat_eos_setup.exe",
  "unitycrashhandler64.exe",
  "unitycrashhandler32.exe",
  "battleye.exe",
  "install_battleye.exe",
  "uninstall_battleye.exe",
  "uplay_autoupdate.exe",
  "cefprocess.exe",
  "cef_subprocess.exe",
  "qtwebengineprocess.exe",
  "vcredist_x64.exe",
  "vcredist_x86.exe",
  "uninstaller.exe",
  "setup.exe",
  "updater.exe",
  "quicksfv.exe",
  "language selector.exe",
  "7za.exe",
  "redengineerrorreporter.exe",
  "idtechlauncher.exe",
  "rapidcrc.exe",
  "ueprereqsetup_x64.exe",
  "ue4prereqsetup_x64.exe",
  "ue5prereqsetup_x64.exe",
  "dotnetfx.exe",
  "physx.exe",
  "oalinst.exe",
  "openal.exe",
  "creationkit.exe",
  "f4se_loader.exe",
  "skse64_loader.exe",
]);

/**
 * Clean directory/file names to human readable Title Case
 */
function formatTitle(rawName: string): string {
  const cleaned = rawName
    .replace(/[._-]+/g, " ")
    .replace(/v\d+(\.\d+)*/gi, "")
    .replace(
      /\b(repack|fitgirl|dodi|gog|steam|crack|codex|flt|empress|build)\b/gi,
      "",
    )
    .trim();

  return cleaned
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Climb directory path to find true game root folder name
 */
function resolveGameRootFolder(
  fullFilePath: string,
  targetScanFolder?: string,
): {
  rootFolderName: string;
  cleanTitle: string;
} {
  const normalizedFile = fullFilePath.replace(/\\/g, "/");
  const fileParts = normalizedFile.split("/").filter(Boolean);

  if (targetScanFolder) {
    let normTarget = targetScanFolder.replace(/\\/g, "/");
    if (normTarget.toLowerCase().endsWith(".exe")) {
      // If user selected an executable directly, use its parent directory
      normTarget = normTarget.substring(0, normTarget.lastIndexOf("/"));
    }
    const targetParts = normTarget.split("/").filter(Boolean);

    // If the target folder is a parent of the executable file, use the top-level subfolder inside targetScanFolder (or targetScanFolder itself if exe is directly inside it)
    if (
      targetParts.length > 0 &&
      fileParts.length >= targetParts.length &&
      fileParts
        .slice(0, targetParts.length)
        .every((part, idx) => part.toLowerCase() === targetParts[idx].toLowerCase())
    ) {
      if (fileParts.length > targetParts.length + 1) {
        const subFolder = fileParts[targetParts.length];
        const nextFolder = fileParts[targetParts.length + 1]?.toLowerCase();
        // If the first subfolder under targetScanFolder is a binary folder (e.g. bin/x64)
        // or an Unreal project folder (<Project>/Binaries/...), targetScanFolder itself is the game root.
        if (
          BINARY_SUBFOLDERS.has(subFolder.toLowerCase()) ||
          nextFolder === "binaries"
        ) {
          const gameFolder = targetParts[targetParts.length - 1];
          return {
            rootFolderName: gameFolder,
            cleanTitle: formatTitle(gameFolder),
          };
        }
        // Exe is inside a game subfolder inside the library directory (e.g. D:\Games\DOOM Eternal\...)
        return {
          rootFolderName: subFolder,
          cleanTitle: formatTitle(subFolder),
        };
      } else if (fileParts.length === targetParts.length + 1) {
        // Exe is directly inside target scan folder
        const gameFolder = targetParts[targetParts.length - 1];
        return {
          rootFolderName: gameFolder,
          cleanTitle: formatTitle(gameFolder),
        };
      }
    }
  }

  if (fileParts.length <= 1) {
    const file = fileParts[0] || "Unknown Game";
    const title = formatTitle(file.replace(/\.exe$/i, ""));
    return { rootFolderName: file, cleanTitle: title };
  }

  // Remove filename
  fileParts.pop();

  // Walk up directory chain while current folder is in BINARY_SUBFOLDERS
  while (fileParts.length > 1) {
    const currentFolder = fileParts[fileParts.length - 1].toLowerCase();
    if (BINARY_SUBFOLDERS.has(currentFolder)) {
      fileParts.pop();
    } else {
      break;
    }
  }

  const rootFolderName = fileParts[fileParts.length - 1] || "Unknown Game";
  const cleanTitle = formatTitle(rootFolderName);

  return { rootFolderName, cleanTitle };
}

/**
 * Filter out non-game exes and score likely game executable
 */
export function isLikelyGameExecutable(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  const pathParts = normalized.toLowerCase().split("/").filter(Boolean);
  const fileName = pathParts[pathParts.length - 1] || "";

  if (!fileName.endsWith(".exe")) {
    return false;
  }

  // Check if any directory segment is an ignored directory (e.g. backup, ds4windows)
  for (let i = 0; i < pathParts.length - 1; i++) {
    const dir = pathParts[i];
    if (IGNORED_DIRECTORIES.has(dir) || dir.includes("ds4windows")) {
      return false;
    }
  }

  if (UTILITY_EXES.has(fileName)) {
    return false;
  }
  if (
    fileName.includes("unins") ||
    fileName.includes("crash") ||
    fileName.includes("setup") ||
    fileName.includes("dxsetup") ||
    fileName.includes("vcredist") ||
    fileName.includes("installer") ||
    fileName.includes("quicksfv") ||
    fileName.includes("prereq") ||
    fileName.includes("redist") ||
    fileName.includes("dotnet") ||
    fileName.includes("physx") ||
    fileName.includes("oalinst") ||
    fileName.includes("subprocess") ||
    fileName.includes("webengine") ||
    fileName.includes("easyanticheat") ||
    fileName.includes("battleye") ||
    fileName.includes("anticheat") ||
    fileName.includes("dedicatedserver") ||
    fileName.includes("dedicated_server")
  ) {
    return false;
  }
  return true;
}

export interface ScannedFileEntry {
  path: string;
  fileName: string;
  size?: number;
}

const SECONDARY_EXE_PENALTIES: { pattern: RegExp; penalty: number }[] = [
  { pattern: /\b(pre)?launcher\b|launcher|bootstrap|start_protected_game|starter/i, penalty: 45 },
  {
    pattern:
      /config|settings|options|benchmark|diag(nostic)?|editor|devkit|server|dedicated|headless|console|updat(e|er)|patch(er)?|helper|overlay|service|daemon|keygen|activation|\btools?\b|\bmod\b/i,
    penalty: 60,
  },
];

function normalizeAlnum(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function getNormalizedParts(filePath: string): string[] {
  return filePath.replace(/\\/g, "/").split("/").filter(Boolean);
}

/**
 * Score a candidate executable within a single game folder so the main game binary wins
 * over launchers, helpers, config tools, and secondary binaries.
 */
export function scoreGameExecutable(
  entry: ScannedFileEntry,
  gameRootName: string,
  depthFromRoot: number,
): number {
  const fileName = entry.fileName || getNormalizedParts(entry.path).pop() || "";
  const baseName = fileName.replace(/\.exe$/i, "");
  const normExe = normalizeAlnum(baseName);
  const normRoot = normalizeAlnum(gameRootName);
  const lowerPath = entry.path.replace(/\\/g, "/").toLowerCase();

  let score = 0;

  if (normExe && normRoot) {
    if (normExe === normRoot) {
      score += 100;
    } else if (
      normRoot.length >= 4 &&
      (normExe.includes(normRoot) || normRoot.includes(normExe))
    ) {
      score += 60;
    } else {
      const rootWords = gameRootName
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3);
      let wordScore = 0;
      for (const word of rootWords) {
        if (normExe.includes(word)) {
          wordScore += 20;
        }
      }
      score += Math.min(40, wordScore);
    }
  }

  if (/-win(64|32)-shipping\.exe$/i.test(fileName) || /-shipping\.exe$/i.test(fileName)) {
    score += 25;
  }

  if (
    lowerPath.includes("/bin/x64/") ||
    lowerPath.includes("/binaries/win64/") ||
    lowerPath.includes("/win64/") ||
    lowerPath.includes("/x64/")
  ) {
    score += 10;
  }

  if (depthFromRoot === 1) {
    score += 15;
  }

  if (typeof entry.size === "number" && entry.size > 0) {
    if (entry.size >= 20 * 1024 * 1024) {
      score += 30;
    } else if (entry.size >= 5 * 1024 * 1024) {
      score += 15;
    } else if (entry.size >= 1024 * 1024) {
      score += 5;
    }
  }

  for (const { pattern, penalty } of SECONDARY_EXE_PENALTIES) {
    if (pattern.test(baseName)) {
      score -= penalty;
    }
  }

  if (
    lowerPath.includes("/thirdparty/") ||
    lowerPath.includes("/tools/") ||
    lowerPath.includes("/extras/")
  ) {
    score -= 80;
  }

  return score;
}

/**
 * Group scanned executables by game folder and keep only the single best game executable per game.
 */
export function selectPrimaryGameExecutables(
  entries: ScannedFileEntry[],
  targetScanFolder?: string,
): ScannedFileEntry[] {
  const validEntries = entries.filter((e) => isLikelyGameExecutable(e.path));
  if (validEntries.length <= 1) {
    return validEntries;
  }

  const normTarget = targetScanFolder
    ? targetScanFolder.trim().replace(/\\/g, "/").replace(/\/+$/, "")
    : "";
  const targetParts =
    normTarget && !normTarget.toLowerCase().endsWith(".exe")
      ? normTarget.split("/").filter(Boolean)
      : [];

  let isSingleGameFolder = false;
  if (targetParts.length > 0) {
    for (const entry of validEntries) {
      const parts = getNormalizedParts(entry.path);
      const matchesTarget =
        parts.length > targetParts.length &&
        parts
          .slice(0, targetParts.length)
          .every((p, idx) => p.toLowerCase() === targetParts[idx].toLowerCase());
      if (!matchesTarget) {
        continue;
      }
      if (parts.length === targetParts.length + 1) {
        isSingleGameFolder = true;
        break;
      }
      const firstSub = parts[targetParts.length].toLowerCase();
      const secondSub = parts[targetParts.length + 1]?.toLowerCase();
      if (BINARY_SUBFOLDERS.has(firstSub) || secondSub === "binaries") {
        isSingleGameFolder = true;
        break;
      }
    }
  }

  const groups = new Map<
    string,
    { rootName: string; rootDepth: number; items: { entry: ScannedFileEntry; depth: number }[] }
  >();

  for (const entry of validEntries) {
    const parts = getNormalizedParts(entry.path);
    let rootKey: string;
    let rootName: string;
    let rootDepth: number;

    const matchesTarget =
      targetParts.length > 0 &&
      parts.length > targetParts.length &&
      parts
        .slice(0, targetParts.length)
        .every((p, idx) => p.toLowerCase() === targetParts[idx].toLowerCase());

    if (matchesTarget && isSingleGameFolder) {
      rootKey = targetParts.join("/").toLowerCase();
      rootName = targetParts[targetParts.length - 1];
      rootDepth = targetParts.length;
    } else if (matchesTarget) {
      const gameFolder = parts[targetParts.length];
      rootKey = [...targetParts, gameFolder].join("/").toLowerCase();
      rootName = gameFolder;
      rootDepth = targetParts.length + 1;
    } else {
      const dirParts = parts.slice(0, -1);
      while (dirParts.length > 1) {
        const last = dirParts[dirParts.length - 1].toLowerCase();
        if (BINARY_SUBFOLDERS.has(last)) {
          dirParts.pop();
        } else {
          break;
        }
      }
      rootKey = dirParts.join("/").toLowerCase();
      rootName = dirParts[dirParts.length - 1] || "Unknown Game";
      rootDepth = dirParts.length;
    }

    const depthFromRoot = Math.max(1, parts.length - rootDepth);
    const existing = groups.get(rootKey);
    if (existing) {
      existing.items.push({ entry, depth: depthFromRoot });
    } else {
      groups.set(rootKey, {
        rootName,
        rootDepth,
        items: [{ entry, depth: depthFromRoot }],
      });
    }
  }

  const winners: ScannedFileEntry[] = [];
  for (const group of groups.values()) {
    let best = group.items[0];
    let bestScore = scoreGameExecutable(best.entry, group.rootName, best.depth);

    for (let i = 1; i < group.items.length; i++) {
      const candidate = group.items[i];
      const candidateScore = scoreGameExecutable(
        candidate.entry,
        group.rootName,
        candidate.depth,
      );
      if (
        candidateScore > bestScore ||
        (candidateScore === bestScore &&
          (candidate.entry.size ?? 0) > (best.entry.size ?? 0)) ||
        (candidateScore === bestScore &&
          (candidate.entry.size ?? 0) === (best.entry.size ?? 0) &&
          candidate.depth < best.depth)
      ) {
        best = candidate;
        bestScore = candidateScore;
      }
    }
    winners.push(best.entry);
  }

  return winners;
}

/**
 * Parse target path into ScannedExecutable structure
 */
export function parseScannedPath(
  fullPath: string,
  targetScanFolder?: string,
): ScannedExecutable {
  const fileName = fullPath.replace(/\\/g, "/").split("/").pop() || "";
  const { rootFolderName, cleanTitle } = resolveGameRootFolder(
    fullPath,
    targetScanFolder,
  );
  const isLikely = isLikelyGameExecutable(fullPath);

  return {
    id: `scan-${Math.random().toString(36).substring(2, 9)}`,
    fileName,
    fullPath,
    detectedGameTitle: cleanTitle,
    detectedRootFolder: rootFolderName,
    isLikelyGameExe: isLikely,
  };
}

/**
 * Recursively scan folder path using @tauri-apps/plugin-fs
 */
export async function scanDirectory(
  folderPath: string,
): Promise<ScannedFileEntry[]> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    if (folderPath.toLowerCase().endsWith(".exe")) {
      const fileName = folderPath.replace(/\\/g, "/").split("/").pop() || "";
      return [{ path: folderPath, fileName }];
    }
    return [];
  }

  const clean = folderPath.trim().replace(/\\/g, "/");
  if (clean.toLowerCase().endsWith(".exe")) {
    const fileName = clean.split("/").pop() || "";
    return [{ path: folderPath, fileName }];
  }

  const results: ScannedFileEntry[] = [];

  try {
    const { readDir, exists, stat } = await import("@tauri-apps/plugin-fs");
    if (!(await exists(clean))) {return [];}

    const queue: { dir: string; depth: number }[] = [{ dir: clean, depth: 0 }];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current.depth > 5) {continue;}

      try {
        const entries = await readDir(current.dir);
        for (const entry of entries) {
          const entryPath = `${current.dir}/${entry.name}`;
          if (entry.isDirectory) {
            const lower = entry.name.toLowerCase();
            if (
              !IGNORED_DIRECTORIES.has(lower) &&
              !lower.includes("ds4windows")
            ) {
              queue.push({ dir: entryPath, depth: current.depth + 1 });
            }
          } else if (entry.isFile) {
            const fileName = entry.name;
            if (fileName.toLowerCase().endsWith(".exe")) {
              if (
                !UTILITY_EXES.has(fileName.toLowerCase()) &&
                isLikelyGameExecutable(entryPath)
              ) {
                let size: number | undefined;
                try {
                  const info = await stat(entryPath);
                  if (typeof info?.size === "number") {
                    size = info.size;
                  }
                } catch {}
                results.push({
                  path: entryPath.replace(/\//g, "\\"),
                  fileName,
                  size,
                });
              }
            }
          }
        }
      } catch {}
    }
  } catch (err) {
    console.error("Error scanning directory in frontend:", err);
  }

  return selectPrimaryGameExecutables(results, folderPath);
}

/**
 * Check if the given game directory or executable path contains FitGirl signature
 * (such as `_Redist/fitgirl.md5` or `fitgirl.md5` in main directory).
 */
export async function detectIsFitgirlRepack(
  exeOrFolderPath: string,
): Promise<boolean> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return false;
  }
  if (!exeOrFolderPath || !exeOrFolderPath.trim()) {
    return false;
  }

  try {
    const { exists, readDir } = await import("@tauri-apps/plugin-fs");
    const clean = exeOrFolderPath.trim().replace(/\\/g, "/");
    let currentDir: string | null = clean.toLowerCase().endsWith(".exe")
      ? clean.substring(0, clean.lastIndexOf("/"))
      : clean;

    for (let i = 0; i < 5; i++) {
      if (!currentDir || currentDir.length <= 3) {break;}

      if (await exists(currentDir)) {
        // Direct checks
        if (await exists(`${currentDir}/fitgirl.md5`)) {return true;}
        if (await exists(`${currentDir}/_Redist/fitgirl.md5`)) {return true;}
        if (await exists(`${currentDir}/redist/fitgirl.md5`)) {return true;}

        try {
          const entries = await readDir(currentDir);
          for (const entry of entries) {
            const lower = entry.name.toLowerCase();
            if (entry.isFile && lower === "fitgirl.md5") {return true;}
            if (
              entry.isDirectory &&
              (lower === "_redist" || lower === "redist")
            ) {
              if (await exists(`${currentDir}/${entry.name}/fitgirl.md5`)) {
                return true;
              }
            }
          }
        } catch {}
      }

      currentDir = currentDir.substring(0, currentDir.lastIndexOf("/"));
    }
  } catch (err) {
    console.error("Error checking fitgirl repack signature:", err);
  }

  return false;
}

/**
 * Find uninstaller executable in game folder or parent folders
 */
export async function checkUninstallerExe(
  exePath: string,
): Promise<string | null> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return null;
  }
  if (!exePath || !exePath.trim()) {
    return null;
  }

  const uninstallerNames = [
    "unins000.exe",
    "uninstall.exe",
    "uninstaller.exe",
    "unins001.exe",
    "unins002.exe",
    "setup.exe",
  ];

  try {
    const { exists, readDir } = await import("@tauri-apps/plugin-fs");
    const clean = exePath.trim().replace(/\\/g, "/");
    let currentDir: string | null = clean.toLowerCase().endsWith(".exe")
      ? clean.substring(0, clean.lastIndexOf("/"))
      : clean;

    for (let i = 0; i < 4; i++) {
      if (!currentDir || currentDir.length <= 3) {break;}

      if (await exists(currentDir)) {
        for (const name of uninstallerNames) {
          const candidate = `${currentDir}/${name}`;
          if (await exists(candidate)) {
            return candidate.replace(/\//g, "\\");
          }
        }

        try {
          const entries = await readDir(currentDir);
          for (const entry of entries) {
            if (entry.isFile) {
              const lower = entry.name.toLowerCase();
              if (
                lower === "unins000.exe" ||
                lower === "uninstall.exe" ||
                lower === "uninstaller.exe"
              ) {
                return `${currentDir}/${entry.name}`.replace(/\//g, "\\");
              }
            }
          }
        } catch {}
      }

      currentDir = currentDir.substring(0, currentDir.lastIndexOf("/"));
    }
  } catch (err) {
    console.error("Error checking uninstaller executable:", err);
  }

  return null;
}

/**
 * Launch uninstaller executable via @tauri-apps/plugin-opener
 */
export async function uninstallGameExe(exePath: string): Promise<boolean> {
  const uninstaller = await checkUninstallerExe(exePath);
  if (!uninstaller) {return false;}

  try {
    const { openPath } = await import("@tauri-apps/plugin-opener");
    await openPath(uninstaller);
    return true;
  } catch (err) {
    console.error("Failed to launch uninstaller:", err);
    return false;
  }
}


