const protocolVersion = 1;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface WorkspacePublicIdentity {
  serverId: string;
  protocolVersion: number;
}

export function parseWorkspacePublicIdentity(
  value: unknown,
): WorkspacePublicIdentity | null {
  if (!value || typeof value !== "object") return null;
  const info = value as Record<string, unknown>;
  if (
    typeof info.serverId !== "string" ||
    !uuidPattern.test(info.serverId) ||
    info.serverId !== info.serverId.toLowerCase() ||
    typeof info.protocolVersion !== "number"
  )
    return null;
  return {
    serverId: info.serverId,
    protocolVersion: info.protocolVersion,
  };
}

export function workspaceIdentityPinKey(origin = window.location.origin) {
  return `tada.workspace.identity:${origin}`;
}

export function readWorkspaceIdentityPin(origin = window.location.origin) {
  try {
    const value = localStorage.getItem(workspaceIdentityPinKey(origin));
    return value && value === value.toLowerCase() && uuidPattern.test(value)
      ? value
      : null;
  } catch {
    return null;
  }
}

export function saveWorkspaceIdentityPin(
  serverId: string,
  origin = window.location.origin,
) {
  if (serverId !== serverId.toLowerCase() || !uuidPattern.test(serverId))
    return false;
  try {
    localStorage.setItem(workspaceIdentityPinKey(origin), serverId);
    return true;
  } catch {
    return false;
  }
}

export function isLoopbackWorkspaceAddress(address: string) {
  try {
    const hostname = new URL(address).hostname.toLowerCase();
    return (
      hostname === "localhost" ||
      hostname === "[::1]" ||
      hostname === "::1" ||
      /^127(?:\.\d{1,3}){3}$/.test(hostname)
    );
  } catch {
    return false;
  }
}

export function normalizeWorkspaceAddress(address: string) {
  if (!address || address !== address.trim())
    throw new Error("Enter a valid workspace address without spaces.");
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error("Enter a complete workspace address.");
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Use only the workspace origin. Credentials, paths, and query values are not allowed in the address.",
    );
  if (url.protocol === "http:" && !isLoopbackWorkspaceAddress(url.origin))
    throw new Error("Use HTTPS for a network workspace address.");
  return url.origin;
}

export async function copyWorkspaceAddress(address: string) {
  const origin = normalizeWorkspaceAddress(address);
  if (!navigator.clipboard?.writeText)
    throw new Error(
      "Clipboard access is unavailable here. Select and copy the address manually.",
    );
  await navigator.clipboard.writeText(origin);
  return origin;
}

export function connectionAddressHint(address: string | null) {
  if (!address) return "No workspace address is configured yet.";
  if (isLoopbackWorkspaceAddress(address))
    return "This is a loopback address, reachable only on this device. A phone cannot use this address to reach the computer.";
  return "Use this exact address on each device. A network address needs valid HTTPS and a private route to the server.";
}

export function formatConnectionTime(timestamp: number | null) {
  return timestamp === null
    ? "No authoritative record response has been confirmed in this app session."
    : `Last confirmed record response: ${new Date(timestamp).toLocaleString()}`;
}

export function supportedNotificationSummary() {
  return "Connected schedules appear in Reminder Center while TA-DA is open and connected. Connected Windows does not deliver shared native toasts. Closed or suspended PWAs have no guaranteed reminder delivery; no paid push service is used.";
}

export function assertSupportedProtocol(info: WorkspacePublicIdentity) {
  return info.protocolVersion === protocolVersion;
}
