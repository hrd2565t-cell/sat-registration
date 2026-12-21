import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getSupabaseAdminClient } from "./supabase/service";
import {
  appendAffiliationTransferToStoreData,
  createEmptyAffiliationHistoryStore,
  sanitizeAffiliationHistoryStoreData,
  syncCorrectionInHistoryStoreData,
  type AffiliationHistoryStoreData,
  type AppendAffiliationTransferInput,
  type PersonnelAffiliationProfile,
} from "./affiliation-history";

const HISTORY_BUCKET = "sat-documents";
const HISTORY_PATH = "_private/alumni-affiliation-history.json";
const LOCAL_FALLBACK_PATH = path.join(os.tmpdir(), "sat-affiliation-history.json");

async function readLocalFallback(): Promise<AffiliationHistoryStoreData> {
  try {
    const raw = await fs.readFile(LOCAL_FALLBACK_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return sanitizeAffiliationHistoryStoreData(parsed);
  } catch {
    return createEmptyAffiliationHistoryStore();
  }
}

async function writeLocalFallback(
  data: AffiliationHistoryStoreData
): Promise<boolean> {
  try {
    await fs.writeFile(
      LOCAL_FALLBACK_PATH,
      JSON.stringify(sanitizeAffiliationHistoryStoreData(data)),
      "utf8"
    );
    return true;
  } catch (err) {
    console.warn("Failed to write local fallback affiliation history:", err);
    return false;
  }
}

/**
 * Reads the PDPA-safe affiliation history JSON (`sat-documents/_private/alumni-affiliation-history.json`).
 * Stores only personnelKey, affiliation names, groups, timestamps, and reasons (no ID cards, phones, or emails).
 */
export async function readServerAffiliationHistory(): Promise<AffiliationHistoryStoreData> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return readLocalFallback();
  }

  try {
    const { data, error } = await supabase.storage
      .from(HISTORY_BUCKET)
      .download(HISTORY_PATH);

    if (error || !data) {
      return createEmptyAffiliationHistoryStore();
    }

    const text = await data.text();
    const parsed = JSON.parse(text);
    return sanitizeAffiliationHistoryStoreData(parsed);
  } catch {
    return createEmptyAffiliationHistoryStore();
  }
}

export async function writeServerAffiliationHistory(
  data: AffiliationHistoryStoreData
): Promise<boolean> {
  const sanitized = sanitizeAffiliationHistoryStoreData(data);
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return writeLocalFallback(sanitized);
  }

  try {
    const blob = new Blob([JSON.stringify(sanitized)], {
      type: "application/json",
    });
    const { error } = await supabase.storage
      .from(HISTORY_BUCKET)
      .upload(HISTORY_PATH, blob, {
        upsert: true,
        contentType: "application/json",
      });

    if (error) {
      console.warn(
        "Failed to upload affiliation history to Supabase Storage:",
        error.message
      );
      return false;
    }
    return true;
  } catch (err) {
    console.warn("Error writing affiliation history to Supabase Storage:", err);
    return false;
  }
}

export async function recordServerAffiliationTransfer(
  input: AppendAffiliationTransferInput
): Promise<{ ok: boolean; data: AffiliationHistoryStoreData }> {
  const current = await readServerAffiliationHistory();
  const next = appendAffiliationTransferToStoreData(current, input);
  if (next === current) {
    return { ok: true, data: current };
  }
  const saved = await writeServerAffiliationHistory(next);
  return { ok: saved, data: saved ? next : current };
}

export async function syncServerAffiliationCorrection(input: {
  personnelKey: string;
  toAffiliation: string;
  toGroup?: string;
  nowIso?: string;
}): Promise<{ ok: boolean; data: AffiliationHistoryStoreData }> {
  const current = await readServerAffiliationHistory();
  const next = syncCorrectionInHistoryStoreData(current, input);
  if (next === current) {
    return { ok: true, data: current };
  }
  const saved = await writeServerAffiliationHistory(next);
  return { ok: saved, data: saved ? next : current };
}

export async function findServerCurrentAffiliationByKeys(
  keys: Array<string | null | undefined>
): Promise<PersonnelAffiliationProfile | null> {
  const cleanKeys = keys
    .map((k) => (typeof k === "string" ? k.trim() : ""))
    .filter(Boolean);
  if (cleanKeys.length === 0) return null;

  const store = await readServerAffiliationHistory();
  for (const key of cleanKeys) {
    if (store.profiles[key]) {
      return store.profiles[key];
    }
  }
  return null;
}
