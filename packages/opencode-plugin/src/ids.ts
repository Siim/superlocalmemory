function normalizeLabel(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function createId(prefix: string, label?: string): string {
  const timestamp = Date.now().toString(16);
  const random = Math.random().toString(36).substring(2, 10);
  const normalizedLabel = label ? normalizeLabel(label) : "";

  if (normalizedLabel) {
    return `${prefix}_${normalizedLabel}_${timestamp}${random}`;
  }

  return `${prefix}_${timestamp}${random}`;
}

export function generateMessageId(): string {
  return createId("msg");
}

export function generatePartId(label?: string): string {
  return createId("prt", label);
}
