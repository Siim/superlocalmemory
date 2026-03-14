interface PromptPart {
  type?: string;
  text?: string;
}

interface PromptPayload {
  sessionID?: string;
  path?: { id?: string };
  text?: string;
  prompt?: string;
  content?: string;
  parts?: PromptPart[];
  message?: PromptPayload;
  properties?: PromptPayload;
  event?: { properties?: PromptPayload };
}

export interface PromptAppendOutput {
  context?: string[];
  prompt?: string;
  append?: (text: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractTextFromParts(parts: unknown): string {
  if (!Array.isArray(parts)) return "";

  return parts
    .map((part) => {
      if (!isRecord(part)) return "";
      if (part.type !== "text") return "";
      return typeof part.text === "string" ? part.text.trim() : "";
    })
    .filter(Boolean)
    .join("\n");
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function extractPromptText(payload: unknown): string {
  if (!isRecord(payload)) return "";

  const candidate = payload as PromptPayload;
  const values = [
    candidate.text,
    candidate.prompt,
    candidate.content,
    extractTextFromParts(candidate.parts),
    candidate.message?.text,
    candidate.message?.prompt,
    candidate.message?.content,
    extractTextFromParts(candidate.message?.parts),
    candidate.properties?.text,
    candidate.properties?.prompt,
    extractTextFromParts(candidate.properties?.parts),
    candidate.event?.properties?.text,
    candidate.event?.properties?.prompt,
    extractTextFromParts(candidate.event?.properties?.parts),
  ];

  return values.map(readString).find(Boolean) ?? "";
}

export function resolveSessionID(payload: unknown): string | undefined {
  if (!isRecord(payload)) return undefined;

  const candidate = payload as PromptPayload;
  return candidate.sessionID ?? candidate.path?.id ?? candidate.properties?.sessionID ?? candidate.event?.properties?.sessionID;
}

export function appendPromptText(output: PromptAppendOutput, text: string): void {
  const trimmed = text.trim();
  if (!trimmed) return;

  if (Array.isArray(output.context)) {
    output.context.push(trimmed);
    return;
  }

  if (typeof output.append === "function") {
    output.append(trimmed);
    return;
  }

  output.prompt = output.prompt ? `${output.prompt}\n\n${trimmed}` : trimmed;
}
