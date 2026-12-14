import { invoke } from "@tauri-apps/api/core";

export interface SystemSpecs {
  os: string;
  cpuName: string;
  cpuCores: number;
  ramGb: number;
  gpuName: string;
  vramGb: number;
  freeStorageGb: number;
}

export interface ParsedRequirements {
  os?: string;
  cpu?: string;
  ramGb?: number;
  ramText?: string;
  gpu?: string;
  vramGb?: number;
  storageGb?: number;
  storageText?: string;
}

export type CheckStatus = "pass_rec" | "pass_min" | "fail" | "info";

export interface RequirementCheckItem {
  label: "RAM" | "Storage" | "GPU / VRAM" | "Processor" | "OS";
  yourSpec: string;
  minSpec?: string;
  recSpec?: string;
  status: CheckStatus;
}

export interface CanIRunItResult {
  overall: "recommended" | "minimum" | "below" | "unknown";
  checks: RequirementCheckItem[];
}

let cachedSpecs: SystemSpecs | null = null;
let specsPromise: Promise<SystemSpecs> | null = null;

export async function getSystemSpecs(): Promise<SystemSpecs> {
  if (cachedSpecs) return cachedSpecs;
  if (specsPromise) return specsPromise;

  specsPromise = (async () => {
    try {
      if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
        const res = await invoke<SystemSpecs>("get_system_specs");
        cachedSpecs = res;
        return res;
      }
    } catch (err) {
      console.warn("[CanIRunIt] Failed to invoke get_system_specs:", err);
    }

    const nav = typeof navigator !== "undefined" ? (navigator as any) : {};
    const fallback: SystemSpecs = {
      os: "Windows",
      cpuName: "Detected Browser CPU",
      cpuCores: Number(nav.hardwareConcurrency) || 4,
      ramGb: Number(nav.deviceMemory) || 0,
      gpuName: "Unknown GPU",
      vramGb: 0,
      freeStorageGb: 0,
    };
    cachedSpecs = fallback;
    return fallback;
  })();

  return specsPromise;
}

function extractLine(text: string, labelPattern: RegExp): string | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (labelPattern.test(line)) {
      return line.replace(labelPattern, "").trim();
    }
  }
  return undefined;
}

function parseSizeGb(text?: string): number | undefined {
  if (!text) return undefined;
  const gbMatch = text.match(/(\d+(?:\.\d+)?)\s*GB/i);
  if (gbMatch) return parseFloat(gbMatch[1]);
  const mbMatch = text.match(/(\d+(?:\.\d+)?)\s*MB/i);
  if (mbMatch) return Math.round((parseFloat(mbMatch[1]) / 1024) * 10) / 10;
  return undefined;
}

export function parseRequirementsText(raw?: string): ParsedRequirements {
  if (!raw) return {};
  const os = extractLine(raw, /^OS(?:\s*\*)?:\s*/i);
  const cpu = extractLine(raw, /^(?:Processor|CPU)(?:\s*\*)?:\s*/i);
  const ramText = extractLine(raw, /^(?:Memory|RAM)(?:\s*\*)?:\s*/i);
  const gpu = extractLine(raw, /^(?:Graphics|Video Card|GPU)(?:\s*\*)?:\s*/i);
  const storageText = extractLine(
    raw,
    /^(?:Storage|Hard Drive|Disk Space)(?:\s*\*)?:\s*/i,
  );

  const vramMatch = gpu?.match(/(\d+(?:\.\d+)?)\s*GB\s*(?:VRAM)?/i);
  const vramGb = vramMatch ? parseFloat(vramMatch[1]) : undefined;

  return {
    os,
    cpu,
    ramGb: parseSizeGb(ramText),
    ramText,
    gpu,
    vramGb,
    storageGb: parseSizeGb(storageText),
    storageText,
  };
}

function checkNumeric(
  yours: number,
  minVal?: number,
  recVal?: number,
  tolerance = 0,
): CheckStatus {
  if (yours <= 0 || (minVal === undefined && recVal === undefined)) {
    return "info";
  }
  const effective = yours + tolerance;
  if (minVal !== undefined && effective < minVal) {
    return "fail";
  }
  if (recVal !== undefined && effective >= recVal) {
    return "pass_rec";
  }
  return "pass_min";
}

const GPU_SCORE_TABLE: Array<[RegExp, number]> = [
  [/rtx\s*5090/i, 100], [/rtx\s*5080/i, 92], [/rtx\s*5070\s*ti/i, 86], [/rtx\s*5070/i, 80], [/rtx\s*5060/i, 70],
  [/rtx\s*4090/i, 96], [/rtx\s*4080/i, 88], [/rtx\s*4070\s*ti/i, 82], [/rtx\s*4070/i, 76], [/rtx\s*4060\s*ti/i, 66], [/rtx\s*4060/i, 60], [/rtx\s*4050/i, 52],
  [/rtx\s*3090/i, 84], [/rtx\s*3080\s*ti/i, 81], [/rtx\s*3080/i, 78], [/rtx\s*3070\s*ti/i, 72], [/rtx\s*3070/i, 68], [/rtx\s*3060\s*ti/i, 62], [/rtx\s*3060/i, 54], [/rtx\s*3050/i, 42],
  [/rtx\s*2080\s*ti/i, 72], [/rtx\s*2080/i, 65], [/rtx\s*2070/i, 58], [/rtx\s*2060\s*super/i, 55], [/rtx\s*2060/i, 50],
  [/gtx\s*1660\s*(?:ti|super)?/i, 44], [/gtx\s*1650\s*(?:super|ti)?/i, 34],
  [/gtx\s*1080\s*ti/i, 60], [/gtx\s*1080/i, 52], [/gtx\s*1070\s*ti/i, 48], [/gtx\s*1070/i, 45], [/gtx\s*1060/i, 36], [/gtx\s*1050\s*ti/i, 28], [/gtx\s*1050/i, 24],
  [/gtx\s*980\s*ti/i, 42], [/gtx\s*980/i, 36], [/gtx\s*970/i, 32], [/gtx\s*960/i, 22], [/gtx\s*950/i, 18],
  [/gtx\s*780/i, 26], [/gtx\s*770/i, 22], [/gtx\s*760/i, 18], [/gtx\s*750\s*ti/i, 16], [/gtx\s*750/i, 14],
  [/rx\s*9070/i, 84], [/rx\s*7900\s*xt/i, 88], [/rx\s*7900/i, 84], [/rx\s*7800/i, 74], [/rx\s*7700/i, 66], [/rx\s*7600/i, 54],
  [/rx\s*6950|rx\s*6900/i, 78], [/rx\s*6800/i, 72], [/rx\s*6750|rx\s*6700/i, 62], [/rx\s*6650|rx\s*6600/i, 52], [/rx\s*6500/i, 34], [/rx\s*6400/i, 26],
  [/rx\s*5700\s*xt/i, 58], [/rx\s*5700/i, 52], [/rx\s*5600/i, 46], [/rx\s*5500/i, 36],
  [/rx\s*590/i, 40], [/rx\s*580/i, 36], [/rx\s*570/i, 32], [/rx\s*560/i, 22], [/rx\s*550/i, 16],
  [/rx\s*480/i, 34], [/rx\s*470/i, 30], [/rx\s*460/i, 20],
  [/vega\s*64/i, 46], [/vega\s*56/i, 42],
  [/arc\s*b580/i, 60], [/arc\s*b570/i, 54], [/arc\s*a770/i, 54], [/arc\s*a750/i, 50], [/arc\s*a580/i, 44], [/arc\s*a380/i, 28],
  [/iris\s*xe|uhd\s*graphics|vega\s*[3-9]|vega\s*1[01]/i, 14],
];

function estimateGpuScore(gpuText?: string): number | undefined {
  if (!gpuText) return undefined;
  const parts = gpuText.split(/[\/|,]|(?:\bor\b)/i).map((p) => p.trim()).filter(Boolean);
  const scores: number[] = [];
  for (const part of parts) {
    for (const [re, baseScore] of GPU_SCORE_TABLE) {
      if (re.test(part)) {
        const isLaptop = /\b(?:laptop|mobile|max-q)\b/i.test(part);
        const isSuperOrTi = /\b(?:super|ti)\b/i.test(part) && !/ti/i.test(re.source);
        let score = baseScore;
        if (isLaptop) score = Math.round(score * 0.85);
        if (isSuperOrTi) score = Math.round(score * 1.08);
        scores.push(score);
        break;
      }
    }
  }
  // If multiple GPUs are listed (e.g. GTX 1060 / RX 580), meeting the lowest listed one satisfies the tier
  return scores.length > 0 ? Math.min(...scores) : undefined;
}

export function evaluateCanIRunIt(
  specs: SystemSpecs,
  reqs?: { minimum?: string; recommended?: string } | null,
): CanIRunItResult {
  if (!reqs || (!reqs.minimum && !reqs.recommended)) {
    return { overall: "unknown", checks: [] };
  }

  const min = parseRequirementsText(reqs.minimum);
  const rec = parseRequirementsText(reqs.recommended);

  const checks: RequirementCheckItem[] = [];

  // 1. RAM (0.6 GB tolerance so 15.6 GB usable matches 16 GB RAM)
  if (min.ramText || rec.ramText) {
    checks.push({
      label: "RAM",
      yourSpec: specs.ramGb > 0 ? `${specs.ramGb} GB` : "Unknown",
      minSpec: min.ramText,
      recSpec: rec.ramText,
      status: checkNumeric(specs.ramGb, min.ramGb, rec.ramGb, 0.6),
    });
  }

  // 2. Storage
  if (min.storageText || rec.storageText) {
    checks.push({
      label: "Storage",
      yourSpec:
        specs.freeStorageGb > 0 ? `${specs.freeStorageGb} GB free` : "Unknown",
      minSpec: min.storageText,
      recSpec: rec.storageText,
      status: checkNumeric(specs.freeStorageGb, min.storageGb, rec.storageGb),
    });
  }

  // 3. GPU / VRAM (compare GPU performance tier first, fallback to VRAM)
  if (min.gpu || rec.gpu) {
    const gpuDisplay =
      specs.vramGb > 0
        ? `${specs.gpuName} (${specs.vramGb} GB)`
        : specs.gpuName;
    const yourGpuScore = estimateGpuScore(specs.gpuName);
    const minGpuScore = estimateGpuScore(min.gpu);
    const recGpuScore = estimateGpuScore(rec.gpu);

    let gpuStatus: CheckStatus = "info";
    if (yourGpuScore !== undefined && (minGpuScore !== undefined || recGpuScore !== undefined)) {
      gpuStatus = checkNumeric(yourGpuScore, minGpuScore, recGpuScore);
    } else if (specs.vramGb > 0 && (min.vramGb !== undefined || rec.vramGb !== undefined)) {
      gpuStatus = checkNumeric(specs.vramGb, min.vramGb, rec.vramGb);
    }

    checks.push({
      label: "GPU / VRAM",
      yourSpec: gpuDisplay,
      minSpec: min.gpu,
      recSpec: rec.gpu,
      status: gpuStatus,
    });
  }

  // 4. Processor
  if (min.cpu || rec.cpu) {
    checks.push({
      label: "Processor",
      yourSpec: `${specs.cpuName} (${specs.cpuCores} threads)`,
      minSpec: min.cpu,
      recSpec: rec.cpu,
      status: "info",
    });
  }

  // 5. OS
  if (min.os || rec.os) {
    const osLower = specs.os.toLowerCase();
    const isWin11 = osLower.includes("11");
    const isWin10OrNewer = isWin11 || osLower.includes("10");
    let osStatus: CheckStatus = "info";
    if (min.os) {
      if (/windows\s*11/i.test(min.os) && !isWin11 && osLower.includes("windows")) {
        osStatus = "fail";
      } else if (isWin10OrNewer) {
        osStatus = rec.os && /windows\s*11/i.test(rec.os) && !isWin11 ? "pass_min" : "pass_rec";
      }
    }
    checks.push({
      label: "OS",
      yourSpec: specs.os,
      minSpec: min.os,
      recSpec: rec.os,
      status: osStatus,
    });
  }

  const statuses = checks.map((c) => c.status);
  let overall: CanIRunItResult["overall"] = "unknown";
  if (statuses.includes("fail")) {
    overall = "below";
  } else if (statuses.some((s) => s === "pass_min")) {
    overall = "minimum";
  } else if (statuses.some((s) => s === "pass_rec")) {
    overall = "recommended";
  }

  return { overall, checks };
}
